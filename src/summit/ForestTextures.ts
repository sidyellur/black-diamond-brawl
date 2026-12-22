import * as T from 'three';

// Texture painting for the forest. Everything is drawn into typed arrays on
// the CPU: the mip chain has to be built by hand, because averaged alpha
// makes needles thin out and shimmer with distance.

export type RNG = () => number;
export function randomSource(seed: number): RNG {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Two layers that share one layout: `color` is sRGB albedo with coverage,
 * `detail` holds two channels of normal, a snow field and occlusion. */
export type Sheet = { width: number; height: number; color: Uint8Array<ArrayBuffer>; detail: Uint8Array<ArrayBuffer> };

export const TILE = 256;
export const ATLAS_COLUMNS = 3;
export const ATLAS_ROWS = 2;
/** Tiles 0 to 3 are boughs from above, 4 is a hanging curtain, 5 is bark. */
export const CURTAIN = 4;
export const BARK = 5;
export const ALPHA_REF = 0.42;

export function sheet(width: number, height: number): Sheet {
  return {
    width,
    height,
    color: new Uint8Array(width * height * 4),
    detail: new Uint8Array(width * height * 4)
  };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Tiling value noise on a 64 x 64 lattice. */
function noise(rng: RNG) {
  const lattice = Float32Array.from({ length: 4096 }, rng);
  return (x: number, y: number, wrapX = 64, wrapY = 64) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    let a = x - i,
      b = y - j;
    a *= a * (3 - 2 * a);
    b *= b * (3 - 2 * b);
    const i0 = ((i % wrapX) + wrapX) % wrapX,
      j0 = (((j % wrapY) + wrapY) % wrapY) * 64;
    const i1 = (i0 + 1) % wrapX,
      j1 = ((((j + 1) % wrapY) + wrapY) % wrapY) * 64;
    const top = lattice[j0 + i0] + (lattice[j0 + i1] - lattice[j0 + i0]) * a;
    return top + (lattice[j1 + i0] + (lattice[j1 + i1] - lattice[j1 + i0]) * a - top) * b;
  };
}

/** One tile's working layers, in floats so strokes can overlap softly. */
class Tile {
  readonly rgb = new Float32Array(TILE * TILE * 3);
  readonly alpha = new Float32Array(TILE * TILE);
  readonly relief = new Float32Array(TILE * TILE);
  readonly snow = new Float32Array(TILE * TILE);

  constructor(r: number, g: number, b: number) {
    for (let i = 0; i < this.rgb.length; i += 3) {
      this.rgb[i] = r;
      this.rgb[i + 1] = g;
      this.rgb[i + 2] = b;
    }
  }

  /** An antialiased stroke, splatted over the four nearest texels. */
  stroke(x: number, y: number, dx: number, dy: number, r: number, g: number, b: number, height: number, weight = 1.25) {
    const { rgb, alpha, relief } = this;
    const steps = Math.ceil(Math.hypot(dx, dy) * 1.25);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps,
        px = x + dx * t,
        py = y + dy * t;
      const i = Math.floor(px),
        j = Math.floor(py);
      if (i < 2 || j < 2 || i > TILE - 4 || j > TILE - 4) continue;
      const a = px - i,
        c = py - j,
        // Needles taper to a point.
        w = weight * (1.08 - 0.5 * t);
      for (let k = 0; k < 4; k++) {
        const cover = Math.min(1, (k & 1 ? a : 1 - a) * (k & 2 ? c : 1 - c) * w * 1.5);
        const at = i + (k & 1) + (j + (k >> 1)) * TILE;
        if (cover < 0.04) continue;
        if (cover > alpha[at]) alpha[at] = cover;
        const o = at * 3;
        rgb[o] += (r - rgb[o]) * cover;
        rgb[o + 1] += (g - rgb[o + 1]) * cover;
        rgb[o + 2] += (b - rgb[o + 2]) * cover;
        relief[at] += (height - relief[at]) * cover;
      }
    }
  }

  /** Heap a rounded clump of snow onto whatever is already there. */
  heap(x: number, y: number, radius: number, depth: number) {
    const x0 = Math.max(3, Math.floor(x - radius)),
      x1 = Math.min(TILE - 4, Math.ceil(x + radius));
    const y0 = Math.max(3, Math.floor(y - radius)),
      y1 = Math.min(TILE - 4, Math.ceil(y + radius));
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const q = 1 - ((i - x) * (i - x) + (j - y) * (j - y)) / (radius * radius);
        if (q <= 0) continue;
        const at = i + j * TILE;
        this.snow[at] += (1 - this.snow[at]) * q * depth;
      }
    }
  }

  /** A twig with needles on both sides, darker where it is older. */
  twig(rng: RNG, x: number, y: number, angle: number, length: number, shade: number, bend: number, needle = 8.5) {
    const spacing = 1.75;
    const count = Math.max(2, Math.round(length / spacing));
    const points: [number, number][] = [];
    for (let i = 0; i <= count; i++) {
      const u = i / count;
      points.push([x, y]);
      const a = angle + bend * u;
      const dx = Math.cos(a) * spacing,
        dy = Math.sin(a) * spacing;
      if (i % 2 === 0) this.stroke(x, y, dx * 2, dy * 2, 74 * shade, 54 * shade, 41 * shade, 0.35, 1.5);
      for (const side of [-1, 1]) {
        const lean = a + side * (0.55 + rng() * 0.62);
        const reach = needle * (0.72 + 0.5 * rng()) * (1.05 - 0.5 * u * u);
        // Fresh growth at the end of a twig is lighter and yellower.
        const deep = rng();
        const tone = shade * (0.4 + 0.3 * u + 0.72 * deep * deep);
        const warm = rng();
        this.stroke(
          x, y, Math.cos(lean) * reach, Math.sin(lean) * reach,
          (43 + 24 * warm + 10 * u) * tone, (74 + 12 * warm + 9 * u) * tone, (52 - 5 * warm) * tone,
          0.25 + 0.75 * deep
        );
      }
      x += dx;
      y += dy;
    }
    return points;
  }

  write(target: Sheet, column: number, row: number, snowRelief: number, rng: RNG) {
    const { rgb, alpha, relief, snow } = this;
    const grain = noise(rng);
    const height = new Float32Array(TILE * TILE);
    for (let j = 0, at = 0; j < TILE; j++) {
      for (let i = 0; i < TILE; i++, at++) {
        if (!snow[at]) {
          height[at] = relief[at] * 1.6;
          continue;
        }
        // Break up the rims so needles poke through the snow, not a smooth blob.
        const s = Math.max(0, snow[at] - 0.2 * grain(i * 0.31, j * 0.31) - 0.13 * grain(i * 0.09, j * 0.09) - 0.1 * relief[at]);
        snow[at] = s;
        const cover = ramp(0.16, 0.34, s);
        if (cover > alpha[at]) alpha[at] = cover;
        height[at] = mix(relief[at] * 1.6, 2 + snowRelief * Math.sqrt(s), cover);
      }
    }
    for (let j = 0, at = 0; j < TILE; j++) {
      for (let i = 0; i < TILE; i++, at++) {
        const o = (i + column * TILE + (j + row * TILE) * target.width) * 4;
        const left = height[at - (i ? 1 : 0)],
          right = height[at + (i < TILE - 1 ? 1 : 0)];
        const up = height[at - (j ? TILE : 0)],
          down = height[at + (j < TILE - 1 ? TILE : 0)];
        const nx = (left - right) * 0.42,
          ny = (up - down) * 0.42;
        const inverse = 1 / Math.sqrt(1 + nx * nx + ny * ny);
        for (let c = 0; c < 3; c++) target.color[o + c] = rgb[at * 3 + c];
        target.color[o + 3] = Math.min(255, alpha[at] * 255);
        target.detail[o] = 127.5 + 127.5 * nx * inverse;
        target.detail[o + 1] = 127.5 + 127.5 * ny * inverse;
        target.detail[o + 2] = Math.min(255, snow[at] * 255);
        target.detail[o + 3] = 255 * Math.min(1, 0.3 + relief[at] * 0.85);
      }
    }
  }
}

