import {
  AddEquation, BufferAttribute, BufferGeometry, Camera, Color, CustomBlending, DataTexture, FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix4, Mesh as ThreeMesh, NearestFilter, NoBlending,
  OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, RGBAFormat, RawShaderMaterial, Scene, Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import type { IUniform, ShaderMaterialParameters, Texture } from 'three';
import type { Region } from '../core/geometry.ts';
import { MeshBuilder } from './mesh.ts';
import type { Mesh } from './mesh.ts';
import type { PlanMeshes } from './plan-mesh.ts';
import type { Bounds, ViewBox } from './plan-paths.ts';
import {
  FULL_VERTEX, HEIGHT_FRAGMENT, HEIGHT_VERTEX, HIGHEST_FRAGMENT, LIGHT_FRAGMENT, MASK_FRAGMENT, MASK_VERTEX, PLAN_FRAGMENT, PLAN_VERTEX,
} from './shaders.ts';
import { LOOKS, PATTERNS, SURFACES } from './surfaces.ts';

/** `top` looks down from a place high above the plan, so that walls show a side. `flat` has no perspective. */
export type Projection = 'top' | 'flat';
export interface View {
  /** Part of the floor to show, as an SVG drawing over the picture has it. */
  readonly box: ViewBox;
  readonly projection: Projection;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}
export interface RendererOptions {
  /** Texels of the light map. More are sharper and slower. */
  readonly mapTexels?: number;
  /** Directions the sky is divided into. */
  readonly directions?: number;
}

/** Floor around the plan that still gets light and shadow. */
const RIM_M = 2;
const FINEST_M = 0.025;
/** Light on what is not emphasised. On the screen this looks half as bright. */
const DIM = 0.22;
/** The camera of the top view is this many times higher than the plan is large: a field of view of about 19 degrees. */
const EYE_HEIGHT = 3;
const SUN = new Vector3(-0.45, 0.42, 0.85).normalize();
/** Tangents of the lowest and highest edge of the sun. A small sun would give hard shadows, a large one none. */
const SUN_SLOPE = new Vector2(1.05, 1.95);
const SUN_SPREAD = 0.3;
const SUN_PARTS = 6;
/** Without a graphics chip the processor draws, and a light map as large as usual would take it half a minute. */
const NO_CHIP = /swiftshader|llvmpipe|software|basic render/i;
const SLOW: Required<RendererOptions> = { mapTexels: 700_000, directions: 16 };
const USUAL: Required<RendererOptions> = { mapTexels: 5_000_000, directions: 24 };

const geometryOf = ({ position, normal, surface }: Mesh): BufferGeometry => new BufferGeometry()
  .setAttribute('position', new BufferAttribute(position, 3)).setAttribute('normal', new BufferAttribute(normal, 3, true)).setAttribute('surface', new BufferAttribute(surface, 1));

const looksTexture = (): DataTexture => {
  const data = new Float32Array(SURFACES.length * 8);
  SURFACES.forEach((name, i) => {
    const { colour, pattern, scaleM, roughness } = LOOKS[name];
    const { r, g, b } = new Color(colour);
    data.set([r, g, b, roughness], i * 4);
    data.set([PATTERNS.indexOf(pattern), scaleM, 0, 0], (SURFACES.length + i) * 4);
  });
  const texture = new DataTexture(data, SURFACES.length, 2, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
};

const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, IUniform>, more: ShaderMaterialParameters = {}) => (
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms, blending: NoBlending, ...more })
);

/**
 * Draws a plan with materials, light and shadow on a canvas. Nothing runs between changes: `setView` and `setEmphasis`
 * draw once, and after `setPlan` the light is worked out over a few frames, because it takes longer than one.
 */
