import * as T from 'three';
import { lightUniforms } from './Light';

const SIZE = 256;

/** Tiling value noise. `cells` is the number of lattice cells per tile. */
function tiled(cells: number, seed: number) {
  const lattice = new Float32Array(cells * cells);
  let s = seed;
  for (let i = 0; i < lattice.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    lattice[i] = s / 0xffffffff;
  }
  return (u: number, v: number) => {
    const x = u * cells + 4 * cells,
      y = v * cells + 4 * cells;
    const x0 = Math.floor(x),
      y0 = Math.floor(y);
    const fx = x - x0,
      fy = y - y0;
    const a = (x0 % cells) + (y0 % cells) * cells,
      b = ((x0 + 1) % cells) + (y0 % cells) * cells;
    const c = (x0 % cells) + ((y0 + 1) % cells) * cells,
      d = ((x0 + 1) % cells) + ((y0 + 1) % cells) * cells;
    const sx = fx * fx * (3 - 2 * fx),
      sy = fy * fy * (3 - 2 * fy);
    return (
      (lattice[a] + (lattice[b] - lattice[a]) * sx) * (1 - sy) + (lattice[c] + (lattice[d] - lattice[c]) * sx) * sy
    );
  };
}

/** One tile of outerwear, about 22 cm square. RG holds the slope of a ripstop
 * weave over hand-sized crinkles. BA holds the slope of long compression
 * folds, which the shader deepens wherever a joint is bent. */
function clothTexture(): T.DataTexture {
  const fine = new Float32Array(SIZE * SIZE),
    fold = new Float32Array(SIZE * SIZE);
  const n4 = tiled(4, 11),
    n7 = tiled(7, 23),
    n15 = tiled(15, 37),
    n31 = tiled(31, 5),
    n3 = tiled(3, 91);
  const ridge = (n: number) => 1 - Math.abs(2 * n - 1);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE,
        v = y / SIZE,
        i = y * SIZE + x;
      const crinkle = ridge(n4(u, v)) * 1.5 + ridge(n7(u + 0.3, v)) * 0.95 + n15(u, v) * 0.42 + n31(u, v) * 0.16;
      const thread = ((x >> 1) + (y >> 1)) & 1 ? 0.028 : 0;
      const ripstop = x % 16 === 0 || y % 16 === 0 ? 0.05 : 0;
      fine[i] = crinkle * 1.15 + thread + ripstop;
      const warp = (n3(u, v) - 0.5) * 1.5 + (n7(u, v) - 0.5) * 0.4;
      const crest = 0.5 + 0.5 * Math.sin((v * 3 + warp) * 2 * Math.PI);
      fold[i] = crest * crest * (0.45 + 0.9 * n4(u + 0.5, v)) * 5.5;
    }
  const data = new Uint8Array(SIZE * SIZE * 4);
  const slope = (h: Float32Array, x: number, y: number, dx: number, dy: number, gain: number) =>
    Math.max(
      0,
      Math.min(
        255,
        127.5 +
          127.5 *
            gain *
            (h[((y - dy + SIZE) % SIZE) * SIZE + ((x - dx + SIZE) % SIZE)] -
              h[((y + dy) % SIZE) * SIZE + ((x + dx) % SIZE)])
      )
    );
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      data[i] = slope(fine, x, y, 1, 0, 3.2);
      data[i + 1] = slope(fine, x, y, 0, 1, 3.2);
      data[i + 2] = slope(fold, x, y, 1, 0, 2.3);
      data[i + 3] = slope(fold, x, y, 0, 1, 2.3);
    }
  const texture = new T.DataTexture(data, SIZE, SIZE, T.RGBAFormat);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Board art, stored as inks. Red takes the board colour, green the pale ink
 * and blue the accent, so one texture serves every rider and cosmetic. The
 * left half is the topsheet and the right half is the base. */
