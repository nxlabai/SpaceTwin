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
 * Light that reaches each place from one direction of the sky: red for the evenly bright sky, green for the sun. Blue and
 * alpha tell for upright faces in what height above the place the sun shines fully, and up to what height not at all.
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
  vec2 dark = vec2(0.0);
  // Neighbours take different steps, in a pattern that repeats every 4 texels and that SMOOTH_FRAGMENT averages away.
  const int ORDER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  ivec2 cell = ivec2(here) & 3;
  float own4 = fract(shift + (float(ORDER[cell.y * 4 + cell.x]) + 0.5) / 16.0);
  for (int i = 0; i < 9; i++) {
    float d = 1.0 + (float(i) + own4) * 1.7;
    float h = at(heights, here + direction * d, 1.0);
    slope = max(slope, (h - own) / (d * texel));
    dark = max(dark, h - sunSlope * d * texel);
  }
  for (int i = 0; i < 16; i++) {
    float d = 16.0 + (float(i) + own4) * 4.5;
    float h = at(heights4, here + direction * d, 4.0);
    slope = max(slope, (h - own) / (d * texel));
    dark = max(dark, h - sunSlope * d * texel);
  }
  for (int i = 0; i < 11; i++) {
    float d = 88.0 + (float(i) + own4) * 18.0;
    float h = at(heights16, here + direction * d, 16.0);
    slope = max(slope, (h - own) / (d * texel));
    dark = max(dark, h - sunSlope * d * texel);
  }
  // Share of an evenly bright sky above the horizon, for a level surface: the square of the horizon's cosine.
  float sky = 1.0 / (1.0 + slope * slope);
  float sun = 1.0 - smoothstep(sunSlope.x, sunSlope.y, slope);
  result = vec4(sky * weight.x, vec3(sun, dark) * weight.y);
}`;

/** Mean light of the 4 by 4 texels around each one, without those that belong to something higher or lower. */
export const SMOOTH_FRAGMENT = /* glsl */ `
precision highp float;
uniform highp sampler2D heights;
uniform highp sampler2D light;
out vec4 result;
void main() {
  ivec2 here = ivec2(gl_FragCoord.xy), last = textureSize(heights, 0) - 1;
  float own = texelFetch(heights, here, 0).r;
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 at = clamp(here + ivec2(x, y), ivec2(0), last);
    float share = (abs(x) == 2 ? 0.5 : 1.0) * (abs(y) == 2 ? 0.5 : 1.0);
    if (abs(texelFetch(heights, at, 0).r - own) > 0.03) continue;
    sum += texelFetch(light, at, 0) * share;
    total += share;
  }
  result = sum / total;
}`;

/** Walls are cut at a height. In front of what one looks at the cut slopes down, so that the walls there hide less. */
const CUT_AT = /* glsl */ `
uniform vec2 cut;         // height at which walls are cut, and lower height for those in front
uniform vec4 front;       // direction towards the viewer, distance along it where the slope begins, its length (0: no slope)
float cutAt(vec2 p) {
  return front.w > 0.0 ? mix(cut.x, cut.y, clamp((dot(p, front.xy) - front.z) / front.w, 0.0, 1.0)) : cut.x;
}
`;

/**
 * Counts for each pixel in how many solids its line of sight is where it crosses the cut: one more for every face it
 * leaves through, one less for every face it enters through. Exact for parts that overlap, as walls do at their joints.
 */
export const COUNT_VERTEX = /* glsl */ `
in vec3 position;
uniform mat4 view;
out vec2 place;
centroid out float tall;
void main() {
  place = position.xy;
  tall = position.z;
  gl_Position = view * vec4(position, 1.0);
}`;
export const COUNT_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 place;
centroid in float tall;
out vec4 result;
${CUT_AT}
void main() {
  if (tall > cutAt(place) - 0.002) discard;
  result = vec4(0.0);
}`;
/** The surface of the cut, drawn where the count is not zero. */
export const CAP_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 place;
uniform sampler2D mask;
uniform vec4 area;
uniform float dim;
uniform vec3 shade;       // as shown on the screen
out vec4 result;
void main() { result = vec4(shade * mix(dim, 1.0, texture(mask, (place - area.xy) / area.zw).r), 1.0); }`;

/** Writes what lies under the pointer: x, y, z, and 100 times the number of its surface plus 1, or 10 and the direction it faces if it is upright. */
export const PLACE_VERTEX = /* glsl */ `
in vec3 position;
in vec3 normal;
in float surface;
uniform mat4 view;
out vec3 place;
out vec3 facing;
flat out float kind;
void main() {
  place = position;
  facing = normal;
  kind = surface;
  gl_Position = view * vec4(position, 1.0);
}`;
export const PLACE_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 place;
in vec3 facing;
flat in float kind;
out vec4 result;
#ifdef CUT
${CUT_AT}
#endif
void main() {
#ifdef CUT
  if (place.z > cutAt(place.xy) - 0.002) discard;
#endif
  result = vec4(place, 100.0 * floor(kind + 0.5) + (abs(facing.z) > 0.5 ? 1.0 : 10.0 + atan(facing.y, facing.x)));
}`;

