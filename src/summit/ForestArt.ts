import * as T from 'three';

type RNG = () => number;
export function randomSource(seed: number): RNG {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const W = 160,
  H = 256;
const TAU = Math.PI * 2;

// One tile is a single drooping branch, seen from above. The leading edge
// carries irregular snow pillows while the needle tips still show underneath.
function bough(c: CanvasRenderingContext2D, rng: RNG, cover: number) {
  const tuft = (x: number, y: number, x2: number, y2: number, color: string, w: number) => {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x - w, y);
    c.quadraticCurveTo(x2 - w, y2 - w, x2, y2);
    c.quadraticCurveTo(x2 + w, y2 - w, x + w, y);
    c.fill();
  };
  const snow: [number, number, number, number][] = [];
  for (let i = 0; i < 36; i++) {
    const y = 214 - (202 * i) / 35;
    const side = i % 2 === 0 ? 1 : -1;
    const dx = side * (0.75 + 0.25 * rng()) * (9 + 44 * Math.sin(0.3 + 2.68 * (i / 35)));
    const dy = 17 + 19 * rng();
    tuft(80, y, 80 + dx, y + dy, '#122624', 8);
    for (let j = 0; j < 38; j++) {
      const u = rng();
      const x = 80 + dx * u,
        y1 = y + dy * u;
      const tx = x + side * (rng() * 25 - 7),
        ty = y1 + rng() * 26 - 4;
      tuft(
        x,
        y1,
        tx,
        ty,
        ['#132c29', '#184033', '#265244', '#39624f', '#47685c'][Math.floor(rng() * 5)],
        0.65 + 1.6 * rng()
      );
    }
    if (rng() < cover) snow.push([80, y, dx, dy]);
  }
  for (const [x, y, dx, dy] of snow) {
    const reach = 0.23 + rng() * 0.67;
    const r = 5 + rng() * 7;
    for (let i = 6; i >= 0; i--) {
      const u = (i / 6) * reach;
      const cx = x + dx * u + rng() * 4,
        cy = y + dy * u;
      const radius = r + rng() * 6 - u * 3;
      for (let k = 0; k < 3; k++) {
        c.fillStyle = ['#91abbd', '#d2e4f3', '#f9fdff'][k];
        c.beginPath();
        c.ellipse(cx - k * 0.65, cy + 5 - k * 2.5, radius, radius * 0.75, Math.atan2(dy, dx), 0, TAU);
        c.fill();
      }
    }
  }
}

// Coarse and fine scales of noise simulate fissures in bark and exposed stone.
function grain(c: CanvasRenderingContext2D, rng: RNG, bark: boolean) {
  const im = c.createImageData(W, H),
    pixels = im.data;
  const coarse = Float32Array.from({ length: 4096 }, () => rng() - 0.5);
  const value = (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      a = x - i,
      b = y - j;
    const id = (j * 64 + i + 4096) % 4096;
    return (
      (1 - b) * ((1 - a) * coarse[id] + a * coarse[(id + 1) % 4096]) +
      b * ((1 - a) * coarse[(id + 64) % 4096] + a * coarse[(id + 65) % 4096])
    );
  };
  for (let i = 0; i < W * H; i++) {
    const x = i % W,
      y = Math.floor(i / W);
    const n = bark ? value(x * 0.27, y * 0.035) : value(x / 36, (y - x * 0.3) / 12);
    const v = 186 + 82 * n + 55 * value(x / 5, y / 4) + rng() * 42 - 21;
    pixels[i * 4] = pixels[i * 4 + 1] = pixels[i * 4 + 2] = v;
    pixels[i * 4 + 3] = 255;
  }
  c.putImageData(im, bark ? 0 : W, 0);
}

export function forestAtlas(): T.CanvasTexture {
  const source = document.createElement('canvas');
  source.width = W * 4;
  source.height = H * 2;
  const c = source.getContext('2d', { willReadFrequently: true })!;
  const rng = randomSource(28347);
  grain(c, rng, true);
  grain(c, rng, false);
  for (let i = 2; i < 8; i++) {
    c.save();
    c.translate((i % 4) * W, Math.floor(i / 4) * H);
    bough(c, rng, [0, 0, 0.05, 0.14, 0.47, 0.65, 0.8, 0.93][i]);
    c.restore();
  }
  const atlas = new T.CanvasTexture(source);
  atlas.colorSpace = T.SRGBColorSpace;
  return atlas;
}