function boardTexture(): T.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const ink = (r: number, g: number, b: number) => `rgb(${r * 255},${g * 255},${b * 255})`;
  const shape = (points: number[][], fill: string) => {
    c.fillStyle = fill;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.fill();
  };
  c.fillStyle = '#000';
  c.fillRect(0, 0, 512, 1024);
  for (const [x, base] of [
    [0, 0],
    [256, 1]
  ]) {
    c.save();
    c.beginPath();
    c.rect(x, 0, 256, 1024);
    c.clip();
    c.translate(x, 0);
    const wash = c.createLinearGradient(0, 0, 0, 1024);
    wash.addColorStop(0, ink(0.95, 0.05, 0));
    wash.addColorStop(0.36, ink(0.62, 0, 0));
    wash.addColorStop(0.5, ink(0.12, 0, 0));
    wash.addColorStop(0.64, ink(0.62, 0, 0));
    wash.addColorStop(1, ink(0.95, 0.05, 0));
    c.fillStyle = base ? ink(1, 0, 0) : wash;
    c.fillRect(0, 0, 256, 1024);
    // Two faceted peaks, one for each end of a board ridden both ways.
    for (const flip of [0, 1]) {
      c.save();
      if (flip) {
        c.translate(256, 1024);
        c.rotate(Math.PI);
      }
      const summit = [118, 96],
        foot = 408;
      shape([[-30, foot], [20, 292], [58, 236], summit, [104, 262], [132, foot]], ink(base ? 0 : 0.36, 0.86, 0));
      shape([summit, [104, 262], [132, foot], [292, foot], [226, 268], [176, 208]], ink(base ? 0.12 : 0.05, 0.03, 0));
      shape([summit, [132, 178], [122, 236], [158, 296], [176, 208]], ink(0.2, 0.44, 0));
      shape([[-30, foot], [44, 336], [92, 372], [132, foot]], ink(0.55, 0.2, 0));
      shape([[184, 330], [226, 268], [292, foot], [206, foot]], ink(0.24, 0, 0.1));
      shape([[-20, 452], [276, 388], [276, 412], [-20, 476]], ink(0, 0, 1));
      shape([[-20, 484], [276, 420], [276, 427], [-20, 491]], ink(0, 1, 0));
      c.restore();
    }
    // Contour lines run under the feet, like the map of a hill.
    c.strokeStyle = ink(base ? 0.2 : 0.5, 0.12, 0);
    c.lineWidth = 2;
    for (let line = 0; line < 13; line++) {
      c.beginPath();
      for (let i = 0; i <= 26; i++) {
        const px = i * 10,
          py = 505 + (line - 6) * 11 + Math.sin(i * 0.31 + line * 0.24) * 15 + Math.sin(i * 0.13 - line * 0.4) * 12;
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      }
      c.stroke();
    }
    // Scuffs from edges, boots and lift lines.
    c.globalAlpha = 0.2;
    c.lineWidth = 1;
    for (let i = 0; i < 44; i++) {
      const px = (i * 97) % 256,
        py = (i * 389) % 1024;
      c.strokeStyle = i % 3 ? '#000' : ink(0.6, 0.5, 0);
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px + ((i * 31) % 36) - 18, py + ((i * 53) % 90) - 45);
      c.stroke();
    }
    c.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.NoColorSpace;
  texture.anisotropy = 8;
  return texture;
}

let cloth: T.DataTexture | undefined;
let board: T.Texture | null | undefined;

export interface RiderUniforms {
  /** Extra snow caught in the cloth after a fall, 0 to 1. */
  caked: { value: number };
  /** Metres of ripple in loose cloth. */
  flutter: { value: number };
}

/** One material for the whole rider. Vertices carry colour, roughness,
 * metalness, cloth strength and resting snow, so clothes, skin, rubber, metal
 * and mirrored lenses are drawn together. A cloth strength of -1 is a lens. */