/** Line of the same width on the screen, near the middle of the picture. */
export const LINE_VERTEX = /* glsl */ `
in vec3 position;
in vec2 aside;
uniform mat4 view;
uniform float halfWidth;
void main() { gl_Position = view * vec4(position.xy + aside * halfWidth, position.z, 1.0); }`;
export const LINE_FRAGMENT = /* glsl */ `
precision mediump float;
uniform vec4 shade;
out vec4 result;
void main() { result = vec4(shade.rgb * shade.a, shade.a); }`;

export const PLAN_VERTEX = /* glsl */ `
in vec3 position;
in vec3 normal;
in float surface;
uniform mat4 view;
uniform highp sampler2D looks;
out vec3 place;
centroid out float tall;  // height, also right where a pixel is only partly covered
out vec3 facing;
flat out vec4 colour;     // linear colour, roughness
flat out vec2 pattern;    // kind, size
void main() {
  place = position;
  tall = position.z;
  facing = normal;
  int i = int(surface + 0.5);
  colour = texelFetch(looks, ivec2(i, 0), 0);
  pattern = texelFetch(looks, ivec2(i, 1), 0).xy;
  gl_Position = view * vec4(position, 1.0);
}`;

export const PLAN_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 place;
centroid in float tall;
in vec3 facing;
flat in vec4 colour;
flat in vec2 pattern;
uniform highp sampler2D heights;
uniform highp sampler2D light;
uniform sampler2D mask;
uniform vec4 area;
uniform float passes;
uniform highp sampler2D heights4;
uniform float dim;        // brightness of what is not emphasised
uniform vec4 eye;         // where the picture is taken from, or with w = 0 the direction to there
uniform vec3 sun;
uniform float alpha;
uniform float aside;      // 1 when seen from the side
uniform sampler2D glow;   // light of the lamps, 1 for 500 lx
#ifdef CUT
${CUT_AT}#endif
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
  if (kind < 7.5) return base * (0.8 + 0.4 * noise(q)); // leaf
  return base * (1.0 + (noise(q * 3.0) - 0.5) * 0.06); // panels
}

/** Joints between the sheets that a machine is covered with, or between the slats of a roller door. */
float seams(vec2 p, vec2 size) {
  vec2 q = p / size + vec2(0.5, 0.0);
  vec2 w = fwidth(q);
  return 1.0 - 0.3 * max(lines(q.x, 0.01 / size.x, w.x), lines(q.y, 0.01 / size.y, w.y));
}

/** Share of the sun that reaches an upright face, from the heights of the shadows on the floor just in front of it. */
float sunOn(vec3 p, vec2 n) {
  vec2 size = vec2(textureSize(light, 0));
  vec2 t = (p.xy - area.xy) / area.zw * size + n * 1.5 - 0.5;
  ivec2 base = ivec2(floor(t));
  vec2 f = fract(t), sum = vec2(0.0);
  float total = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    ivec2 at = clamp(base + ivec2(x, y), ivec2(0), ivec2(size) - 1);
    // Inside a wall beside it, everything is dark.
    float share = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) * (texelFetch(heights, at, 0).r > p.z + 0.05 ? 0.002 : 1.0) + 1e-5;
    sum += texelFetch(light, at, 0).ba * share;
    total += share;
  }
  vec2 dark = sum / (total * passes);
  return smoothstep(dark.y, max(dark.x, dark.y + 0.05), p.z);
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