/** A flat spray seen from above. The twig meets the trunk at row zero. */
function bough(rng: RNG, gaps: number) {
  const tile = new Tile(30, 48, 36);
  const stem: [number, number][] = [];
  const wobble = rng() * 6;
  for (let y = 3; y < 246; y += 3) stem.push([128 + 5 * Math.sin(y * 0.021 + wobble) * (y / 246), y]);
  const heaps: [number, number, number][] = [];
  const twigs = 21;
  for (let i = 0; i < twigs; i++) {
    const t = (i + rng() * 0.7) / twigs;
    const root = stem[Math.floor(t * (stem.length - 6))];
    const side = i % 2 ? 1 : -1;
    // Broadest a third of the way out, then narrowing to a pointed tip.
    const profile = Math.pow(Math.sin(Math.PI * Math.min(1, 0.2 + 0.8 * t)), 0.8) * (1.08 - 0.5 * t);
    const length = (15 + 104 * profile) * (rng() < gaps ? 0.35 + 0.3 * rng() : 0.8 + 0.3 * rng());
    const angle = Math.PI / 2 - side * (1.08 - 0.52 * t + 0.2 * rng());
    const bend = side * (0.18 + 0.3 * rng());
    const shade = 0.82 + 0.3 * rng();
    const spine = tile.twig(rng, root[0], root[1], angle, length, shade, bend);
    for (let k = 7; k < spine.length - 4; k += 8) {
      const u = k / spine.length;
      const fork = k % 16 === 7 ? 1 : -1;
      const len = 9 + (1 - u) * length * 0.3;
      tile.twig(rng, spine[k][0], spine[k][1], angle + bend * u + fork * (0.62 + 0.2 * rng()), len, shade * (0.92 + 0.22 * rng()), 0, 7.5);
    }
    const load = rng() < gaps ? 0.3 : 0.55 + rng() * 0.35;
    for (let k = 0; k < spine.length * load; k += 4) {
      const u = k / spine.length;
      heaps.push([spine[k][0] + rng() * 5 - 2.5, spine[k][1] + rng() * 5 - 2.5, 8 + rng() * 11 * (1 - 0.6 * u)]);
    }
  }
  tile.twig(rng, 128, 3, Math.PI / 2, 243, 1.02, 0);
  for (let i = 2; i < stem.length - 5; i += 2)
    heaps.push([stem[i][0] + rng() * 8 - 4, stem[i][1], (11 + rng() * 11) * (1 - 0.5 * (i / stem.length))]);
  for (const [x, y, r] of heaps) tile.heap(x, y, r, 0.62);
  return tile;
}

