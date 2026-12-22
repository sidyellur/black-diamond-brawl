import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { activeTrail } from './course';
import { pickTier, type Tier } from './Quality';

export type Point = [number, number, number];

// Every structure on the mountain shares one physically based material. Each
// vertex names a layer of the detail texture, so a whole chalet with stone,
// timber, glass, snow and steel is still a single draw and one texture fetch.
export const PAINT = 0,
  WOOD = 1,
  PLANKS = 2,
  MASONRY = 3,
  ROCK = 4,
  SNOW = 5,
  STEEL = 6,
  ICE = 7,
  INTERIOR = 8;
const LAYERS = 9;

export interface Finish {
  color: number;
  layer: number;
  rough: number;
  metal?: number;
  /** Metres covered by one repeat of the detail. */
  tile?: number;
  /** Emitted light, for lamps and lit rooms. */
  glow?: number;
  /** How readily snow settles on upward faces, from 0 to 1. */
  frost?: number;
}

export const SNOW_FINISH: Finish = { color: 0xe9eff6, layer: SNOW, rough: 0.92, tile: 3.2 };

type Sampler = (u: number, v: number) => [tone: number, relief: number];

function noiseField(seed: number) {
  const rand = mulberry32(seed);
  const values = new Float32Array(4096);
  for (let i = 0; i < values.length; i++) values[i] = rand();
  // Value noise on a wrapping lattice of w by h cells, so every layer tiles.
  return (u: number, v: number, w: number, h: number, salt = 0) => {
    const x = u * w,
      y = v * h;
    const i = Math.floor(x),
      j = Math.floor(y);
    let f = x - i,
      g = y - j;
    f *= f * (3 - 2 * f);
    g *= g * (3 - 2 * g);
    const a = ((i % w) + w) % w,
      b = (((i + 1) % w) + w) % w;
    const c = (((j % h) + h) % h) * 157 + salt * 1031,
      d = ((((j + 1) % h) + h) % h) * 157 + salt * 1031;
    const p = values[(a + c) & 4095],
      q = values[(b + c) & 4095];
    const r = values[(a + d) & 4095],
      s = values[(b + d) & 4095];
    return (p + (q - p) * f) * (1 - g) + (r + (s - r) * f) * g;
  };
}