export class PlanRenderer {
  readonly #gl: WebGLRenderer;
  readonly #camera = new Camera();
  readonly #options: Required<RendererOptions>;
  readonly #looks = looksTexture();
  readonly #uniforms = {
    view: { value: new Matrix4() }, looks: { value: this.#looks }, heights: { value: null as Texture | null }, light: { value: null as Texture | null }, mask: { value: null as Texture | null },
    area: { value: new Vector4() }, passes: { value: 1 }, dim: { value: 1 }, eye: { value: new Vector3() }, sun: { value: SUN },
  };
  readonly #solid = material(PLAN_VERTEX, PLAN_FRAGMENT, { ...this.#uniforms, alpha: { value: 1 } });
  readonly #clear = material(PLAN_VERTEX, PLAN_FRAGMENT, { ...this.#uniforms, alpha: { value: 0.35 } }, {
    transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  });
  readonly #heightMaterial = material(HEIGHT_VERTEX, HEIGHT_FRAGMENT, { area: this.#uniforms.area });
  readonly #maskMaterial = material(MASK_VERTEX, MASK_FRAGMENT, { area: this.#uniforms.area }, { depthTest: false });
  readonly #full = new PlaneGeometry(2, 2);
  #scene = new Scene();
  #parts: ThreeMesh[] = [];
  #targets: WebGLRenderTarget[] = [];
  #mask: WebGLRenderTarget | null = null;
  #bounds: Bounds = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  #view: View | null = null;
  #frame = 0;
  #light = 0;
  #disposed = false;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.#gl = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!this.#gl.extensions.has('EXT_color_buffer_float')) {
      this.#gl.dispose();
      throw new Error('No float render targets.');
    }
    const context = this.#gl.getContext();
    const chip = context.getExtension('WEBGL_debug_renderer_info');
    const slow = NO_CHIP.test(String(context.getParameter(chip ? chip.UNMASKED_RENDERER_WEBGL : context.RENDERER)));
    this.#options = { ...(slow ? SLOW : USUAL), ...options };
    this.#gl.autoClear = false;
    this.#gl.setClearColor(new Color(LOOKS.ground.colour), 1);
  }

  /** Resolves when the light is complete, or when another plan took the place of this one. */
  setPlan(meshes: PlanMeshes, bounds: Bounds): Promise<void> {
    this.#clearPlan();
    this.#bounds = bounds;
    const [width, height] = [bounds.maxX - bounds.minX + 2 * RIM_M, bounds.maxY - bounds.minY + 2 * RIM_M];
    this.#uniforms.area.value.set(bounds.minX - RIM_M, bounds.minY - RIM_M, width, height);
    const add = (mesh: Mesh, look: RawShaderMaterial, order: number) => {
      const part = new ThreeMesh(geometryOf(mesh), look);
      part.frustumCulled = false;
      part.renderOrder = order;
      this.#parts.push(part);
      this.#scene.add(part);
    };
    add(meshes.structure, this.#solid, 0);
    add(meshes.items, this.#solid, 1);
    add(meshes.glass, this.#clear, 2);

    const largest = Math.min(this.#gl.capabilities.maxTextureSize, 8192);
    const texel = Math.max(FINEST_M, Math.sqrt((width * height) / this.#options.mapTexels), width / largest, height / largest);
    const [w, h] = [Math.ceil(width / texel), Math.ceil(height / texel)];
    const target = (tw: number, th: number, depthBuffer = false, filter: typeof NearestFilter | typeof LinearFilter = NearestFilter) => {
      const made = new WebGLRenderTarget(tw, th, { type: HalfFloatType, format: RGBAFormat, minFilter: filter, magFilter: filter, depthBuffer, generateMipmaps: false });
      this.#targets.push(made);
      return made;
    };
    const heights = target(w, h, true);
    const heights4 = target(Math.ceil(w / 4), Math.ceil(h / 4), false, LinearFilter);
    const heights16 = target(Math.ceil(w / 16), Math.ceil(h / 16), false, LinearFilter);
    const light = target(w, h);
    this.#uniforms.heights.value = heights.texture;
    this.#uniforms.light.value = light.texture;
    const coarse = Math.max(1, Math.max(w, h) / 2048);
    this.#mask = new WebGLRenderTarget(Math.ceil(w / coarse), Math.ceil(h / coarse), { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    this.#uniforms.mask.value = this.#mask.texture;
    this.setEmphasis(null);

    // Heights, without the glass.
    this.#scene.overrideMaterial = this.#heightMaterial;
    const glass = this.#parts[2];
    if (glass) glass.visible = false;
    this.#gl.setRenderTarget(heights);
    this.#gl.setClearColor(0x000000, 0);
    this.#gl.clear();
    this.#gl.render(this.#scene, this.#camera);
    this.#scene.overrideMaterial = null;
    if (glass) glass.visible = true;
    for (const [from, to] of [[heights, heights4], [heights4, heights16]] as const) this.#fill(material(FULL_VERTEX, HIGHEST_FRAGMENT, { heights: { value: from.texture } }), to);
    return this.#bake({ heights, heights4, heights16, light }, texel);
  }

  /** Emphasises spaces by dimming everything else. `null` shows all alike. */
  setEmphasis(regions: readonly Region[] | null): void {
    if (!this.#mask) return;
    this.#uniforms.dim.value = regions === null ? 1 : DIM;
    const builder = new MeshBuilder();
    for (const region of regions ?? []) builder.flat(region, 0, 'ground');
    const geometry = geometryOf(builder.build());
    const scene = new Scene();
    const part = new ThreeMesh(geometry, this.#maskMaterial);
    part.frustumCulled = false;
    if (builder.corners > 0) scene.add(part);
    this.#gl.setRenderTarget(this.#mask);
    this.#gl.setClearColor(0x000000, 1);
    this.#gl.clear();
    if (builder.corners > 0) this.#gl.render(scene, this.#camera);
    geometry.dispose();
    this.draw();
  }

  setView(view: View): void {
    this.#view = view;
    this.draw();
  }

  /** Draws in the next frame, once for all changes until then. */
  draw(): void {
    if (this.#frame === 0 && !this.#disposed) this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.drawNow(); });
  }

  drawNow(): void {
    const view = this.#view;
    if (!view || this.#disposed) return;
    this.#gl.setPixelRatio(view.pixelRatio);
    const size = this.#gl.getSize(new Vector2());
    if (size.x !== view.width || size.y !== view.height) this.#gl.setSize(view.width, view.height, false);
    this.#place(view);
    this.#gl.setRenderTarget(null);
    this.#gl.setClearColor(new Color(LOOKS.ground.colour), 1);
    this.#gl.clear();
    this.#gl.render(this.#scene, this.#camera);
  }

  dispose(): void {
    this.#disposed = true;
    cancelAnimationFrame(this.#frame);
    this.#clearPlan();
    for (const part of [this.#solid, this.#clear, this.#heightMaterial, this.#maskMaterial, this.#full, this.#looks]) part.dispose();
    this.#gl.dispose();
  }

  /**
   * The box of the view always covers the same part of the floor, whatever the projection: the camera stays above the
   * middle of the plan, and only its frame moves. So the picture does not tilt while the user moves it.
   */
  #place({ box, projection }: View): void {
    const { minX, minY, maxX, maxY } = this.#bounds;
    const [cx, cy] = [(minX + maxX) / 2, (minY + maxY) / 2];
    const high = EYE_HEIGHT * Math.max(maxX - minX, maxY - minY, 10);
    const [sx, sy, mx, my] = [2 / box.width, 2 / box.height, box.x + box.width / 2, -(box.y + box.height / 2)];
    const matrix = this.#uniforms.view.value;
    // Depth runs from 0 above the highest part to 1 below the floor, which is linear enough at this distance.
    if (projection === 'flat') matrix.set(sx, 0, 0, -mx * sx, 0, sy, 0, -my * sy, 0, 0, -1 / 50, 0.5, 0, 0, 0, 1);
    else {
      const tx = (v: number, m: number, s: number) => s * (v - m);
      // Clip x is s * ((x - c) * high / (high - z) + c - m), multiplied by w = (high - z) / high.
      const [bx, by] = [tx(cx, mx, sx), tx(cy, my, sy)];
      matrix.set(sx, 0, -bx / high, -cx * sx + bx, 0, sy, -by / high, -cy * sy + by, 0, 0, -1 / 50, 0.5, 0, 0, -1 / high, 1);
    }
    this.#uniforms.eye.value.set(cx, cy, high);
  }

  #fill(shader: RawShaderMaterial, target: WebGLRenderTarget, keep = false): void {
    const scene = new Scene();
    const sheet = new ThreeMesh(this.#full, shader);
    sheet.frustumCulled = false;
    scene.add(sheet);
    this.#gl.setRenderTarget(target);
    if (!keep) {
      this.#gl.setClearColor(0x000000, 0);
      this.#gl.clear();
    }
    this.#gl.render(scene, this.#camera);
    if (!keep) shader.dispose();
  }

  #bake({ heights, heights4, heights16, light }: Record<'heights' | 'heights4' | 'heights16' | 'light', WebGLRenderTarget>, texel: number): Promise<void> {
    const run = (this.#light += 1);
    const uniforms = {
      heights: { value: heights.texture }, heights4: { value: heights4.texture }, heights16: { value: heights16.texture }, texel: { value: texel },
      direction: { value: new Vector2() }, shift: { value: 0 }, weight: { value: new Vector2() }, sunSlope: { value: SUN_SLOPE },
    };
    const shader = material(FULL_VERTEX, LIGHT_FRAGMENT, uniforms, { depthTest: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor });
    const { directions } = this.#options;
    const toSun = Math.atan2(SUN.y, SUN.x);
    const passes = [
      ...Array.from({ length: directions }, (_, i) => ({ angle: (i * 2 * Math.PI) / directions, sky: 1 / directions, sun: 0 })),
      ...Array.from({ length: SUN_PARTS }, (_, i) => ({ angle: toSun + ((i + 0.5) / SUN_PARTS - 0.5) * 2 * SUN_SPREAD, sky: 0, sun: 1 / SUN_PARTS })),
    ];
    this.#gl.setRenderTarget(light);
    this.#gl.setClearColor(0x000000, 0);
    this.#gl.clear();
    return new Promise((resolve) => {
      const next = (i: number) => {
        if (run !== this.#light || this.#disposed) {
          shader.dispose();
          resolve();
          return;
        }
        for (const [k, { angle, sky, sun }] of passes.slice(i, i + 2).entries()) {
          uniforms.direction.value.set(Math.cos(angle), Math.sin(angle));
          uniforms.shift.value = ((i + k) * 0.618) % 1;
          uniforms.weight.value.set(sky, sun);
          this.#fill(shader, light, true);
        }
        if (i + 2 < passes.length) requestAnimationFrame(() => { next(i + 2); });
        else {
          shader.dispose();
          this.drawNow();
          resolve();
        }
      };
      next(0);
    });
  }

  #clearPlan(): void {
    this.#light += 1;
    for (const part of this.#parts) part.geometry.dispose();
    for (const target of this.#targets) target.dispose();
    this.#mask?.dispose();
    this.#mask = null;
    [this.#parts, this.#targets, this.#scene] = [[], [], new Scene()];
  }
}
