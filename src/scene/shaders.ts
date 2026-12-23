/** GLSL for the rendered plan. Lengths are in metres, colours are linear until the last line. */

/** Heights seen from above. */
export const HEIGHT_VERTEX = /* glsl */ `
in vec3 position;
uniform vec4 area; // minX, minY, width, height
out float height;
void main() {
  height = position.z;
  gl_Position = vec4((position.xy - area.xy) / area.zw * 2.0 - 1.0, 1.0 - position.z / 50.0, 1.0);
}`;
export const HEIGHT_FRAGMENT = /* glsl */ `
precision highp float;
in float height;
out vec4 result;
void main() { result = vec4(height, 0.0, 0.0, 1.0); }`;

export const FULL_VERTEX = /* glsl */ `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Highest of 4 by 4 texels, so that long steps do not jump over a thin wall. */
export const HIGHEST_FRAGMENT = /* glsl */ `
precision highp float;
uniform highp sampler2D heights;
out vec4 result;
void main() {
  ivec2 start = ivec2(gl_FragCoord.xy) * 4;
  ivec2 last = textureSize(heights, 0) - 1;
  float top = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) top = max(top, texelFetch(heights, min(start + ivec2(x, y), last), 0).r);
  result = vec4(top, 0.0, 0.0, 1.0);
}`;

/**
 * Light that reaches each place from one direction of the sky: red for the evenly bright sky, green for the sun.
 * Directions are added up, so the result has to be divided by their number.
 */
export const LIGHT_FRAGMENT = /* glsl */ `
precision highp float;
uniform highp sampler2D heights;
uniform highp sampler2D heights4;
uniform highp sampler2D heights16;
uniform float texel;      // metres per texel
uniform vec2 direction;
uniform float shift;      // 0 to 1, moves the steps so that their pattern differs for each direction
uniform vec2 weight;      // sky, sun
uniform vec2 sunSlope;    // lowest and highest tangent of the sun's height
out vec4 result;
float at(highp sampler2D map, vec2 place, float size) {
  vec2 p = place / size / vec2(textureSize(map, 0));
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 0.0;
  return texture(map, p).r;
}
void main() {
  vec2 here = gl_FragCoord.xy;
  float own = texelFetch(heights, ivec2(here), 0).r + 0.004;
  float slope = 0.0;
  for (int i = 0; i < 9; i++) {
    float d = 1.0 + (float(i) + shift) * 1.7;
    slope = max(slope, (at(heights, here + direction * d, 1.0) - own) / (d * texel));
  }
  for (int i = 0; i < 16; i++) {
    float d = 16.0 + (float(i) + shift) * 4.5;
    slope = max(slope, (at(heights4, here + direction * d, 4.0) - own) / (d * texel));
  }
  for (int i = 0; i < 11; i++) {
    float d = 88.0 + (float(i) + shift) * 18.0;
    slope = max(slope, (at(heights16, here + direction * d, 16.0) - own) / (d * texel));
  }
  // Share of an evenly bright sky above the horizon, for a level surface: the square of the horizon's cosine.
  float sky = 1.0 / (1.0 + slope * slope);
  float sun = 1.0 - smoothstep(sunSlope.x, sunSlope.y, slope);
  result = vec4(sky * weight.x, sun * weight.y, 0.0, 1.0);
}`;

export const PLAN_VERTEX = /* glsl */ `
in vec3 position;
in vec3 normal;
in float surface;
uniform mat4 view;
uniform highp sampler2D looks;
out vec3 place;
out vec3 facing;
flat out vec4 colour;     // linear colour, roughness
flat out vec2 pattern;    // kind, size
void main() {
  place = position;
  facing = normal;
  int i = int(surface + 0.5);
  colour = texelFetch(looks, ivec2(i, 0), 0);
  pattern = texelFetch(looks, ivec2(i, 1), 0).xy;
  gl_Position = view * vec4(position, 1.0);
}`;

export const PLAN_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 place;
in vec3 facing;
flat in vec4 colour;
flat in vec2 pattern;
uniform highp sampler2D heights;
uniform highp sampler2D light;
uniform sampler2D mask;
uniform vec4 area;
uniform float passes;
uniform float dim;        // brightness of what is not emphasised
uniform vec3 eye;         // where the picture is taken from
uniform vec3 sun;
uniform float alpha;
out vec4 result;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
/** 1 on lines at whole numbers, as wide as "width", fading out where a line gets thinner than a pixel. */
float lines(float v, float width, float pixel) {
  float d = abs(fract(v + 0.5) - 0.5);
  float soft = max(pixel, 1e-5);
  return clamp((width * 0.5 + soft * 0.5 - d) / soft, 0.0, 1.0) * min(1.0, width / soft + 0.15);
}
/** How much of a detail is still visible when "pixel" of its periods fall on one pixel. */
float visible(float pixel) { return 1.0 - smoothstep(0.25, 0.7, pixel); }

vec3 patterned(vec3 base, vec2 p, float kind, float size) {
  vec2 q = p / size;
  vec2 w = fwidth(q);
  float pixel = max(w.x, w.y);
  if (kind < 0.5) return base;
  if (kind < 1.5) { // tile
    float joint = max(lines(q.x, 0.012, w.x), lines(q.y, 0.012, w.y));
    float tone = 1.0 + (hash(floor(q)) - 0.5) * 0.07 * visible(pixel) + (noise(p * 3.1) - 0.5) * 0.04;
    return base * tone * (1.0 - 0.22 * joint);
  }
  if (kind < 2.5) { // planks
    float row = floor(q.y);
    float length_ = 11.0;
    float along = q.x / length_ + hash(vec2(row, 7.0));
    float board = hash(vec2(floor(along), row));
    float joint = max(lines(q.y, 0.03, w.y), lines(along, 0.03 / length_, w.x / length_));
    float grain = noise(vec2(p.x * 5.0 + board * 90.0, p.y * 85.0)) - 0.5;
    float tone = 1.0 + (board - 0.5) * 0.2 * visible(pixel) + grain * 0.1 * visible(w.y * size * 85.0);
    return base * tone * (1.0 - 0.3 * joint * visible(pixel * 0.7));
  }
  if (kind < 3.5) { // specks
    float speck = hash(floor(q));
    float tone = 1.0 + ((speck > 0.9 ? 0.2 : speck < 0.12 ? -0.25 : 0.0)) * visible(pixel);
    vec2 slab = p / 1.2;
    vec2 s = fwidth(slab);
    return base * tone * (1.0 - 0.14 * max(lines(slab.x, 0.006, s.x), lines(slab.y, 0.006, s.y))) * (0.985 + 0.03 * noise(p * 1.7));
  }
  if (kind < 4.5) { // carpet
    vec2 tile = floor(q);
    float turn = mod(tile.x + tile.y, 2.0);
    float thread = noise(turn < 0.5 ? p * vec2(160.0, 24.0) : p * vec2(24.0, 160.0)) - 0.5;
    float tone = 1.0 + (turn - 0.5) * 0.045 * visible(pixel) + (hash(tile) - 0.5) * 0.04 * visible(pixel) + thread * 0.12 * visible(max(w.x, w.y) * size * 100.0);
    return base * tone;
  }
  if (kind < 5.5) { // clouds
    float cloud = noise(q) * 0.55 + noise(q * 2.7 + 5.0) * 0.3 + noise(q * 7.3 + 9.0) * 0.15;
    return base * (1.0 + (cloud - 0.5) * 0.1);
  }
  if (kind < 6.5) { // brushed
    float grain = noise(vec2(q.x * 2.0, q.y * 40.0)) - 0.5;
    return base * (1.0 + grain * 0.14 * visible(w.y * 40.0) + (noise(q * 1.3) - 0.5) * 0.06);
  }
  return base * (0.8 + 0.4 * noise(q)); // leaf
}

/** Light on the surface at a height. Texels that belong to something higher or lower do not count. */
vec2 lightAt(vec2 p, float z, out float over) {
  vec2 size = vec2(textureSize(light, 0));
  vec2 t = (p - area.xy) / area.zw * size - 0.5;
  ivec2 base = ivec2(floor(t));
  vec2 f = fract(t);
  vec2 sum = vec2(0.0);
  float total = 0.0;
  over = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    ivec2 at = clamp(base + ivec2(x, y), ivec2(0), ivec2(size) - 1);
    float h = texelFetch(heights, at, 0).r;
    float share = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) + 0.001;
    float same = abs(h - z) < 0.06 ? 1.0 : 0.002;
    over += share * step(z + 0.06, h);
    sum += texelFetch(light, at, 0).rg * share * same;
    total += share * same;
  }
  return sum / (total * passes);
}

void main() {
  vec3 n = normalize(facing);
  bool level = n.z > 0.5;
  vec3 base = level ? patterned(colour.rgb, place.xy, pattern.x, pattern.y) : colour.rgb;
  float over;
  vec2 own;
  if (level) {
    own = lightAt(place.xy, place.z, over);
    if (over > 0.9) own *= 0.45; // under a table, seen from the side
    if (n.z < 0.9) own.x *= 0.92;
  } else {
    // An upright face gets its light from the floor in front of it, and more of it further up.
    own = lightAt(place.xy + n.xy * 0.12, 0.0, over);
    float up = clamp(place.z / 2.7, 0.0, 1.0);
    own = vec2(mix(own.x * 0.62, 0.86, up * 0.6), own.y * max(0.0, dot(n.xy, normalize(sun.xy))) * 0.9);
  }
  float grey = dot(base, vec3(0.2126, 0.7152, 0.0722));
  // Light bounces between the floor and the white walls, so corners and small rooms are less dark than the sky alone makes them.
  float sky = own.x / (1.0 - (0.42 + 0.4 * grey) * (1.0 - own.x));
  vec3 lit = base * (vec3(0.80, 0.815, 0.835) * sky + vec3(0.285, 0.265, 0.235) * own.y);
  // Smooth surfaces mirror a little of the bright surroundings.
  vec3 toEye = normalize(eye - place);
  float shine = pow(max(0.0, dot(n, normalize(toEye + sun))), mix(60.0, 6.0, colour.a)) * (1.0 - colour.a);
  lit += vec3(0.10) * shine * own.x;

  float chosen = level ? texture(mask, (place.xy - area.xy) / area.zw).r : max(texture(mask, (place.xy + n.xy * 0.15 - area.xy) / area.zw).r, texture(mask, (place.xy - area.xy) / area.zw).r);
  lit *= mix(dim, 1.0, chosen);
  lit = clamp(lit, 0.0, 1.0);
  vec3 shown = mix(lit * 12.92, 1.055 * pow(max(lit, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lit));
  // Half a step of noise hides the edges between shades of an 8-bit picture.
  shown += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  result = vec4(shown * alpha, alpha);
}`;

/** White where the emphasised spaces are. */
export const MASK_VERTEX = /* glsl */ `
in vec3 position;
uniform vec4 area;
void main() { gl_Position = vec4((position.xy - area.xy) / area.zw * 2.0 - 1.0, 0.0, 1.0); }`;
export const MASK_FRAGMENT = /* glsl */ `
precision mediump float;
out vec4 result;
void main() { result = vec4(1.0); }`;
