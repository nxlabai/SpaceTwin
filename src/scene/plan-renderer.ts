import {
  AddEquation, AlwaysStencilFunc, BackSide, BufferAttribute, BufferGeometry, Camera, Color, CustomBlending, DataTexture, DecrementWrapStencilOp,
  DoubleSide, FloatType, FrontSide, GLSL3, GreaterDepth, HalfFloatType, IncrementWrapStencilOp, InstancedBufferAttribute, InstancedBufferGeometry, LessEqualDepth, LinearFilter, LinearSRGBColorSpace,
  Matrix4, Mesh as ThreeMesh, NearestFilter, NoBlending, NotEqualStencilFunc, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, RawShaderMaterial,
  RGBAFormat, Scene, Sphere, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import type { IUniform, ShaderMaterialParameters, Texture } from 'three';
import type { Region } from '../core/geometry.ts';
import { cameraMatrix, viewer } from './camera.ts';
import type { Camera as Standpoint } from './camera.ts';
import { MeshBuilder } from './mesh.ts';
import type { Mesh } from './mesh.ts';
import { CUT_M } from './plan-mesh.ts';
import type { Glow } from './lamps.ts';
import type { Hit } from './pick.ts';
import type { PlanMeshes } from './plan-mesh.ts';
import type { Bounds, ViewBox } from './plan-paths.ts';
import {
  CAP_FRAGMENT, COUNT_FRAGMENT, COUNT_VERTEX, FULL_VERTEX, GLOW_FRAGMENT, GLOW_VERTEX, HEIGHT_FRAGMENT, HEIGHT_VERTEX, HIGHEST_FRAGMENT, LIGHT_FRAGMENT, LINE_FRAGMENT, LINE_VERTEX,
  MASK_FRAGMENT, MASK_VERTEX, PLACE_FRAGMENT, PLACE_VERTEX, PLAN_FRAGMENT, PLAN_VERTEX, SMOOTH_FRAGMENT,
} from './shaders.ts';
import { LOOKS, PATTERNS, SURFACES } from './surfaces.ts';

/** `top` looks down from a place high above the plan, so that walls show a side. `flat` has no perspective. */
export type Projection = 'top' | 'flat';
/** View from above. `box` is the part of the floor to show, as an SVG drawing over the picture has it. */
export interface Above {
  readonly projection: Projection;
  readonly box: ViewBox;
}
/** View from the side, with walls cut at a height. */
export interface Aside {
  readonly projection: 'space';
  readonly camera: Standpoint;
  readonly cutM: number;
}
export type Look = Above | Aside;
export interface View {
  readonly look: Look;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  /** While the user moves the view, a slow graphics chip may draw fewer pixels. */
  readonly moving?: boolean;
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

/** Height no wall reaches. */
const UNCUT = 1000;
/** Walls in front of what one looks at are cut lower than the others when the view is this close, in metres. */
const CLOSE_M = [18, 30] as const;
const LOW_M = 1;

const OVERLAY: ShaderMaterialParameters = { transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor };
/** Colour of what is selected, as on the rest of the page. */
const CHOSEN = '#2dd4bf';
const LINE_PX = 3;
/** Share of the pixels along each side that is drawn while the view moves, and the time of a frame that asks for fewer. */
const COARSE = [1, 0.75, 0.5] as const;
const SLOW_FRAME_MS = 34;
const COUNTING: ShaderMaterialParameters = { colorWrite: false, depthWrite: false, depthTest: false, stencilWrite: true, stencilFunc: AlwaysStencilFunc };
/** Colour as it is shown, without the conversion to linear values. */
const shadeOf = (colour: string): Vector3 => new Vector3(...[1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255));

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
    heights4: { value: null as Texture | null }, area: { value: new Vector4() }, passes: { value: 1 }, dim: { value: 1 }, eye: { value: new Vector4() }, sun: { value: SUN },
    glow: { value: null as Texture | null }, cut: { value: new Vector2(UNCUT, UNCUT) }, front: { value: new Vector4() }, aside: { value: 0 },
  };
  readonly #built = material(PLAN_VERTEX, PLAN_FRAGMENT, { ...this.#uniforms, alpha: { value: 1 } }, { defines: { CUT: '' } });
  readonly #leaving = material(COUNT_VERTEX, COUNT_FRAGMENT, this.#uniforms, { ...COUNTING, side: BackSide, stencilZPass: IncrementWrapStencilOp });
  readonly #entering = material(COUNT_VERTEX, COUNT_FRAGMENT, this.#uniforms, { ...COUNTING, side: FrontSide, stencilZPass: DecrementWrapStencilOp });
  /** Three strips of two triangles at most. */
  readonly #capPlaces = new BufferAttribute(new Float32Array(3 * 6 * 3), 3);
  readonly #cap = new ThreeMesh(new BufferGeometry().setAttribute('position', this.#capPlaces), material(COUNT_VERTEX, CAP_FRAGMENT, { ...this.#uniforms, shade: { value: shadeOf(LOOKS['wall-top'].colour) } }, {
    side: DoubleSide, stencilWrite: true, stencilFunc: NotEqualStencilFunc, stencilRef: 0,
  }));
  readonly #solid = material(PLAN_VERTEX, PLAN_FRAGMENT, { ...this.#uniforms, alpha: { value: 1 } });
  readonly #clear = material(PLAN_VERTEX, PLAN_FRAGMENT, { ...this.#uniforms, alpha: { value: 0.35 } }, {
    defines: { CUT: '', GLASS: '' }, side: DoubleSide, ...OVERLAY,
  });
  /** Lamps let the plan below shine through. */
  readonly #shining = material(PLAN_VERTEX, PLAN_FRAGMENT, { ...this.#uniforms, alpha: { value: 0.72 } }, { defines: { CUT: '', GLOW: '' }, ...OVERLAY });
  readonly #glowing = material(GLOW_VERTEX, GLOW_FRAGMENT, { area: this.#uniforms.area }, { depthTest: false, side: DoubleSide, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor });
  readonly #find = material(PLACE_VERTEX, PLACE_FRAGMENT, this.#uniforms, { side: DoubleSide });
  readonly #findCut = material(PLACE_VERTEX, PLACE_FRAGMENT, this.#uniforms, { side: DoubleSide, defines: { CUT: '' } });
  readonly #halfWidth = { value: 0.05 };
  /** Lines around what is selected, on the floor. Where something hides them they are faint. */
  readonly #lines = ([[1, LessEqualDepth], [0.35, GreaterDepth]] as const).map(([opacity, depthFunc]) => {
    const { r, g, b } = new Color().setStyle(CHOSEN, LinearSRGBColorSpace);
    const line = new ThreeMesh(new BufferGeometry(), material(LINE_VERTEX, LINE_FRAGMENT, { view: this.#uniforms.view, halfWidth: this.#halfWidth, shade: { value: new Vector4(r, g, b, opacity) } }, { ...OVERLAY, side: DoubleSide, depthFunc }));
    line.frustumCulled = false;
    line.renderOrder = 7;
    return line;
  });
  readonly #found = new WebGLRenderTarget(1, 1, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter });
  readonly #heightMaterial = material(HEIGHT_VERTEX, HEIGHT_FRAGMENT, { area: this.#uniforms.area });
  readonly #maskMaterial = material(MASK_VERTEX, MASK_FRAGMENT, { area: this.#uniforms.area }, { depthTest: false });
  readonly #full = new PlaneGeometry(2, 2);
  readonly #answer = new Float32Array(4);
  #scene = new Scene();
  #parts: ThreeMesh[] = [];
  /** Parts that only a view from the side has. */
  #aside: ThreeMesh[] = [];
  #targets: WebGLRenderTarget[] = [];
  #mask: WebGLRenderTarget | null = null;
  #emphasis: readonly Region[] | null = null;
  #bounds: Bounds = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  #view: View | null = null;
  #frame = 0;
  /** Set while the light is worked out. The canvas keeps the picture before. */
  #baking = false;
  #coarse = 0;
  /** When the last frame of a movement was drawn, and how long frames took on average. */
  #pace = { at: 0, ms: 0 };
  #light = 0;
  #disposed = false;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.#gl = new WebGLRenderer({ canvas, antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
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
    const add = (geometry: BufferGeometry, look: RawShaderMaterial, order: number): ThreeMesh => {
      const part = new ThreeMesh(geometry, look);
      part.frustumCulled = false;
      part.renderOrder = order;
      this.#parts.push(part);
      this.#scene.add(part);
      return part;
    };
    const [structure, lintels] = [geometryOf(meshes.structure), geometryOf(meshes.lintels)];
    // Floors come last, because what stands on them hides much of them, and hidden places cost nothing then.
    add(structure, this.#built, 0);
    add(geometryOf(meshes.items), this.#solid, 1);
    add(geometryOf(meshes.floors), this.#solid, 2);
    const glass = add(geometryOf(meshes.glass), this.#clear, 6);
    const lamps = add(geometryOf(meshes.lamps), this.#shining, 8);
    this.#aside = [add(lintels, this.#built, 0), ...[structure, lintels].flatMap((g) => [add(g, this.#leaving, 3), add(g, this.#entering, 4)])];
    this.#cap.frustumCulled = false;
    this.#cap.renderOrder = 5;
    this.#scene.add(this.#cap, ...this.#lines);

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
    const [raw, light] = [target(w, h), target(w, h)];
    this.#uniforms.heights.value = heights.texture;
    this.#uniforms.heights4.value = heights4.texture;
    this.#uniforms.light.value = light.texture;
    const coarse = Math.max(1, Math.max(w, h) / 2048);
    this.#mask = new WebGLRenderTarget(Math.ceil(w / coarse), Math.ceil(h / coarse), { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    this.#uniforms.mask.value = this.#mask.texture;
    this.setEmphasis(this.#emphasis);

    // Heights, without the glass.
    this.#scene.overrideMaterial = this.#heightMaterial;
    const over = [glass, lamps, this.#cap, ...this.#lines, ...this.#aside];
    for (const part of over) part.visible = false;
    this.#gl.setRenderTarget(heights);
    this.#gl.setClearColor(0x000000, 0);
    this.#gl.clear();
    this.#gl.render(this.#scene, this.#camera);
    this.#scene.overrideMaterial = null;
    for (const part of over) part.visible = true;
    for (const [from, to] of [[heights, heights4], [heights4, heights16]] as const) this.#fill(material(FULL_VERTEX, HIGHEST_FRAGMENT, { heights: { value: from.texture } }), to);
    // Without lamps one dark texel is enough.
    const glow = meshes.glows.length > 0 ? target(Math.ceil(w / 2), Math.ceil(h / 2), false, LinearFilter) : target(1, 1);
    this.#uniforms.glow.value = glow.texture;
    this.#shine(meshes.glows, glow);
    return this.#bake({ heights, heights4, heights16, raw, light }, texel);
  }

  /** Emphasises spaces by dimming everything else. `null` shows all alike. */
  setEmphasis(regions: readonly Region[] | null): void {
    this.#emphasis = regions;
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

  /** Draws lines around areas on the floor in views from the side. Views from above have an SVG drawing for that. */
  setOutlines(regions: readonly Region[]): void {
    const [position, aside]: [number[], number[]] = [[], []];
    for (const ring of regions.flat()) {
      for (const [i, a] of ring.entries()) {
        const b = ring[(i + 1) % ring.length] ?? a;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 1e-6) continue;
        const [x, y] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        // Each end reaches a little further, which fills the corners.
        const corner = [[a, -x - y, -y + x], [a, -x + y, -y - x], [b, x - y, y + x], [b, x + y, y - x]] as const;
        for (const k of [0, 1, 2, 2, 1, 3] as const) {
          const [p, dx, dy] = corner[k];
          position.push(p[0], p[1], 0.015);
          aside.push(dx, dy);
        }
      }
    }
    for (const { geometry } of this.#lines) {
      geometry.dispose();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3)).setAttribute('aside', new BufferAttribute(new Float32Array(aside), 2));
    }
    this.draw();
  }

  /** What a view from the side shows at a pixel, counted from the left upper corner. */
  hitAt(x: number, y: number): Hit | null {
    const view = this.#view;
    if (view?.look.projection !== 'space' || this.#parts.length === 0) return null;
    this.#place(view);
    const [cx, cy] = [(2 * x) / view.width - 1, 1 - (2 * y) / view.height];
    // The one pixel of the target covers one pixel of the picture.
    this.#uniforms.view.value.premultiply(new Matrix4().set(view.width, 0, 0, -cx * view.width, 0, view.height, 0, -cy * view.height, 0, 0, 1, 0, 0, 0, 0, 1));
    const usual = this.#parts.map((part) => [part, part.material, part.visible] as const);
    for (const [part, look, visible] of usual) {
      part.material = look === this.#solid ? this.#find : this.#findCut;
      part.visible = visible && (look === this.#built || look === this.#solid || look === this.#clear || look === this.#shining);
    }
    for (const part of [this.#cap, ...this.#lines]) part.visible = false;
    this.#gl.setRenderTarget(this.#found);
    this.#gl.setClearColor(0x000000, 0);
    this.#gl.clear();
    this.#gl.render(this.#scene, this.#camera);
    this.#gl.readRenderTargetPixels(this.#found, 0, 0, 1, 1, this.#answer);
    const [px = 0, py = 0, heightM = 0, code = 0] = this.#answer;
    for (const [part, look, visible] of usual) [part.material, part.visible] = [look, visible];
    this.#place(view);
    const surface = SURFACES[Math.floor(code / 100)];
    const facing = (code % 100) - 10;
    return code < 0.5 || !surface ? null : { at: [px, py], heightM, facing: facing > -5 ? [Math.cos(facing), Math.sin(facing)] : null, surface };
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
    if (!view || this.#disposed || this.#baking) return;
    const ratio = view.pixelRatio * (view.moving ? this.#share() : 1);
    if (ratio !== this.#gl.getPixelRatio()) this.#gl.setPixelRatio(ratio);
    const size = this.#gl.getSize(new Vector2());
    if (size.x !== view.width || size.y !== view.height) this.#gl.setSize(view.width, view.height, false);
    this.#place(view);
    this.#gl.setRenderTarget(null);
    this.#gl.setClearColor(new Color(LOOKS.ground.colour), 1);
    this.#gl.clear();
    this.#gl.render(this.#scene, this.#camera);
  }

  /** Share of the pixels to draw in this frame of a movement. It only falls, so that the picture does not flicker. */
  #share(): number {
    const now = performance.now();
    const took = now - this.#pace.at;
    // A longer break is a new movement.
    const ms = took > 400 ? 0 : this.#pace.ms === 0 ? took : this.#pace.ms * 0.8 + took * 0.2;
    this.#pace = { at: now, ms };
    if (ms > SLOW_FRAME_MS && this.#coarse < COARSE.length - 1) {
      this.#coarse += 1;
      this.#pace.ms = 0;
    }
    return COARSE[this.#coarse] ?? 1;
  }

  dispose(): void {
    this.#disposed = true;
    cancelAnimationFrame(this.#frame);
    this.#clearPlan();
    for (const part of [this.#cap.geometry, this.#cap.material, ...this.#lines.flatMap((l) => [l.geometry, l.material]), this.#find, this.#findCut, this.#found, this.#built, this.#leaving, this.#entering, this.#solid, this.#clear, this.#shining, this.#glowing, this.#heightMaterial, this.#maskMaterial, this.#full, this.#looks]) part.dispose();
    this.#gl.dispose();
  }

  /**
   * The box of the view always covers the same part of the floor, whatever the projection: the camera stays above the
   * middle of the plan, and only its frame moves. So the picture does not tilt while the user moves it.
   */
  #place({ look, width, height }: View): void {
    const { minX, minY, maxX, maxY } = this.#bounds;
    const { cut, front, eye } = this.#uniforms;
    for (const part of [...this.#aside, this.#cap, ...this.#lines]) part.visible = look.projection === 'space';
    this.#uniforms.aside.value = look.projection === 'space' ? 1 : 0;
    if (look.projection === 'space') {
      const { camera, cutM } = look;
      const reach = Math.hypot(maxX - minX, maxY - minY) + 2 * RIM_M;
      type Row16 = Parameters<Matrix4['set']>;
      this.#uniforms.view.value.set(...cameraMatrix(camera, width / height, reach) as Row16);
      this.#halfWidth.value = ((LINE_PX / 2) * camera.spanM) / height;
      const { place, direction } = viewer(camera);
      eye.value.set(...place, direction ? 0 : 1);
      const turn = (camera.azimuthDeg * Math.PI) / 180;
      const back = new Vector2(-Math.sin(turn), -Math.cos(turn));
      // From far away the walls in front hide little, and all of them end at the same height.
      const near = Math.min(1, Math.max(0, (camera.spanM - CLOSE_M[0]) / (CLOSE_M[1] - CLOSE_M[0])));
      const high = Math.min(cutM, CUT_M);
      cut.value.set(cutM >= CUT_M && near === 1 ? UNCUT : high, Math.min(high, LOW_M + (high - LOW_M) * near));
      front.value.set(back.x, back.y, back.x * camera.target[0] + back.y * camera.target[1] + camera.spanM * 0.1, camera.parallel ? 0 : Math.max(2, camera.spanM * 0.3));
      this.#placeCap(reach);
      return;
    }
    cut.value.set(UNCUT, UNCUT);
    front.value.set(0, 0, 0, 0);
    const { box, projection } = look;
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
    eye.value.set(cx, cy, high, 1);
  }

  /** The surface of the cut: level, sloping, level. */
  #placeCap(reach: number): void {
    const { cut: { value: { x: high, y: low } }, front: { value: { x, y, z: from, w: length } } } = this.#uniforms;
    const middle = [(this.#bounds.minX + this.#bounds.maxX) / 2, (this.#bounds.minY + this.#bounds.maxY) / 2] as const;
    const [across, along] = [middle[0] * -y + middle[1] * x, middle[0] * x + middle[1] * y];
    const lines = length > 0 ? [[along - reach, high], [from, high], [from + length, low], [along + reach, low]] as const : [[along - reach, high], [along + reach, high]] as const;
    const corners = lines.flatMap(([d, z]) => [-reach, reach].map((s) => [d * x + (across + s) * -y, d * y + (across + s) * x, z]));
    const strips = lines.slice(1).flatMap((_, i) => [0, 1, 2, 2, 1, 3].map((k) => corners[i * 2 + k] ?? [0, 0, 0]));
    this.#capPlaces.set(strips.flat());
    this.#capPlaces.needsUpdate = true;
    this.#cap.geometry.setDrawRange(0, strips.length);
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

  /** Adds up the light of all lamps on the floors they light. */
  #shine(glows: readonly Glow[], target: WebGLRenderTarget): void {
    const scene = new Scene();
    const parts = glows.map(({ floor, lamps, tints }) => {
      const geometry = new InstancedBufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(floor, 2)).setAttribute('lamp', new InstancedBufferAttribute(lamps, 4)).setAttribute('tint', new InstancedBufferAttribute(tints, 3));
      geometry.instanceCount = lamps.length / 4;
      // Its places have two values, which Three.js could not measure.
      geometry.boundingSphere = new Sphere();
      const part = new ThreeMesh(geometry, this.#glowing);
      part.frustumCulled = false;
      part.frustumCulled = false;
      scene.add(part);
      return geometry;
    });
    this.#gl.setRenderTarget(target);
    this.#gl.setClearColor(0x000000, 1);
    this.#gl.clear();
    if (parts.length > 0) this.#gl.render(scene, this.#camera);
    for (const geometry of parts) geometry.dispose();
  }

  #bake({ heights, heights4, heights16, raw, light }: Record<'heights' | 'heights4' | 'heights16' | 'raw' | 'light', WebGLRenderTarget>, texel: number): Promise<void> {
    const run = (this.#light += 1);
    this.#baking = true;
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
    this.#gl.setRenderTarget(raw);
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
          this.#fill(shader, raw, true);
        }
        if (i + 2 < passes.length) requestAnimationFrame(() => { next(i + 2); });
        else {
          shader.dispose();
          this.#fill(material(FULL_VERTEX, SMOOTH_FRAGMENT, { heights: { value: heights.texture }, light: { value: raw.texture } }, { depthTest: false }), light);
          this.#baking = false;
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
    [this.#parts, this.#aside, this.#targets, this.#scene] = [[], [], [], new Scene()];
  }
}