/** Pendulous twigs seen from the side, hanging from row zero. */
function curtain(rng: RNG) {
  const tile = new Tile(22, 36, 28);
  for (let layer = 0; layer < 2; layer++) {
    for (let x = 4; x < 252; x += 8.5) {
      const length = (75 + rng() * 150) * (layer ? 0.7 : 1);
      const shade = layer ? 1.05 : 0.7;
      const angle = Math.PI / 2 + (rng() - 0.5) * 0.4;
      const spine = tile.twig(rng, x + rng() * 6, 3, angle, length, shade, (rng() - 0.5) * 0.3);
      for (let k = 8; k < spine.length - 6; k += 13)
        tile.twig(rng, spine[k][0], spine[k][1], angle + (k % 2 ? 0.5 : -0.5), 22, shade, 0, 7);
    }
  }
  for (let i = 0; i < 46; i++) tile.heap(rng() * 250, 3 + rng() * rng() * 70, 6 + rng() * 9, 0.5);
  return tile;
}

/** Flaking grey-brown plates with dark fissures and a little wind-blown snow. */
function bark(rng: RNG) {
  const tile = new Tile(0, 0, 0);
  const n = noise(rng);
  for (let j = 0, at = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++, at++) {
      const warp = n(i * 0.05, j * 0.035) * 9;
      const ridge = Math.abs(n((i + warp) * 0.105, j * 0.021) * 2 - 1);
      const flake = n((i + warp) * 0.16, j * 0.085);
      const fissure = ramp(0.02, 0.34, ridge) * (0.55 + 0.45 * ramp(0.2, 0.42, flake));
      const v = (0.42 + 0.58 * fissure) * (0.8 + 0.4 * n(i * 0.53, j * 0.29));
      tile.rgb[at * 3] = 118 * v;
      tile.rgb[at * 3 + 1] = 101 * v;
      tile.rgb[at * 3 + 2] = 88 * v;
      tile.alpha[at] = 1;
      tile.relief[at] = fissure * 1.6;
      tile.snow[at] = 0.56 * ramp(0.62, 0.86, n(i * 0.035 + 20, j * 0.022)) * fissure;
    }
  }
  return tile;
}

export function paintForest(): Sheet {
  const target = sheet(TILE * ATLAS_COLUMNS, TILE * ATLAS_ROWS);
  const rng = randomSource(28347);
  [0.03, 0.12, 0.2, 0.42].forEach((gaps, i) => bough(rng, gaps).write(target, i % ATLAS_COLUMNS, Math.floor(i / ATLAS_COLUMNS), 11, rng));
  curtain(rng).write(target, CURTAIN % ATLAS_COLUMNS, 1, 9, rng);
  bark(rng).write(target, BARK % ATLAS_COLUMNS, 1, 2, rng);
  return target;
}

/** Halve a sheet. Colour is weighted by coverage so cut-outs keep clean
 * edges. Then lift alpha, cell by cell, until as many texels pass the
 * alpha test as in the original. */