const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function samplers(): { sample: Sampler; relief: number }[] {
  const n = noiseField(7741);
  const fbm = (u: number, v: number, w: number, h: number, salt = 0) =>
    0.52 * n(u, v, w, h, salt) + 0.3 * n(u, v, w * 2, h * 2, salt + 1) + 0.18 * n(u, v, w * 4, h * 4, salt + 2);

  const paint: Sampler = (u, v) => {
    const wear = fbm(u, v, 5, 5);
    const scratch = step(0.83, 0.93, n(u, v, 4, 118, 5)) * step(0.5, 0.72, n(u, v, 7, 5, 6));
    const chip = step(0.8, 0.86, n(u, v, 41, 37, 7)) * step(0.52, 0.7, wear);
    const run = n(u, v, 60, 4, 8) - 0.5;
    return [0.93 + 0.16 * wear + 0.07 * run + 0.22 * scratch - 0.3 * chip, 0.6 - 0.5 * chip - 0.12 * scratch + 0.06 * wear];
  };
  const grain = (u: number, v: number, salt: number) => {
    const bow = v + 0.035 * n(u, v, 3, 3, salt);
    const rings = n(u, bow, 2, 34, salt + 1);
    const fibre = n(u, bow, 9, 128, salt + 2);
    const split = step(0.2, 0.08, n(u, bow, 4, 58, salt + 3));
    const bleach = n(u, v, 4, 5, salt + 4);
    return [0.66 + 0.4 * rings + 0.24 * fibre + 0.2 * (bleach - 0.5) - 0.42 * split, 0.35 + 0.3 * rings + 0.25 * fibre - 0.4 * split] as [number, number];
  };
  const wood: Sampler = (u, v) => grain(u, v, 9);
  // Five sawn boards per repeat, each cut from a different part of the log.
  const boards = Array.from({ length: 5 }, (_, i) => ({ tone: 0.78 + 0.4 * n(i / 5, 0.31, 5, 3, 13), shift: n(i / 5, 0.7, 5, 3, 14) }));
  const planks: Sampler = (u, v) => {
    const k = Math.floor(v * 5) % 5,
      f = v * 5 - Math.floor(v * 5);
    const board = boards[k];
    const [tone, relief] = grain(u + board.shift, v, 15 + k);
    const joint = Math.abs(((u + board.shift * 3) % 1) - 0.5) * 2;
    const gap = step(0, 0.07, f) * step(1, 0.93, f) * step(0.004, 0.012, joint);
    return [tone * board.tone * (0.3 + 0.7 * gap), 0.75 * gap * (0.65 + 0.35 * relief)];
  };
  // Coursed rubble: rows of uneven height, each split into uneven stones.
  const heights = [0, 0.15, 0.36, 0.5, 0.71, 0.84, 1];
  const splits = heights.slice(1).map((_, i) => {
    const cuts = [0];
    for (let x = 0; x < 0.82; ) cuts.push((x += 0.13 + 0.22 * n(x * 3.1, i / 6, 13, 7, 23)));
    cuts[cuts.length - 1] = 1;
    return cuts;
  });
  const masonry: Sampler = (u, v) => {
    const wu = (u + 0.03 * (n(u, v, 9, 9, 24) - 0.5) + 1) % 1,
      wv = (v + 0.035 * (n(u, v, 7, 9, 25) - 0.5) + 1) % 1;
    let row = 0;
    while (wv >= heights[row + 1]) row++;
    const cuts = splits[row];
    let col = 0;
    while (wu >= cuts[col + 1]) col++;
    const edge = Math.min(wu - cuts[col], cuts[col + 1] - wu, wv - heights[row], heights[row + 1] - wv);
    const face = step(0.004, 0.02, edge),
      rough = fbm(u, v, 14, 14, 26);
    const tone = 0.62 + 0.6 * n(col / 11, row / 7, 11, 7, 29);
    return [face * tone * (0.72 + 0.56 * rough) + (1 - face) * 0.6, face * (0.42 + 0.3 * step(0, 0.06, edge) + 0.3 * rough)];
  };
  // Broken rock: angular plates that each tilt their own way, split by
  // straight joints, with faint bedding running through all of them.
  const plates = (w: number, h: number, salt: number) => {
    const cell = (index: number, k: number) => n((index % w) / w, Math.floor(index / w) / h, w, h, salt + k);
    const cells = Array.from({ length: w * h }, (_, i) => [0.12 + 0.76 * cell(i, 0), 0.12 + 0.76 * cell(i, 3), cell(i, 5)]);
    return (u: number, v: number) => {
    const x = u * w,
      y = v * h,
      i = Math.floor(x),
      j = Math.floor(y);
    let first = 9,
      second = 9,
      id = 0,
      px = 0,
      py = 0;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const c = cells[((i + di + w) % w) + ((j + dj + h) % h) * w];
        const ox = i + di + c[0] - x,
          oy = j + dj + c[1] - y;
        const r = ox * ox + oy * oy;
        if (r < first) {
          second = first;
          first = r;
          px = ox;
          py = oy;
          id = c[2];
        } else if (r < second) second = r;
      }
    return { id, edge: Math.sqrt(second) - Math.sqrt(first), tilt: px * (id - 0.5) * 2 + py * (((id * 7.3) % 1) - 0.7) };
    };
  };
  const slabs = plates(4, 5, 33),
    chips = plates(11, 14, 41);
  const rock: Sampler = (u, v) => {
    const warp = 0.03 * n(u, v, 5, 5, 31);
    const big = slabs(u + warp, v + warp),
      small = chips(u + warp, v + warp);
    const bed = n(u, v + 0.09 * n(u, v, 2, 3, 32), 2, 21, 34);
    const grit = fbm(u, v, 21, 21, 38);
    const crack = step(0.05, 0, big.edge) * 0.8 + step(0.07, 0, small.edge) * 0.3 * step(0.4, 0.6, n(u, v, 5, 5, 37));
    return [
      0.72 + 0.26 * big.id + 0.18 * (small.id - 0.5) + 0.2 * (bed - 0.5) + 0.6 * (grit - 0.5) - 0.42 * crack,
      0.4 + 0.3 * big.tilt + 0.16 * small.tilt + 0.12 * bed + 0.3 * grit - 0.3 * crack
    ];
  };
  const snow: Sampler = (u, v) => {
    const lump = fbm(u, v, 4, 4, 41);
    return [0.95 + 0.06 * lump + 0.04 * n(u, v, 128, 128, 44), 0.35 + 0.5 * lump + 0.06 * n(u, v, 90, 90, 45)];
  };
  const steel: Sampler = (u, v) => {
    const brush = n(u, v, 3, 128, 47),
      blotch = fbm(u, v, 6, 6, 48);
    const rust = step(0.72, 0.9, n(u, v, 5, 23, 51)) * step(0.55, 0.75, blotch);
    return [0.82 + 0.2 * brush + 0.24 * (blotch - 0.5) - 0.28 * rust, 0.45 + 0.18 * brush - 0.2 * rust];
  };
  // Compressed firn layers with melt flutes, and pale healed fractures.
  const ice: Sampler = (u, v) => {
    const bend = 0.05 * n(u, v, 3, 3, 53);
    const layer = n(u, v + bend, 2, 23, 54),
      flute = n(u + bend, v, 21, 3, 55);
    const vein = Math.abs(2 * n(u + bend, v, 6, 5, 56) - 1);
    const healed = step(0.05, 0.006, vein);
    const pit = fbm(u, v, 16, 16, 57);
    return [0.74 + 0.2 * layer + 0.14 * flute + 0.24 * (pit - 0.5) + 0.26 * healed, 0.16 + 0.34 * flute + 0.24 * layer + 0.26 * pit];
  };
  return [
    { sample: paint, relief: 1.1 },
    { sample: wood, relief: 1.5 },
    { sample: planks, relief: 2.6 },
    { sample: masonry, relief: 3.4 },
    { sample: rock, relief: 3.6 },
    { sample: snow, relief: 2 },
    { sample: steel, relief: 0.8 },
    { sample: ice, relief: 2.8 }
  ];
}

