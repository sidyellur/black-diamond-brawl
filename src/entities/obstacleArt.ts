import { MOGUL, SNOW, TREE, rim } from '../render/palette';
import { PixelCanvas } from '../render/pixel';
import { Point, VectorPainter, preserveAlphaRim, linearGradient } from '../render/vectorArt';

export const OBSTACLE_ART_SIZE = 192;
export type ObstacleArtKind = 'tree' | 'rock' | 'mogul';

// Each plant gets its own local sequence, independent of race RNG.
function noise(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function drawObstacle(kind: ObstacleArtKind, variant = 0): PixelCanvas {
  const canvas = new PixelCanvas(OBSTACLE_ART_SIZE, OBSTACLE_ART_SIZE);
  const p = new VectorPainter(canvas);
  if (kind === 'tree') drawTree(p, ((variant % 3) + 3) % 3);
  else if (kind === 'rock') drawRock(p);
  else drawMogul(p);
  // The solid edge just inside antialiased sprigs and snow caps needs the
  // same protection against bright snow as the outermost fractional pixel.
  const { data, w } = canvas;
  for (let i = 4 * w; i < data.length - 4 * w; i += 4) {
    if (data[i + 3] === 255 && data[i + 1] > 144 &&
      (data[i - 1] < 255 || data[i + 7] < 255 || data[i - 4 * w + 3] < 255 || data[i + 4 * w + 3] < 255)) {
      data[i] = 91; data[i + 1] = 122; data[i + 2] = 148;
    }
  }
  preserveAlphaRim(canvas, SNOW.packed);
  return canvas;
}

function drawTree(p: VectorPainter, variant: number): void {
  const random = noise(20952 + variant * 39);
  const radius = [56, 43, 64][variant];
  const drift = [3, -4, 7][variant];
  const bark = linearGradient(89, 150, 103, 150, [0xffe2b3, 0x7d6658, TREE.trunk, 0x28313b]);
  p.polygon([[89, 187], [95 + drift, 8], [98 + drift, 8], [103, 187]], bark);
  p.stroke([[93, 179], [95, 163], [94, 155]], 1.3, 0x352b30);
  p.stroke([[99, 179], [98, 162], [99, 149]], 1.7, 0x241f28);
  p.ellipse(96, 185, 17, 3, 0x334d6a, 0, 0.5);

  // Build each whorl back-to-front. Sky-facing needles carry clumps of
  // snow, while the spurs below the limb stay in the deep blue-green shade.
  p.line([96 + drift, 13], [96 + drift, 5], 2.4, 0x133831);
  for (let n = 15; n >= 0; n--) {
    const depth = n / 15;
    const x = 96 + drift * (1 - depth) + Math.sin(n * 0.9);
    const y = 9 + 129 * depth + 3 * random();
    const extent = 4 + radius * Math.pow(depth, 0.86);
    const limbCount = n < 3 ? 4 : 8;
    const phase = random() * Math.PI * 2;
    const whorl = Array.from({ length: limbCount }, (_, j) => {
      const angle = phase + (j + random() * 0.55) * Math.PI * 2 / limbCount;
      return { horizontal: Math.cos(angle), facing: Math.sin(angle) };
    }).sort((a, b) => a.facing - b.facing);
    for (const { horizontal, facing } of whorl) {
      const j = 0.68 + random() * 0.44;
      const dx = horizontal * extent * j;
      const dy = (6 + 19 * depth) * (0.71 + 0.48 * random()) + facing * 7 * depth;
      const size = 0.38 + 0.62 * Math.sqrt(depth);
      const sun = -0.56 * horizontal - 0.41 * facing + random() * 0.23;
      const needles = sun > 0.29 ? 0x3d6658 : sun < -0.34 ? 0x102c36 : 0x1d4547;
      const underside = sun < -0.1 ? 0x102738 : 0x163635;
      const cap = sun > 0.4 ? 0xfffdf2 : sun > -0.1 ? TREE.snowLoad : sun > -0.46 ? 0xb2c8e3 : 0x8ba9ca;
      const shouldSnow = random() < [0.76, 0.52, 0.94][variant];
      const count = Math.max(3, Math.floor(Math.hypot(dx, dy) / 3));
      // Drooping branches cup slightly upward at the tips.
      const path = (t: number): Point => [x + dx * t, y + dy * (1.85 * t - 0.93 * t * t)];
      p.stroke([path(0), path(0.35), path(0.75), path(1)], 5 * size, underside);
      for (let i = count; i >= 0; i--) {
        const t = i / count;
        const [a, b] = path(t);
        const length = (1.35 - t * 0.75) * size;
        for (let k = 0; k < 3; k++) {
          const endX = a + length * (horizontal * 4 + 11 * (random() - 0.5));
          const endY = b + length * (4 + random() * 9);
          p.line([a, b - 1], [endX, endY], size * 2.9, k === 0 ? underside : needles);
          p.line([endX, endY - 2], [endX + horizontal * 1.7, endY + 1.6], 1.25, underside);
        }
      }
      if (shouldSnow) {
        const load = (0.6 + random() * 0.5) * size;
        const angle = horizontal * 0.53;
        for (let i = count; i >= 0; i--) {
          const [a, b] = path(i / count);
          const r = (4.7 - i / count * 1.6 + random() * 2) * load;
          p.ellipse(a, b + 0.8, r * 1.32, r, sun < 0 ? 0x456584 : 0x6587a2, angle);
          p.ellipse(a - 0.95, b - 0.75, r * 1.24, r * 0.85, cap, angle);
          if (random() > 0.58) p.ellipse(a - 1, b - r * 0.63, r * 0.8, r * 0.5,
            sun < 0 ? SNOW.offPiste : 0xffffff, angle);
        }
      }
    }
  }
}

// Cracked granite, a sunlit west face and a few ledges holding fresh snow.
function drawRock(p: VectorPainter): void {
  const rng = noise(177);
  const edge = 0x203041;
  const face: Point[] = [[9, 168], [22, 138], [32, 132], [51, 106], [80, 95], [98, 100],
    [112, 94], [143, 108], [159, 134], [166, 139], [183, 175], [172, 182], [143, 182],
    [113, 187], [85, 181], [50, 185], [28, 180], [14, 182]];
  p.polygon(face, linearGradient(41, 115, 130, 172, [0x9f9792, 0x605e62, 0x374258, 0x23334a]));
  p.polygon([[14, 169], [33, 133], [54, 107], [80, 99], [66, 135], [41, 151], [29, 177]], 0xb6b0a7);
  p.polygon([[24, 169], [55, 134], [76, 121], [67, 141], [45, 163], [38, 167]], 0x756f68);
  p.polygon([[42, 174], [79, 107], [111, 119], [113, 133], [106, 143], [105, 159], [92, 171], [63, 181]],
    linearGradient(77, 112, 100, 167, [0x9a8b7e, 0x605b5b, 0x42475a, 0x343a48]));
  p.polygon([[111, 99], [143, 109], [156, 134], [144, 152], [126, 169], [135, 133]], 0x506072);
  p.polygon([[157, 134], [175, 168], [146, 176]], 0x3d4d63);
  p.polygon([[121, 156], [141, 152], [119, 179], [96, 180]], 0x172636);
  p.stroke(face, 2.9, edge, true);
  p.stroke([[101, 107], [91, 132], [74, 139], [55, 166], [48, 177]], 3, edge);
  p.stroke([[87, 133], [85, 147], [80, 160]], 1.8, edge);
  p.stroke([[72, 112], [63, 132], [58, 135], [50, 150]], 1.8, 0x514942);
  p.stroke([[141, 110], [133, 129], [136, 143], [122, 160]], 2, edge);
  // Grain belongs to rock only, painted before adding the snow.
  const d = p.canvas.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const noise = (rng() - 0.5) * 36;
    d[i] += noise; d[i + 1] += noise; d[i + 2] += noise;
  }
  const snow = linearGradient(51, 103, 134, 125, [0xfffdf3, SNOW.powder, SNOW.offPiste, SNOW.shadow]);
  p.shape([[32, 134], [52, 105], [77, 94], [99, 97], [116, 92], [145, 107], [148, 117],
    [132, 112], [128, 119], [111, 113], [85, 122], [81, 114], [64, 120], [53, 119]], snow, 0x54667d, 2.1);
  p.polygon([[24, 160], [39, 147], [48, 145], [45, 151]], SNOW.packed);
  p.polygon([[121, 155], [131, 149], [149, 148], [143, 153]], SNOW.offPiste);
  p.polygon([[64, 162], [75, 151], [94, 148], [87, 153]], SNOW.offPiste);
  p.polygon([[147, 177], [159, 171], [171, 174], [171, 176]], SNOW.shadow);
}

function drawMogul(p: VectorPainter): void {
  const ramp = linearGradient(44, 132, 106, 194, [0xfffefe, MOGUL.crest, MOGUL.lee, 0x6685b2, 0x8eb1d6]);
  p.shape([[7, 179], [28, 170], [76, 120], [99, 115], [123, 134], [148, 168],
    [183, 180], [174, 187], [97, 189], [33, 187]], ramp, rim(MOGUL.lee), 2);
  p.shape([[78, 123], [99, 120], [121, 143], [153, 175], [176, 180],
    [144, 183], [120, 172], [110, 149]], linearGradient(96, 125, 149, 182, [0x7f9cc3, 0x436392, 0x7e9cc7]), 0, 0);
  p.stroke([[43, 163], [68, 139], [88, 128]], 3.5, 0xffffff);
  p.stroke([[36, 176], [54, 166], [74, 150]], 1.5, SNOW.packed);
  p.stroke([[65, 175], [77, 158], [88, 149]], 1.4, SNOW.offPiste);
  p.stroke([[114, 151], [125, 169], [143, 177]], 1.2, 0x45628d);
}