/**
 * What a smooth floor mirrors, seen from the side: colour, and how much of it. The ray runs over the heights, so what it
 * meets is known only by its height: walls are white, everything lower is grey.
 */
vec4 mirrored(vec3 p, vec3 toEye, float rough) {
  vec3 way = vec3(-toEye.xy, toEye.z);
  float reach = 2.6 / max(way.z, 0.05), before = 0.0;
  for (int i = 0; i < 14; i++) {
    float d = reach * (float(i) + 0.6) / 14.0;
    vec3 q = p + way * d;
    if (texture(heights4, (q.xy - area.xy) / area.zw).r > q.z + 0.02) {
      float near = before, far = d;
      for (int k = 0; k < 4; k++) {
        float middle = (near + far) * 0.5;
        vec3 m = p + way * middle;
        if (texture(heights4, (m.xy - area.xy) / area.zw).r > m.z + 0.02) far = middle; else near = middle;
      }
      vec3 hit = p + way * far;
      float h = texture(heights4, (hit.xy - area.xy) / area.zw).r;
      return vec4(mix(vec3(0.35), vec3(0.9), smoothstep(1.2, 2.0, h)), exp(-far * rough * 1.6));
    }
    before = d;
  }
  return vec4(vec3(0.0), 0.0);
}

/** Light on the floor under something, such as a table: what comes in from the sides. */
vec2 under(vec3 p) {
  float turn = hash(floor(p.xy * 40.0)) * 0.8;
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 6; i++) {
    float a = turn + float(i) * 1.0472;
    float over;
    vec2 near = lightAt(p.xy + vec2(cos(a), sin(a)) * 0.3, p.z, over);
    sum += mix(near, vec2(0.34, 0.0), over);
  }
  return sum / 6.0;
}