/** A room behind a window: curtains, a lamp, and furniture in silhouette. */
function interior(u: number, v: number, out: Uint8Array, k: number) {
  const lamp = Math.exp(-((u - 0.62) ** 2 * 14 + (v - 0.7) ** 2 * 11));
  const curtain = Math.max(step(0.24, 0.17, u + 0.03 * Math.sin(v * 9)), step(0.78, 0.85, u + 0.03 * Math.sin(v * 7)));
  const fold = 0.7 + 0.3 * Math.sin(u * 150 + Math.sin(v * 5));
  const table = step(0.2, 0.17, v) + step(0.05, 0.035, Math.hypot((u - 0.4) * 0.8, v - 0.24)) + step(0.012, 0.006, Math.abs(u - 0.62)) * step(0.62, 0.6, v);
  const light = 0.34 + 0.75 * lamp + 0.12 * v;
  const warm = curtain ? light * fold * 0.8 : light * (1 - 0.72 * Math.min(1, table));
  out[k] = Math.min(255, 255 * warm);
  out[k + 1] = Math.min(255, 255 * warm * (curtain ? 0.56 : 0.7));
  out[k + 2] = Math.min(255, 255 * warm * (curtain ? 0.36 : 0.4 + 0.12 * lamp));
  out[k + 3] = 255;
}

// Each trail skips the layers that nothing on it is built from.
const UNUSED: Record<typeof activeTrail.id, number[]> = { ridge: [MASONRY, ROCK, ICE], timber: [ROCK], glacier: [MASONRY] };