class MeshBuilder {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];

  vertex(tile: number, x: number, y: number, z: number, u: number, v: number, color: T.Color) {
    this.position.push(x, y, z);
    this.uv.push(((tile % 4) + 0.025 + u * 0.95) / 4, 1 - ((tile >> 2) + 0.02 + v * 0.96) / 2);
    this.color.push(color.r, color.g, color.b);
    return this.position.length / 3 - 1;
  }

  face(i: number, j: number, k: number) {
    this.index.push(i, j, k);
  }

  finish() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

// Normalized to height one. Each whorl has its own phase and branch spacing.
// Two creases in the bough make its heavy tip sag, then turn up towards light.
export function spruce(seed: number) {
  const rng = randomSource(seed);
  const b = new MeshBuilder();
  const white = new T.Color(0xffffff);
  const base = 0.19 + rng() * 0.05;
  const spread = 0.15 + rng() * 0.055;
  const bark = new T.Color(0x725443);
  for (let i = 0; i <= 9; i++) {
    const phi = (i * TAU) / 9;
    for (let j = 0; j < 3; j++) {
      const r = [0.034, 0.021, 0.001][j];
      const k = b.vertex(0, Math.cos(phi) * r, [-0.18, 0.15, 0.995][j], Math.sin(phi) * r, i / 9, j / 2, bark);
      if (j && i) {
        b.face(k - 4, k - 3, k);
        b.face(k - 4, k, k - 1);
      }
    }
  }
  let phase = 0;
  const cover = rng() * 0.35 + 0.48;
  const layers = 15;
  for (let h = 0; h < layers; h++) {
    const f = 1 - Math.pow(1 - h / layers, 1.35);
    const count = Math.round(8 - 4 * f + rng() * 1.5);
    phase += rng() * 3.2 + 0.3;
    for (let j = 0; j < count; j++) {
      const phi = phase + ((j + rng() * 0.36) * TAU) / count;
      const a = Math.cos(phi),
        s = Math.sin(phi);
      const y = base + f * (1 - base) + (rng() - 0.5) * (0.072 - 0.056 * f);
      const reach = spread * Math.pow(1 - f, 0.52) * (0.72 + rng() * 0.55);
      const slope = 0.25 + rng() * 0.54 - f * f * 0.38;
      const tile = rng() < cover + f * 0.21 ? 4 + Math.floor(rng() * 4) : 2 + Math.floor(rng() * 2);
      const tint = white.clone().multiplyScalar(0.79 + 0.2 * rng() + 0.12 * f);
      const dark = tint.clone().multiplyScalar(0.32);
      for (let v = 0; v < 3; v++) {
        const t = v / 2;
        const along = (t * 1.08 - 0.06) * reach;
        const drop = (slope * t + (v === 1 ? 0.125 : 0)) * reach;
        for (let u = -1; u <= 1; u++) {
          const lateral = u * (0.64 + f * 0.17) * reach;
          const y1 = y - drop - Math.abs(u) * reach * (v === 1 ? 0.34 : 0.23);
          const k = b.vertex(
            tile,
            along * a + lateral * s,
            y1,
            along * s - lateral * a,
            (u + 1) / 2,
            t,
            v === 0 ? dark : tint
          );
          if (v && u > -1) {
            b.face(k - 4, k - 1, k);
            b.face(k - 4, k, k - 3);
          }
        }
      }
    }
  }
  return b.finish();
}