function halve(source: Sheet, columns: number, rows: number, wanted: Float32Array): Sheet {
  const next = sheet(source.width >> 1, source.height >> 1);
  const { width, height, color, detail } = next;
  const stride = source.width * 4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = (x * 2 + y * 2 * source.width) * 4,
        b = a + 4,
        c = a + stride,
        d = c + 4;
      const o = (x + y * width) * 4;
      const wa = source.color[a + 3] + 1,
        wb = source.color[b + 3] + 1,
        wc = source.color[c + 3] + 1,
        wd = source.color[d + 3] + 1;
      const total = wa + wb + wc + wd;
      for (let k = 0; k < 3; k++)
        color[o + k] = (source.color[a + k] * wa + source.color[b + k] * wb + source.color[c + k] * wc + source.color[d + k] * wd) / total;
      color[o + 3] = (total - 4) / 4;
      for (let k = 0; k < 4; k++)
        detail[o + k] = (source.detail[a + k] * wa + source.detail[b + k] * wb + source.detail[c + k] * wc + source.detail[d + k] * wd) / total;
    }
  }
  const w = width / columns,
    h = height / rows;
  const counts = new Int32Array(256);
  for (let cell = 0; cell < columns * rows; cell++) {
    const x0 = (cell % columns) * w,
      y0 = Math.floor(cell / columns) * h;
    counts.fill(0);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) counts[color[(x + y * width) * 4 + 3]]++;
    let seen = 0,
      cut = 255;
    while (cut > 1 && seen + counts[cut] < wanted[cell] * w * h) seen += counts[cut--];
    const gain = Math.min(3, (ALPHA_REF * 255) / cut);
    if (gain <= 1) continue;
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        const o = (x + y * width) * 4 + 3;
        color[o] = Math.min(255, color[o] * gain);
      }
  }
  return next;
}

export function mipChain(base: Sheet, columns: number, rows: number, levels: number): Sheet[] {
  const wanted = new Float32Array(columns * rows);
  const w = base.width / columns,
    h = base.height / rows;
  for (let y = 0; y < base.height; y++)
    for (let x = 0; x < base.width; x++)
      if (base.color[(x + y * base.width) * 4 + 3] > ALPHA_REF * 255)
        wanted[Math.floor(x / w) + columns * Math.floor(y / h)] += 1 / (w * h);
  const chain = [base];
  while (chain.length < levels) chain.push(halve(chain[chain.length - 1], columns, rows, wanted));
  return chain;
}

export function sheetTexture(chain: Sheet[], layer: 'color' | 'detail') {
  const { width, height } = chain[0];
  const map = new T.DataTexture(chain[0][layer], width, height);
  map.mipmaps = chain.map((level) => ({ data: level[layer], width: level.width, height: level.height }));
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  if (layer === 'color') map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

/** Tiling granite: normal in red and green, grain in blue, and a slow stain
 * in alpha that carries lichen and iron. */
export function graniteTexture() {
  const size = 256;
  const rng = randomSource(61409);
  const n = noise(rng);
  const relief = new Float32Array(size * size),
    grain = new Float32Array(size * size),
    data = new Uint8Array(size * size * 4);
  for (let j = 0, at = 0; j < size; j++) {
    for (let i = 0; i < size; i++, at++) {
      const wx = i + 11 * n(i / 32, j / 32, 8, 8),
        wy = j + 11 * n(i / 32 + 9, j / 32 + 5, 8, 8);
      // Fissures follow two joint directions, as they do in real granite.
      const joint = Math.abs(n(wx / 64, wy / 8, 4, 32) * 2 - 1);
      const cross = Math.abs(n(wx / 16 + 7, wy / 128 + 3, 16, 2) * 2 - 1);
      const crack = Math.min(0.4 + 0.6 * ramp(0, 0.07, joint), 0.25 + 0.75 * ramp(0, 0.035, cross));
      const lump = n(i / 8, j / 8, 32, 32) * 0.6 + n(i / 4, j / 4, 64, 64) * 0.4;
      // Crystals of quartz, feldspar and black mica.
      const speck = rng();
      const crystal = speck < 0.13 ? -0.34 : speck > 0.86 ? 0.2 : (speck - 0.5) * 0.16;
      relief[at] = crack * 3.4 + lump * 2.6 + crystal * 0.9;
      grain[at] = 0.5 * (0.35 + 0.65 * crack) + 0.24 * lump + crystal * 0.55 + 0.06;
    }
  }
  const wrap = size - 1;
  for (let j = 0, at = 0; j < size; j++) {
    for (let i = 0; i < size; i++, at++) {
      const nx = (relief[((i + wrap) & wrap) + j * size] - relief[((i + 1) & wrap) + j * size]) * 0.42;
      const ny = (relief[i + ((j + wrap) & wrap) * size] - relief[i + ((j + 1) & wrap) * size]) * 0.42;
      const inverse = 1 / Math.sqrt(1 + nx * nx + ny * ny);
      const o = at * 4;
      data[o] = 127.5 + 127.5 * nx * inverse;
      data[o + 1] = 127.5 + 127.5 * ny * inverse;
      data[o + 2] = Math.min(255, Math.max(0, grain[at] * 255));
      data[o + 3] = 255 * ramp(0.44, 0.74, 0.62 * n(i / 32 + 3, j / 32 + 1, 8, 8) + 0.38 * n(i / 8 + 1, j / 8, 32, 32));
    }
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