let detail: T.DataArrayTexture | undefined;
/** Red is a tone multiplier, green is relief, blue and alpha hold the slope. */
function detailTexture() {
  if (detail) return detail;
  const size = 256;
  const data = new Uint8Array(size * size * 4 * LAYERS);
  const relief = new Float32Array(size * size);
  samplers().forEach(({ sample, relief: strength }, layer) => {
    if (UNUSED[activeTrail.id].includes(layer)) return;
    const base = layer * size * size * 4;
    for (let y = 0, i = 0; y < size; y++)
      for (let x = 0; x < size; x++, i++) {
        const [tone, h] = sample(x / size, y / size);
        relief[i] = h;
        data[base + i * 4] = Math.max(0, Math.min(255, tone * 128));
        data[base + i * 4 + 1] = Math.max(0, Math.min(255, h * 255));
      }
    for (let y = 0, i = 0; y < size; y++)
      for (let x = 0; x < size; x++, i++) {
        const row = y * size;
        const dx = relief[row + ((x + size - 1) % size)] - relief[row + ((x + 1) % size)];
        const dy = relief[((y + size - 1) % size) * size + x] - relief[((y + 1) % size) * size + x];
        data[base + i * 4 + 2] = Math.max(0, Math.min(255, 128 + dx * strength * 127));
        data[base + i * 4 + 3] = Math.max(0, Math.min(255, 128 + dy * strength * 127));
      }
  });
  const base = INTERIOR * size * size * 4;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) interior(x / size, y / size, data, base + (y * size + x) * 4);
  detail = new T.DataArrayTexture(data, size, size, LAYERS);
  detail.wrapS = detail.wrapT = T.RepeatWrapping;
  detail.magFilter = T.LinearFilter;
  detail.minFilter = T.LinearMipmapLinearFilter;
  detail.generateMipmaps = true;
  detail.anisotropy = 4;
  detail.needsUpdate = true;
  return detail;
}

/** Props are built before the renderer is known, so a software renderer is
 * only recognised when the first shader compiles. */
export const propQuality: { tier: Tier } = { tier: pickTier(false) };
function noteRenderer(renderer: T.WebGLRenderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  propQuality.tier = pickTier(!!ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)));
}