// Scatter split seams through a tilted rock. A separate rim and cap continue
// over the upper faces to leave an irregular lip of wind-packed snow.
export function granite(seed: number) {
  const rng = randomSource(seed);
  const b = new MeshBuilder();
  const count = 13;
  const stone = new T.Color(0x817e7f);
  const snow = new T.Color(0xffffff).multiplyScalar(1.6);
  const nose = 0.15 + rng() * 0.3;
  const dim = 0.6 + rng() * 0.34;
  const rise = 0.65 + 0.55 * rng();
  const side = rng() * 0.5 - 0.25;
  const rings = [-1.1, 0.13, 0.59, 0.65, 0.8, 0.96, 1];
  const ribs = Array.from({ length: count }, (_, i) => {
    const ph = (TAU * (i + rng() * 0.55)) / count;
    const r = 0.86 + rng() * 0.21;
    return { x: r * Math.cos(ph), z: r * Math.sin(ph) * dim, edge: rng() * 0.39 - 0.19 };
  });
  const rows = rings.map((h, j) =>
    ribs.map(({ x, z, edge }) => {
      const r = j === 6 ? 0 : [0.9, 1, 0.9, 0.96, 0.88, 0.55][j] + rng() * 0.065;
      const y =
        j === 6 ? h * rise : h * rise + (x * side + z * nose) * r + (j >= 2 && j <= 4 ? edge : rng() * 0.065);
      return new T.Vector3(x * r + h * 0.17, y, z * r);
    })
  );
  for (let j = 1; j < rings.length; j++) {
    for (let k = 0; k < count; k++) {
      const v = j > 2;
      const tint = v ? snow : stone.clone().multiplyScalar(0.48 + rng() * 0.83);
      const uv = (level: number, i: number) => {
        const pos = rows[level][i % count];
        const u = v ? (pos.x + 1.5) / 3 : (i % 4) / 3;
        const t = v ? (pos.z + 1.5) / 3 : 1 - level / 3;
        return b.vertex(1, pos.x, pos.y, pos.z, u, t, tint);
      };
      const x = uv(j - 1, k),
        y = uv(j, k),
        z = uv(j, k + 1),
        w = uv(j - 1, k + 1);
      b.face(x, y, z);
      b.face(x, z, w);
    }
  }
  return b.finish();
}

// Far trees are impostors of the same geometry. Rasterize once, without
// creating a second WebGL context, and use a two-triangle cutout past the
// detail radius. Pixel depth resolves the boughs, including all needle gaps.
export function treeCards(geometries: T.BufferGeometry[], source: HTMLCanvasElement) {
  const w = 144,
    h = 288;
  const sheet = document.createElement('canvas');
  sheet.width = w * geometries.length;
  sheet.height = h;
  const c = sheet.getContext('2d')!;
  const atlas = source.getContext('2d')!.getImageData(0, 0, source.width, source.height).data;
  geometries.forEach((g, n) => {
    const im = c.createImageData(w, h);
    const dst = im.data;
    const zbuf = new Float32Array(w * h).fill(-10);
    const { position: p, color, normal, uv } = g.attributes;
    const idx = g.index!.array;
    const vertices = Array.from({ length: p.count }, (_, k) => ({
      x: w * 0.5 + p.getX(k) * h,
      y: h * (1 - p.getY(k) + p.getZ(k) * 0.24),
      z: p.getZ(k),
      u: uv.getX(k) * source.width,
      v: (1 - uv.getY(k)) * source.height,
      shade: 0.65 + 0.22 * normal.getY(k) - 0.2 * normal.getX(k)
    }));
    for (let i = 0; i < idx.length; i += 3) {
      const a = vertices[idx[i]],
        b = vertices[idx[i + 1]],
        d = vertices[idx[i + 2]];
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, d.x)));
      const x1 = Math.min(w, Math.ceil(Math.max(a.x, b.x, d.x)));
      const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, d.y)));
      const y1 = Math.min(h, Math.ceil(Math.max(a.y, b.y, d.y)));
      const det = (d.x - a.x) * (b.y - a.y) - (d.y - a.y) * (b.x - a.x);
      if (Math.abs(det) < 0.001) continue;
      const tint = [color.getX(idx[i + 1]), color.getY(idx[i + 1]), color.getZ(idx[i + 1])].map((v) =>
        Math.sqrt(v)
      );
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const u = ((d.x - a.x) * (y - a.y) - (d.y - a.y) * (x - a.x)) / det;
          const v = ((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / det;
          const t = 1 - u - v;
          if (u < 0 || v < 0 || t < 0) continue;
          const k = x + y * w,
            depth = a.z * t + b.z * u + d.z * v;
          if (zbuf[k] >= depth) continue;
          const src =
            4 * (Math.floor(a.u * t + b.u * u + d.u * v) + source.width * Math.floor(a.v * t + b.v * u + d.v * v));
          if (atlas[src + 3] < 90) continue;
          zbuf[k] = depth;
          const shade = a.shade * t + b.shade * u + d.shade * v;
          for (let ch = 0; ch < 3; ch++) dst[k * 4 + ch] = atlas[src + ch] * tint[ch] * shade;
          dst[k * 4 + 3] = 255;
        }
      }
    }
    c.putImageData(im, n * w, 0);
  });
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}