vec4 onScreen(vec3 lit, float cover) {
  lit = clamp(lit, 0.0, 1.0);
  vec3 shown = mix(lit * 12.92, 1.055 * pow(max(lit, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lit));
  // Half a step of noise hides the edges between shades of an 8-bit picture.
  shown += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  return vec4(shown * cover, cover);
}

void main() {
  vec3 n = normalize(facing);
#ifdef CUT
  if (tall > cutAt(place.xy) - 0.002) discard;
#endif
  bool level = n.z > 0.5;
  // On upright faces patterns run along the floor and up.
  vec2 face = level ? place.xy : vec2(dot(place.xy, normalize(vec2(-n.y, n.x) + 1e-6)), place.z);
  vec3 base = patterned(colour.rgb, face, pattern.x, pattern.y);
#ifdef GLOW
  // A lamp shines by itself. Where the plan is dimmed, it is dimmed as well.
  result = onScreen(base * mix(dim, 1.0, texture(mask, (place.xy - area.xy) / area.zw).r), alpha);
  return;
#endif
  if (!level && pattern.x > 7.5) {
    if (pattern.x < 9.5) base *= seams(face, pattern.x < 8.5 ? vec2(pattern.y, pattern.y * 0.7) : vec2(1e6, pattern.y));
    else if (pattern.x < 10.5) base *= 1.0 - 0.3 * lines(face.x / pattern.y, 0.012 / pattern.y, fwidth(face.x / pattern.y));
  }
  float over;
  vec2 own;
  if (level) {
    own = lightAt(place.xy, place.z, over);
    if (over > 0.01) own = mix(own, under(place), over);
    if (n.z < 0.9) own.x *= 0.92;
  } else {
    // An upright face gets its light from the floor in front of it, and more of it further up. Three places hide the steps of the map.
    float up = clamp(place.z / 2.7, 0.0, 1.0);
    vec2 along = vec2(-n.y, n.x) * 0.16;
    vec2 near = place.xy + n.xy * (0.12 + 0.25 * up);
    vec3 sum = vec3(0.5, 0.0, 1.0);
    for (int i = -2; i <= 2; i++) {
      vec2 there = near + along * float(i);
      float share = 3.0 - abs(float(i));
#ifdef CUT
      // Walls get light from the floor. What stands in front of them has a different height at every place.
      vec2 own = lightAt(there, 0.0, over);
      share *= 1.0 - over;
#else
      // Parts of machines and furniture get light from whatever is below. Inside something higher there is none.
      float h = texture(heights, (there - area.xy) / area.zw).r;
      if (h > place.z + 0.1) continue;
      vec2 own = lightAt(there, h, over);
#endif
      sum += vec3(own, 1.0) * share;
    }
    own = sum.xy / sum.z;
    float towards = dot(n.xy, normalize(sun.xy));
    own = vec2(mix(own.x * 0.62, 0.86, up * 0.6), towards > 0.0 ? sunOn(place, normalize(n.xy)) * towards * 0.9 : 0.0);
  }
  float grey = dot(base, vec3(0.2126, 0.7152, 0.0722));
  // Light bounces between the floor and the white walls, so corners and small rooms are less dark than the sky alone makes them.
  float sky = own.x / (1.0 - (0.42 + 0.4 * grey) * (1.0 - own.x));
  vec3 lit = base * (vec3(0.80, 0.815, 0.835) * sky + vec3(0.285, 0.265, 0.235) * own.y);
  // Bright lamps add less and less, as in a photograph.
  vec3 lamps = texture(glow, (place.xy + (level ? vec2(0.0) : n.xy * 0.2) - area.xy) / area.zw).rgb;
  lit += base * lamps * (level ? 0.4 : 0.28) * mix(0.55, 1.0, own.x) / (1.0 + 0.7 * dot(lamps, vec3(0.2126, 0.7152, 0.0722)));
  // Smooth surfaces mirror a little of the bright surroundings.
  vec3 toEye = normalize(eye.xyz - place * eye.w);
  float shine = pow(max(0.0, dot(n, normalize(toEye + sun))), mix(60.0, 6.0, colour.a)) * (1.0 - colour.a);
  lit += vec3(0.10) * shine * own.x;
  if (aside > 0.5 && level && place.z < 0.02 && colour.a < 0.6) {
    float share = mix(0.05, 0.6, pow(1.0 - toEye.z, 4.0)) * (1.0 - colour.a) * 1.8;
    vec4 seen = mirrored(place, toEye, colour.a * 2.0);
    lit = mix(lit, seen.rgb, share * seen.a);
  }

  float chosen = level ? texture(mask, (place.xy - area.xy) / area.zw).r : max(texture(mask, (place.xy + n.xy * 0.15 - area.xy) / area.zw).r, texture(mask, (place.xy - area.xy) / area.zw).r);
  lit *= mix(dim, 1.0, chosen);
#ifdef GLASS
  if (aside > 0.5) {
    // From the side a pane shows what is behind it, and mirrors more of the sky the flatter one looks at it.
    float mirror = pow(1.0 - abs(dot(n, toEye)), 3.0);
    result = onScreen(vec3(0.30, 0.42, 0.48) * mix(dim, 1.0, chosen), mix(0.22, 0.7, mirror));
    return;
  }
#endif
  result = onScreen(lit, alpha);
}`;

/**
 * Light of the lamps on the floor, 1 for 500 lx: that of a point which shines downwards as a matt disc does. It makes the
 * picture show where lamps are and what colour they have. It is no lighting calculation: nothing throws a shadow in it.
 */
export const GLOW_VERTEX = /* glsl */ `
in vec2 position;
in vec4 lamp;             // x, y, height, lumens
in vec3 tint;
uniform vec4 area;
out vec2 place;
flat out vec4 source;
flat out vec3 colour;
void main() {
  place = position;
  source = lamp;
  colour = tint;
  gl_Position = vec4((position - area.xy) / area.zw * 2.0 - 1.0, 0.0, 1.0);
}`;
export const GLOW_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 place;
flat in vec4 source;
flat in vec3 colour;
out vec4 result;
void main() {
  vec2 d = place - source.xy;
  float h2 = source.z * source.z, r2 = h2 + dot(d, d);
  result = vec4(colour * (source.w / 3.14159265 * h2 / (r2 * r2) / 500.0), 1.0);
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