const vertexHead = /* glsl */ `
attribute vec4 surf;
varying vec2 vPropUv;
varying vec4 vSurf;
varying vec3 vPropNormal;
`;
const vertexBody = /* glsl */ `
vSurf = surf;
#ifdef USE_INSTANCING
  if (surf.z < -.5) {
    // Jackets that differ from one copy to the next.
    float pick = fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23)) + surf.z * 3.7) * 437.5) * 6.;
    vec3 dye = pick < 1. ? vec3(.03, .07, .17) : pick < 2. ? vec3(.36, .05, .03) : pick < 3. ? vec3(.5, .27, .04)
      : pick < 4. ? vec3(.05, .15, .09) : pick < 5. ? vec3(.24, .27, .3) : vec3(.05, .24, .32);
    vColor.rgb *= dye * (.75 + .5 * fract(pick * 7.3));
    vSurf.z = 0.;
  }
#endif
vPropUv = uv;
{
  vec3 n = objectNormal;
  #ifdef USE_INSTANCING
    n = mat3(instanceMatrix) * n;
    #ifdef PROP_CLIFF
      vPropUv *= length(instanceMatrix[0].xyz);
    #endif
  #endif
  vPropNormal = mat3(modelMatrix) * n;
}
`;
const fragmentHead = /* glsl */ `
uniform highp sampler2DArray propDetail;
varying vec2 vPropUv;
varying vec4 vSurf;
varying vec3 vPropNormal;
vec3 propSlope(vec3 n, vec3 eye, vec2 uv, vec2 slope) {
  vec3 q0 = dFdx(eye), q1 = dFdy(eye);
  vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 a = cross(q1, n), b = cross(n, q0);
  vec3 t = a * s0.x + b * s1.x, u = a * s0.y + b * s1.y;
  float d = max(dot(t, t), dot(u, u));
  float k = d > 0. ? inversesqrt(d) : 0.;
  return normalize(n + (t * slope.x + u * slope.y) * k);
}
`;
const fragmentColor = /* glsl */ `
vec4 propTexel = texture(propDetail, vec3(vPropUv, floor(vSurf.x + .5)));
vec2 propBump = propTexel.ba * 2. - 1.;
float propRough = vSurf.y, propMetal = vSurf.z, propSnow = 0.;
vec3 propGlow = vec3(0.);
if (vSurf.x > 7.5) {
  #ifndef PROP_LOW
    // Slide the room against the frame so it sits behind the glass.
    vec3 eye = normalize(-vViewPosition), face = normalize(vNormal);
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
    vec2 s0 = dFdx(vPropUv), s1 = dFdy(vPropUv);
    vec3 a = cross(q1, face), b = cross(face, q0);
    float area = dot(q0, a);
    vec2 slide = vec2(dot(a * s0.x + b * s1.x, eye), dot(a * s0.y + b * s1.y, eye)) / (abs(area) < 1e-12 ? 1. : area);
    vec2 room = clamp(vPropUv + slide * .35 / max(.35, -dot(eye, face)), .02, .98);
    propTexel = textureLod(propDetail, vec3(room, 8.), 0.);
  #endif
  propGlow = propTexel.rgb * propTexel.rgb * vSurf.w;
  diffuseColor.rgb *= .06;
  propBump = vec2(0.);
} else {
  diffuseColor.rgb *= propTexel.r * 2.;
  propRough = clamp(propRough + (.5 - propTexel.g) * .28, .05, 1.);
  propGlow = diffuseColor.rgb * max(0., vSurf.w);
  #ifdef PROP_CLIFF
    // Broad beds, stains and joints several metres across, read from a
    // second scale so big walls never show the repeat of the fine detail.
    vec4 macro = texture(propDetail, vec3(vPropUv.yx * vec2(.11, .13) + vec2(.37, .11), floor(vSurf.x + .5)));
    diffuseColor.rgb *= mix(vec3(.62, .66, .74), vec3(1.34, 1.27, 1.18), clamp(macro.r * 1.5 - .25, 0., 1.));
    propBump += (macro.ba * 2. - 1.) * .6;
    if (vSurf.x > 6.5) {
      // Dense ice swallows red light, most of all in its hollows.
      float deep = clamp(1.15 - propTexel.g * 1.1 - macro.g * .55, 0., 1.);
      diffuseColor.rgb *= mix(vec3(1.), vec3(.34, .74, .92), deep);
    }
  #endif
  float cover = max(0., -vSurf.w);
  if (cover > 0.) {
    float up = normalize(vPropNormal).y + (propTexel.g - .5) * .75;
    propSnow = smoothstep(1.02 - cover * .62, 1.2 - cover * .62, up);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .85, .92), propSnow);
    propRough = mix(propRough, .93, propSnow);
    propMetal *= 1. - propSnow;
    propBump *= 1. - propSnow * .55;
  }
}
`;

function patch(material: T.MeshStandardMaterial, cliff: boolean) {
  const uniform = { value: detailTexture() };
  material.onBeforeCompile = (shader, renderer) => {
    noteRenderer(renderer);
    const low = propQuality.tier === 'low';
    const defines = (cliff ? '#define PROP_CLIFF\n' : '') + (low ? '#define PROP_LOW\n' : '');
    shader.uniforms.propDetail = uniform;
    shader.vertexShader = (defines + shader.vertexShader)
      .replace('#include <common>', '#include <common>\n' + vertexHead)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + vertexBody);
    shader.fragmentShader = (defines + shader.fragmentShader)
      .replace('#include <common>', '#include <common>\n' + fragmentHead)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + fragmentColor)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = propRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = propMetal;')
      .replace(
        '#include <normal_fragment_maps>',
        low ? '' : 'normal = propSlope(normal, -vViewPosition, vPropUv, propBump);'
      )
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += propGlow;');
  };
  material.customProgramCacheKey = () => 'summit-prop-' + cliff;
  return material;
}

let shared: T.MeshStandardMaterial | undefined;
export const propMaterial = () => (shared ??= patch(new T.MeshStandardMaterial({ vertexColors: true }), false));
export const cliffMaterial = () => patch(new T.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.8 }), true);

/** Tinted safety glass. It turns mirror-like at grazing angles, and sun
 * glints stay bright even where the pane itself is nearly clear. */
