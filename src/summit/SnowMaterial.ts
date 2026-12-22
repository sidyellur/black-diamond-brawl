import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { lightUniforms } from './Light';
import type { Tier } from './Quality';

// Snow is a white volume, not white paint. Its shape is carried by two tiling
// relief maps, and every surface made of snow shares the response below.

/** Relief packed as slope (rg) and height (b). Slopes are signed around 128. */
function relief(width: number, height: number, slopeX: number, slopeY: number, fill: (h: Float32Array) => void) {
  const h = new Float32Array(width * height);
  fill(h);
  let low = Infinity,
    high = -Infinity;
  for (const v of h) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const data = new Uint8Array(width * height * 4);
  const scale = 255 / Math.max(1e-6, high - low);
  for (let y = 0, i = 0; y < height; y++) {
    const up = ((y + 1) % height) * width,
      down = ((y + height - 1) % height) * width;
    const row = y * width;
    for (let x = 0; x < width; x++, i += 4) {
      const right = x + 1 === width ? 0 : x + 1,
        left = x ? x - 1 : width - 1;
      data[i] = Math.max(1, Math.min(255, 128.5 + slopeX * (h[row + right] - h[row + left])));
      data[i + 1] = Math.max(1, Math.min(255, 128.5 + slopeY * (h[up + x] - h[down + x])));
      data[i + 2] = (h[row + x] - low) * scale;
      data[i + 3] = 255;
    }
  }
  // Raw bytes instead of a canvas: no premultiplication or colour conversion.
  const map = new T.DataTexture(data, width, height);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Add one octave of tiling value noise, optionally folded into ridges. */
function octave(
  h: Float32Array, width: number, nx: number, ny: number, amount: number,
  rand: () => number, shape?: (v: number) => number
) {
  const height = h.length / width;
  const grid = new Float32Array(nx * ny).map(() => rand() * 2 - 1);
  const cell = new Uint16Array(width),
    next = new Uint16Array(width),
    blend = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const u = (x * nx) / width,
      t = u - Math.floor(u);
    cell[x] = Math.floor(u);
    next[x] = (cell[x] + 1) % nx;
    blend[x] = t * t * (3 - 2 * t);
  }
  const line = new Float32Array(nx);
  for (let y = 0; y < height; y++) {
    const v = (y * ny) / height,
      j = Math.floor(v),
      f = v - j,
      t = f * f * (3 - 2 * f);
    const a = j * nx,
      b = ((j + 1) % ny) * nx;
    for (let i = 0; i < nx; i++) line[i] = grid[a + i] + (grid[b + i] - grid[a + i]) * t;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const n = line[cell[x]] + (line[next[x]] - line[cell[x]]) * blend[x];
      h[row + x] += amount * (shape ? shape(n) : n);
    }
  }
}

/** One 5 m pass of the groomer, 10 m long. Rounded ribs with tight valleys,
 * crumbled where the tiller skipped, and a ragged seam where passes meet. */
function corduroy() {
  const W = 1024, H = 512, RIBS = 52;
  const rand = mulberry32(6566);
  return relief(W, H, 460, 260, (h) => {
    const crumble = new Float32Array(W * H);
    octave(crumble, W, 26, 34, 0.5, rand);
    octave(crumble, W, 104, 90, 0.5, rand);
    const wander = new Float32Array(W * H);
    octave(wander, W, 7, 9, 1, rand);
    const rib = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) rib[i] = Math.pow(Math.abs(Math.sin((i * Math.PI) / 1024)), 0.62);
    for (let y = 0, i = 0; y < H; y++)
      for (let x = 0; x < W; x++, i++) {
        const c = crumble[i];
        const seam = Math.max(0, 1 - Math.min(x, W - x) / (17 + 9 * wander[i]));
        const worn = Math.max(0.15, 1 - 1.7 * Math.max(0, c - 0.16)) * (1 - 0.85 * seam);
        const phase = (x * RIBS) / W + 0.08 * wander[i];
        h[i] = 0.27 * worn * rib[Math.floor((phase - Math.floor(phase)) * 1024)] + 0.13 * c + 0.3 * seam * seam * (1 + c);
      }
    octave(h, W, 256, 128, 0.05, rand);
    octave(h, W, 512, 256, 0.045, rand);
  });
}