export function riderMaterial(uniforms: RiderUniforms, coating: T.Color): T.MeshStandardMaterial {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  cloth ??= clothTexture();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      clothMap: { value: cloth },
      coating: { value: coating },
      windTime: lightUniforms.windTime
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 surface;
        uniform float flutter;
        uniform float windTime;
        varying vec4 vSurface;
        varying vec2 vCloth;
        varying float vCrease;`
      )
      .replace(
        '#include <skinbase_vertex>',
        `#include <skinbase_vertex>
        vSurface = surface;
        vCloth = uv;
        vCrease = 0.0;
        #ifdef USE_SKINNING
          // How far apart the two bones pulling on this cloth have turned.
          mat3 strain = mat3(boneMatX) - mat3(boneMatY);
          float bent = sqrt(dot(strain[0], strain[0]) + dot(strain[1], strain[1]) + dot(strain[2], strain[2]));
          vCrease = clamp(2.0 * skinWeight.x * skinWeight.y * bent, 0.0, 1.0);
        #endif`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float loose = max(surface.z, 0.0);
        // Blended joints lose volume, and real sleeves bunch up there.
        transformed += normal * loose * vCrease * 0.017;
        transformed += normal * loose * flutter *
          sin(windTime * 37.0 + position.y * 31.0 + position.x * 17.0) * sin(windTime * 23.0 + position.z * 29.0);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D clothMap;
        uniform vec3 coating;
        uniform float caked;
        varying vec4 vSurface;
        varying vec2 vCloth;
        varying float vCrease;`
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y;')
      .replace(
        '#include <normal_fragment_maps>',
        `
        float woven = max(vSurface.z, 0.0);
        vec4 fine = texture2D(clothMap, vCloth);
        vec4 deep = texture2D(clothMap, vCloth * vec2(0.5, 0.61) + 0.37);
        vec2 tilt = (fine.xy * 2.0 - 1.0) * 0.5 + (deep.zw * 2.0 - 1.0) * (0.13 + 1.5 * vCrease);
        // Screen-space tangents need no attribute and follow the skinned cloth.
        vec3 q0 = dFdx(vViewPosition), q1 = dFdy(vViewPosition);
        vec2 st0 = dFdx(vCloth), st1 = dFdy(vCloth);
        vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
        vec3 tu = q1p * st0.x + q0p * st1.x;
        vec3 tv = q1p * st0.y + q0p * st1.y;
        float reach = max(dot(tu, tu), dot(tv, tv));
        float fit = reach > 0.0 ? inversesqrt(reach) * faceDirection : 0.0;
        normal = normalize(normal - (tu * tilt.x + tv * tilt.y) * fit * woven);
        diffuseColor.rgb *= 1.0 - woven * (0.4 * vCrease * (1.0 - deep.w) + 0.16 * (1.0 - fine.y));

        vec3 upward = inverseTransformDirection(normal, viewMatrix);
        if (vSurface.z < -0.5) {
          // A mirrored lens: the coating shifts with angle and the skyline
          // of peaks and forest cuts across the reflected sky.
          vec3 view = normalize(vViewPosition);
          float graze = 1.0 - abs(dot(view, normal));
          diffuseColor.rgb = mix(vColor.rgb, coating, smoothstep(0.08, 0.75, graze + 0.25 * upward.y));
          vec3 seen = inverseTransformDirection(reflect(-view, normal), viewMatrix);
          float around = atan(seen.x, seen.z);
          float skyline = 0.1 + 0.055 * sin(around * 5.0) + 0.045 * abs(sin(around * 11.0 + 1.0)) + 0.012 * sin(around * 47.0);
          float land = smoothstep(-0.05, 0.0, seen.y) * smoothstep(skyline + 0.02, skyline - 0.02, seen.y);
          diffuseColor.rgb *= 1.0 - 0.62 * land;
        } else {
          float flecks = 1.2 * fine.x + 1.3 * deep.x + 0.3 * (fine.y + deep.w) - 1.55;
          float resting = vSurface.w * (0.35 + 0.65 * smoothstep(-0.25, 0.65, upward.y));
          float cover = smoothstep(0.34, 0.66, max(resting, caked * (0.42 + 0.3 * upward.y) * (0.45 + 0.55 * woven)) + flecks * 0.4) * 0.93;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 0.97), cover);
          roughnessFactor = mix(roughnessFactor, 0.88, cover);
          metalnessFactor *= 1.0 - cover;
        }`
      );
  };
  material.customProgramCacheKey = () => 'rider';
  return material;
}

/** Glossy topsheet, plastic sidewall, steel edge and sintered base. */
export function boardMaterial(color: T.Color, accent: T.Color): T.MeshStandardMaterial {
  if (board === undefined) board = boardTexture();
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, map: board });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { inkColor: { value: color }, inkAccent: { value: accent } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surface;\nvarying vec4 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 inkColor;\nuniform vec3 inkAccent;\nvarying vec4 vSurface;'
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec3 inks = texture2D(map, vMapUv).rgb;
          vec3 art = vec3(0.012, 0.018, 0.03) + inkColor * inks.r + vec3(0.82, 0.86, 0.88) * inks.g + inkAccent * inks.b;
          diffuseColor.rgb = mix(vec3(1.0), min(art, vec3(0.95)), vSurface.z);
        #endif`
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y;')
      .replace(
        '#include <normal_fragment_maps>',
        `float dust = smoothstep(0.35, 0.8, vSurface.w);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 0.97), dust);
        roughnessFactor = mix(roughnessFactor, 0.88, dust);`
      );
  };
  material.customProgramCacheKey = () => 'rider-board';
  return material;
}