export function glassMaterial() {
  const glass = new T.MeshStandardMaterial({
    color: 0x16323c,
    roughness: 0.07,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    envMapIntensity: 1.7
  });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      float graze = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);
      vec3 mirror = totalSpecular * (1. + graze * 2.);
      float seen = clamp(opacity + graze * .4 + dot(mirror, vec3(.33)), 0., 1.);
      gl_FragColor = vec4((totalDiffuse * opacity + mirror) / seen, seen);`
    );
  };
  glass.customProgramCacheKey = () => 'summit-glass';
  return glass;
}

const EDGES = [
  // axis of the normal, then the two axes spanning the face
  [0, 2, 1],
  [1, 0, 2],
  [2, 0, 1]
];

/** Collects one merged, indexed mesh. All lengths are metres. */
export class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly uv: number[] = [];
  private readonly surf: number[] = [];
  private readonly index: number[] = [];
  private readonly rgb = new T.Color();
  private readonly at = new T.Vector3();
  private readonly facing = new T.Vector3();
  private readonly turn = new T.Matrix3();
  private frame = new T.Matrix4();
  private finish: Finish = SNOW_FINISH;
  private salt = 0;

  /** Local frame for the parts that follow. */
  place(matrix = new T.Matrix4()) {
    this.frame = matrix;
    this.turn.getNormalMatrix(matrix);
    return this;
  }
  use(finish: Finish, color = finish.color, shade = 1) {
    this.finish = finish;
    this.rgb.setHex(color).multiplyScalar(shade);
    return this;
  }
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, shade = 1) {
    const { layer, rough, metal = 0, tile = 1, glow, frost = 0 } = this.finish;
    this.at.set(x, y, z).applyMatrix4(this.frame);
    this.facing.set(nx, ny, nz).applyMatrix3(this.turn).normalize();
    this.position.push(this.at.x, this.at.y, this.at.z);
    this.normal.push(this.facing.x, this.facing.y, this.facing.z);
    this.color.push(this.rgb.r * shade, this.rgb.g * shade, this.rgb.b * shade);
    this.uv.push(u / tile, v / tile);
    this.surf.push(layer, rough, metal, glow ?? -frost);
    return this.position.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.index.push(a, b, c);
  }
  get triangles() {
    return this.index.length / 3;
  }

  /** Flat polygon, counter-clockwise from outside, mapped in its own plane. */
  face(points: Point[], uvs?: [number, number][], shade?: number[]) {
    const [a, b] = points,
      c = points[points.length - 1];
    const e = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      f = new T.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = e.clone().cross(f).normalize();
    e.normalize();
    f.crossVectors(n, e);
    const first = points.map((p, i) => {
      const d = new T.Vector3(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
      const [u, v] = uvs?.[i] ?? [d.dot(e) + a[0], d.dot(f) + a[1]];
      return this.vertex(p[0], p[1], p[2], n.x, n.y, n.z, u, v, shade?.[i]);
    })[0];
    for (let i = 2; i < points.length; i++) this.tri(first, first + i - 1, first + i);
  }

  /** Grain runs along the longest side. `under` darkens the bottom edge. */
  box(x: number, y: number, z: number, w: number, h: number, l: number, roll = 0, pitch = 0, yaw = 0, under = 1) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, roll, 'YXZ'));
    const half = [w / 2, h / 2, l / 2];
    const p = new T.Vector3(),
      n = new T.Vector3();
    const shift = (this.salt = (this.salt + 0.377) % 1) * (this.finish.tile ?? 1);
    for (const [axis, s, t] of EDGES)
      for (const side of [-1, 1]) {
        const flip = half[s] >= half[t];
        n.set(0, 0, 0).setComponent(axis, side).applyQuaternion(q);
        const handed = (axis === 1 ? -side : side) * (axis === 0 ? -1 : 1) > 0;
        const ids: number[] = [];
        for (const [i, j] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1]
        ]) {
          p.set(0, 0, 0)
            .setComponent(axis, side * half[axis])
            .setComponent(s, i * half[s])
            .setComponent(t, j * half[t]);
          const a = i * half[s],
            b = j * half[t],
            shade = p.y < 0 ? under : 1;
          p.applyQuaternion(q);
          ids.push(this.vertex(p.x + x, p.y + y, p.z + z, n.x, n.y, n.z, (flip ? a : b) + shift, (flip ? b : a) + shift, shade));
        }
        if (handed) this.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
        else this.index.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
      }
  }

  /** A round bar, cone or tube segment between two points. */
  rod(a: Point, b: Point, r0: number, r1 = r0, sides = 6, caps = false) {
    const axis = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const length = axis.length();
    axis.divideScalar(length);
    const u = new T.Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0).cross(axis).normalize();
    const v = axis.clone().cross(u);
    const slope = (r0 - r1) / length;
    const around = Math.max(1, Math.round((2 * Math.PI * Math.max(r0, r1)) / (this.finish.tile ?? 1))) * (this.finish.tile ?? 1);
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2,
        c = Math.cos(t),
        s = Math.sin(t);
      const x = u.x * c + v.x * s,
        y = u.y * c + v.y * s,
        z = u.z * c + v.z * s;
      const nx = x + axis.x * slope,
        ny = y + axis.y * slope,
        nz = z + axis.z * slope;
      const k = this.vertex(a[0] + x * r0, a[1] + y * r0, a[2] + z * r0, nx, ny, nz, 0, (i / sides) * around);
      this.vertex(b[0] + x * r1, b[1] + y * r1, b[2] + z * r1, nx, ny, nz, length, (i / sides) * around);
      if (i) this.index.push(k - 2, k, k + 1, k - 2, k + 1, k - 1);
    }
    if (!caps) return;
    for (const [p, r, dir] of [
      [a, r0, -1],
      [b, r1, 1]
    ] as const) {
      if (r < 0.001) continue;
      const mid = this.vertex(p[0], p[1], p[2], axis.x * dir, axis.y * dir, axis.z * dir, 0, 0);
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2,
          c = Math.cos(t) * r,
          s = Math.sin(t) * r;
        const k = this.vertex(
          p[0] + u.x * c + v.x * s, p[1] + u.y * c + v.y * s, p[2] + u.z * c + v.z * s,
          axis.x * dir, axis.y * dir, axis.z * dir, c, s
        );
        if (i) this.index.push(mid, dir > 0 ? k - 1 : k, dir > 0 ? k : k - 1);
      }
    }
  }

  /** A smooth sheet through a grid of points. Columns run left to right and
   * rows away from the viewer when seen from outside. */
  sheet(rows: Point[][], closed = false, shade?: (p: Point, row: number) => number) {
    const n = rows[0].length;
    const point = (j: number, i: number) => rows[Math.min(rows.length - 1, Math.max(0, j))][closed ? (i + n) % n : Math.min(n - 1, Math.max(0, i))];
    const a = new T.Vector3(),
      b = new T.Vector3();
    const base = this.position.length / 3,
      cols = closed ? n + 1 : n;
    let v = 0;
    for (let j = 0; j < rows.length; j++) {
      let u = 0;
      if (j) v += Math.hypot(...rows[j][0].map((x, k) => x - rows[j - 1][0][k]));
      for (let i = 0; i < cols; i++) {
        const p = point(j, i);
        if (i) u += Math.hypot(...p.map((x, k) => x - point(j, i - 1)[k]));
        const l = point(j, i - 1),
          r = point(j, i + 1),
          d = point(j - 1, i),
          t = point(j + 1, i);
        a.set(r[0] - l[0], r[1] - l[1], r[2] - l[2]);
        b.set(t[0] - d[0], t[1] - d[1], t[2] - d[2]);
        a.cross(b).normalize();
        this.vertex(p[0], p[1], p[2], a.x, a.y, a.z, u, v, shade?.(p, j));
        if (j && i) {
          const k = base + j * cols + i;
          this.index.push(k - cols - 1, k - cols, k, k - cols - 1, k, k - 1);
        }
      }
    }
  }

  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.color, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('surf', new T.Float32BufferAttribute(this.surf, 4));
    g.setIndex(this.index);
    return g;
  }
}