/** Untouched snow: soft drifts, wind ripples with a steep lee side and grain. */
function powder() {
  const S = 512;
  const rand = mulberry32(48113);
  return relief(S, S, 640, 640, (h) => {
    octave(h, S, 3, 4, 0.9, rand);
    octave(h, S, 7, 6, 0.42, rand);
    const warp = new Float32Array(S * S);
    octave(warp, S, 5, 5, 0.62, rand);
    octave(warp, S, 13, 9, 0.2, rand);
    const gust = new Float32Array(S * S);
    octave(gust, S, 4, 5, 1, rand);
    for (let y = 0, i = 0; y < S; y++)
      for (let x = 0; x < S; x++, i++) {
        const p = (y * 15 + x * 4) / S + 1.15 * warp[i],
          f = p - Math.floor(p);
        // A long windward ramp, then a short drop.
        const crest = f < 0.72 ? f / 0.72 : (1 - f) / 0.28;
        h[i] += 0.17 * Math.max(0, 0.5 + gust[i]) * crest * crest * (3 - 2 * crest);
      }
    octave(h, S, 38, 44, 0.075, rand);
    octave(h, S, 85, 85, 0.05, rand);
    octave(h, S, 190, 190, 0.032, rand);
    octave(h, S, 256, 256, 0.028, rand);
  });
}

let maps: { pisteMap: { value: T.Texture }; powderMap: { value: T.Texture } } | undefined;
const snowMaps = () => (maps ??= { pisteMap: { value: corduroy() }, powderMap: { value: powder() } });

/** Slope bytes back to a signed slope. */
const SLOPE = 'vec2 slope(vec4 t) { return t.rg * 2.0078 - 1.0078; }';

/** Runs after the built-in lights. `directLight` still holds the sun with the
 * cast shadow applied. Light enters snow and leaves again nearby, so faces
 * just past the terminator glow, crests lean towards the sun, and shade is
 * filled by blue sky. `cavity` is the open sky seen from this point. */
const RESPONSE = /* glsl */ `
  {
    vec3 sun = directLight.color * RECIPROCAL_PI;
    float facing = dot(normal, directLight.direction);
    float wrapped = saturate((facing + .42) / 1.42);
    float buried = max(0., wrapped * wrapped - saturate(facing) * saturate(facing));
    float ahead = saturate(dot(geometryViewDir, -directLight.direction) * .5 + .5);
    float graze = 1. - saturate(dot(normal, geometryViewDir));
    float forward = ahead * ahead * ahead * graze * graze * graze;
    // The film curve squeezes highlights hard. Expanding the sun's falloff first
    // keeps form in the brightest snow, with level ground held at white.
    reflectedLight.directDiffuse *= SUN_GAIN * pow(saturate(facing) * 1.47, .95) * mix(.5, 1., cavity);
    reflectedLight.directDiffuse += diffuseColor.rgb * sun * (vec3(.5, .74, 1.) * buried * .9 + vec3(1., .95, .87) * forward * 1.3);
    reflectedLight.indirectDiffuse *= SKY_GAIN * cavity * (.45 + .55 * snowShadow / snowShadow.b);
  }
`;

function dress(
  material: T.MeshStandardMaterial, key: string, uniforms: Record<string, T.IUniform>,
  vertex: { head: string; normal?: string; main: string },
  fragment: { head: string; surface: string; finish?: string; output?: string }
) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { snowShadow: lightUniforms.snowShadow });
    const swap = (source: string, chunk: string, text: string) =>
      source.replace(`#include <${chunk}>`, `#include <${chunk}>\n${text}`);
    let v = swap(shader.vertexShader, 'common', vertex.head);
    if (vertex.normal) v = v.replace('#include <beginnormal_vertex>', vertex.normal);
    shader.vertexShader = swap(v, 'begin_vertex', vertex.main);
    let f = swap(shader.fragmentShader, 'common', `
      #define SUN_GAIN vec3(1.3, 1.28, 1.25)
      #define SKY_GAIN 1.12
      uniform vec3 snowShadow;
      ${SLOPE}
      ${fragment.head}`);
    f = swap(f, 'normal_fragment_maps', fragment.surface);
    f = swap(f, 'lights_fragment_end', RESPONSE + (fragment.finish ?? ''));
    if (fragment.output) f = f.replace('#include <opaque_fragment>', fragment.output + '\n#include <opaque_fragment>');
    shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** The slope itself. `uv` is metres across from the centre line and metres
 * along the current 60 m patch, so every pattern must repeat within 60 m. */
export function groundMaterial(tier: Tier) {
  const rich = tier !== 'low';
  // Ribs run away from the camera, where only anisotropic filtering keeps
  // them. The irregular powder needs far less.
  const { pisteMap, powderMap } = snowMaps();
  pisteMap.value.anisotropy = { low: 2, medium: 4, high: 8 }[tier];
  powderMap.value.anisotropy = { low: 1, medium: 2, high: 4 }[tier];
  return dress(
    new T.MeshStandardMaterial({ color: 0xf7faff, roughness: 0.88 }),
    'snow-ground-' + rich,
    { pisteMap, powderMap },
    {
      head: 'varying vec2 vSnow; varying vec3 vUp;',
      main: 'vSnow = uv; vUp = normal;'
    },
    {
      head: /* glsl */ `
        ${rich ? '#define SNOW_RICH' : ''}
        varying vec2 vSnow;
        varying vec3 vUp;
        uniform sampler2D pisteMap, powderMap;
        // A few crystals happen to face halfway between the sun and the eye.
        // Each is drawn at a fixed size in pixels, on a grid that coarsens
        // with distance, so it can sparkle but never crawl.
        float glint(vec2 m, vec2 mx, vec2 my, vec3 halfway) {
          float det = mx.x * my.y - mx.y * my.x;
          det = abs(det) < 1e-9 ? 1e-9 : det;
          float cell = .015 * exp2(ceil(log2(max(sqrt(abs(det)) * 9. / .015, 1.))));
          vec2 id = floor(m / cell);
          uvec2 q = uvec2(ivec2(id) + 32768) * uvec2(1597334673u, 3812015801u);
          uint n = (q.x ^ q.y) * 1597334673u;
          n = (n ^ (n >> 15)) * 2246822519u;
          uint k = (n ^ (n >> 13)) * 3266489917u;
          vec4 r = vec4(n & 0xffffu, n >> 16, k & 0xffffu, k >> 16) / 65535.;
          vec2 off = m - (id + .22 + .56 * r.xy) * cell;
          vec2 p = vec2(off.x * my.y - off.y * my.x, off.y * mx.x - off.x * mx.y) / det;
          vec2 tilt = (r.zw - .5) * 1.5 - halfway.xz / max(halfway.y, .2);
          return exp(-dot(p, p) * 1.1) * (.3 + r.x) * exp(-dot(tilt, tilt) * 95.);
        }`,
      surface: /* glsl */ `
        float range = length(vViewPosition);
        vec2 m = vSnow;
        vec4 drift = texture2D(powderMap, vec2(2. * m.x + m.y, 2. * m.y - m.x) / 60.);
        float across = abs(m.x);
        // The edge of the piste is ragged, with a low bank left by the tiller.
        float brink = across - 11.35 + (drift.b - .5) * 2.6;
        float wild = smoothstep(-.18, .3, brink);
        float worn = smoothstep(.3, .62, drift.b);
        vec4 rib = texture2D(pisteMap, vec2(m.x / 5. + .5, m.y / 10.));
        vec2 tilt = slope(rib) * (1. - wild) * mix(1.5, .75, worn);
        float cavity = mix(.78 + .3 * rib.b, 1., wild);
        vec2 lumps = slope(drift);
        lumps = vec2(2. * lumps.x - lumps.y, lumps.x + 2. * lumps.y) * .447;
        tilt += lumps * mix(.2, .95, wild);
        float bank = brink * 2.3;
        tilt.x += sign(m.x) * -1.05 * bank * exp(-bank * bank);
        #ifdef SNOW_RICH
          vec4 ripple = texture2D(powderMap, vec2(3. * m.x + m.y, 3. * m.y - m.x) / 20.);
          vec2 ripples = slope(ripple);
          ripples = vec2(3. * ripples.x - ripples.y, ripples.x + 3. * ripples.y) * .316;
          tilt += ripples * mix(.3, 1.25, wild);
          cavity *= mix(1., .74 + .5 * ripple.b, wild);
          tilt += slope(texture2D(powderMap, m / 1.25)) * mix(.75, .65, wild);
          // Lines left by earlier riders, softened by the wind.
          vec4 path = vec4(-7.4, -2.9, 3.4, 7.1) +
            vec4(2.1, 1.5, -2.3, 1.7) * sin(m.y * vec4(.20944, .31416, .20944, .41888) + vec4(.4, 2.1, 3.9, 5.2));
          float girth = max(.15, fwidth(m.x) * 1.4);
          vec4 aside = (m.x - path) / girth;
          vec4 groove = exp(-aside * aside);
          float depth = .5 * .15 / girth * mix(.35, 1., worn) * (1. - wild);
          tilt.x += dot(aside * groove, vec4(1.7)) * depth;
          cavity -= dot(groove, vec4(.13)) * depth;
        #endif
        vec3 up = normalize(vUp / max(vUp.y, .2) + vec3(-tilt.x, 0., tilt.y));
        normal = normalize((viewMatrix * vec4(up, 0.)).xyz);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.93, .955, .985), wild) * (.965 + .07 * drift.b);`,
      finish: rich ? /* glsl */ `
        {
          float close = 1. - smoothstep(11., 30., range);
          vec2 mx = dFdx(m), my = dFdy(m);
          if (close > 0.) {
            vec3 halfway = inverseTransformDirection(normalize(directLight.direction + geometryViewDir), viewMatrix);
            reflectedLight.directSpecular += directLight.color * glint(m, mx, my, halfway) * close * 6.;
          }
        }` : ''
    }
  );
}

/** Marks pressed into the snow, and the soft contact shadow under a board. */
export function trackMaterial() {
  const material = dress(
    new T.MeshStandardMaterial({
      color: 0xf7faff, roughness: 0.88, transparent: true, depthWrite: false, side: T.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }),
    'snow-track',
    { powderMap: snowMaps().powderMap, sunDirection: lightUniforms.sunDirection },
    {
      head: `
        attribute vec4 imprint, lie;
        attribute float wash;
        varying vec4 stamp, vLie;
        varying float skid;`,
      // Slope across and along the hill at this vertex.
      normal: 'vec3 objectNormal = normalize(vec3(-lie.z, 1., lie.w));',
      main: `
        skid = wash;
        vLie = lie;
        stamp = imprint;`
    },
    {
      head: /* glsl */ `
        varying vec4 stamp, vLie;
        varying float skid;
        uniform sampler2D powderMap;
        uniform vec3 sunDirection;`,
      surface: /* glsl */ `
        // x runs across the strip. The engaged edge digs a deep narrow wall and
        // the base planes a ramp up to the other side. Loose snow is thrown
        // over both rims. A sideways board leaves a wide churned scrape.
        float range = length(vViewPosition);
        float girth = max(vLie.x, .06);
        vec4 crumb = texture2D(powderMap, vec2(stamp.x * girth * 3.7, stamp.y * 2.9));
        vec4 clod = texture2D(powderMap, vec2(stamp.x * girth * 1.3 + .3, stamp.y * .83));
        float x = stamp.x + (crumb.b - .5) * (.1 + .2 * skid) + (clod.b - .5) * .16;
        float u = abs(x);
        float soft = .05 + min(.3, fwidth(stamp.x) * 1.2);
        float bite = clamp(x * stamp.w, -1., 1.);
        float inside = 1. - smoothstep(.58 - soft, .58 + soft, u);
        float rim = (u - .72) / .14;
        float lip = exp(-rim * rim) * (.8 - .5 * bite) * smoothstep(.18, .75, crumb.b);
        float cliff = (u - .58) / soft;
        float wall = exp(-cliff * cliff) * (1. - .72 * skid) * (.6 + .65 * bite);
        // Height slope across, in metres per metre.
        float carve = sign(x) * wall * 1.5 - sign(x) * rim * lip * 1.5 + stamp.w * inside * -.42 * (1. - skid);
        vec2 rough = slope(crumb) * mix(.55, 1.2, skid) + slope(clod) * mix(.2, .7, skid);
        rough = rough * (inside + 2.2 * lip);
        vec2 tilt = carve * vec2(1., -vLie.y) + rough;
        // The sun is low enough for one wall to shade the floor beside it.
        float sunward = dot(sunDirection.xz, vec2(1., vLie.y)) >= 0. ? 1. : -1.;
        float reach = .3 + .25 * abs(stamp.w);
        float toward = x * sunward;
        float shaded = smoothstep(.6 - reach - soft, .6 - reach + soft, toward) * (1. - smoothstep(.58, .58 + soft, toward));
        shaded *= 1. - .6 * skid;
        // The thrown rim casts its own narrow shadow away from the sun.
        float lee = (toward + .88) / .075;
        shaded = max(shaded, .6 * exp(-lee * lee) * smoothstep(.2, .7, crumb.b)) * step(0., stamp.z);
        float cavity = 1. - .22 * inside * (1.4 - .8 * crumb.b) + .12 * lip;
        vec3 up = normalize(vec3(-vLie.z - tilt.x, 1., vLie.w + tilt.y));
        normal = normalize((viewMatrix * vec4(up, 0.)).xyz);
        float cover = max(max(inside, shaded), clamp(lip * 1.5, 0., 1.)) * (1. - smoothstep(.94, 1., abs(stamp.x)));
        cover *= smoothstep(.18, .5, stamp.z) * (1. - smoothstep(20., 58., range));`,
      finish: 'reflectedLight.directDiffuse *= 1. - .82 * shaded;',
      output: /* glsl */ `
        if (stamp.z < 0.) {
          float shade = max(0., 1. - dot(stamp.xy, stamp.xy));
          outgoingLight = vec3(.02, .05, .11);
          diffuseColor.a = -stamp.z * shade * shade;
        } else diffuseColor.a = cover;`
    }
  );
  material.forceSinglePass = true;
  return material;
}
