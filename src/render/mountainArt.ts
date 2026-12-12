import { paintValley } from './valleyArt';
import Phaser from 'phaser';
import { SCREEN_H, SCREEN_W } from '../config';
import { mix } from './palette';

export const SKY_DETAILS_KEY = 'sky-details-alpine';

/** Power-of-two, seamless strips remain cheap on WebGL's TileSprite path. */
const RIDGE_WIDTH = 2048;
export const MOUNTAIN_LAYERS = [
  { key: 'mountain-far', top: 92, height: 256, parallax: 0.012 },
  { key: 'mountain-mid', top: 124, height: 256, parallax: 0.026 },
  { key: 'mountain-near', top: 198, height: 256, parallax: 0.045 }
] as const;

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Code-generated alpine artwork, cached once across title/race/restarts.
 * Large irregular facets and directional snow give the peaks a recognisable
 * silhouette; no runtime random calls or per-frame geometry is required. */
export function generateMountainTextures(scene: Phaser.Scene): void {
  generateSkyDetails(scene);
  const bodies = [0x8ab5d2, 0x5084af, 0x225273];
  const caps = [0xf6fcff, 0xfffef3, 0xdaeefa];
  MOUNTAIN_LAYERS.forEach((layer, index) => {
    if (scene.textures.exists(layer.key)) return;
    const texture = scene.textures.createCanvas(layer.key, RIDGE_WIDTH, layer.height);
    if (!texture) return;
    const ctx = texture.getContext();
    const body = bodies[index];
    const cap = caps[index];
    const shadow = mix(body, 0x143f68, 0.42);
    const lit = mix(body, cap, 0.52);
    let seed = 0x91e3 + index * 0x235;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    // Valleys and summits share endpoints; repeating the first valley at the
    // far edge keeps both geometry and height continuous across the seam.
    const count = index === 2 ? 6 : 8;
    // Broad irregular massifs leave quiet sky between memorable summits. Equal
    // 128px triangles read like wallpaper even with otherwise rich shading.
    const widths = Array.from({ length: count }, () => 150 + random() * 230);
    const totalWidth = widths.reduce((sum, width) => sum + width, 0);
    const valleys = Array.from({ length: count }, () => index === 2 ? 60 + random() * 26 : 100 + random() * 42);
    let cursor = 0;
    const polygon = (color: number, points: number[]): void => {
      ctx.fillStyle = css(color);
      ctx.beginPath();
      ctx.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
      ctx.closePath();
      ctx.fill();
    };
    for (let i = 0; i < count; i++) {
      const step = widths[i] / totalWidth * RIDGE_WIDTH;
      const left = cursor;
      const right = left + step;
      cursor = right;
      const peakX = left + step * (0.24 + random() * 0.5);
      const peakY = index === 2 ? 12 + random() * 37 : 3 + random() * 55;
      const leftY = valleys[i];
      const rightY = valleys[(i + 1) % count];
      const foot = peakX + step * (random() - 0.5) * 0.42;
      // Subdivide each skyline, then fan the outcrops down to the valley.
      polygon(body, [left, leftY, peakX, peakY, right, rightY, right, 256, left, 256]);
      for (const side of [-1, 1]) {
        const end = side < 0 ? left : right;
        const bottom = side < 0 ? leftY : rightY;
        const n = Math.ceil(Math.abs(end - peakX) / (index === 2 ? 7 : 17));
        let x = peakX, y = peakY;
        for (let j = 1; j <= n; j++) {
          const t = j === n ? 1 : (j + (random() - 0.5) * 0.78) / n;
          const nx = peakX + (end - peakX) * t;
          const ny = peakY + (bottom - peakY) * t
            - Math.sin(Math.PI * t) * (9 + 7 * Math.sin(t * 12) + 10 * random());
          const depth = bottom + 35 + random() * 42;
          const face = index === 2 || side > 0 ? shadow : lit;
          polygon(face, [x, y, nx, ny, end, 245, foot, 245]);
          if (index < 2) {
            const snow = side < 0 ? cap : mix(body, cap, 0.36);
            const reach = 0.18 + random() * 0.52;
            const toe = x + (end - x) * reach;
            const toeY = y + (depth - y) * reach;
            const ledge = nx + (toe - nx) * 0.46;
            const ledgeY = ny + (toeY - ny) * 0.52;
            polygon(snow, [x, y, nx, ny, ledge, ledgeY, ledge - side * 6, ledgeY - 5,
              toe, toeY, x + (toe - x) * 0.28, y + (toeY - y) * 0.48]);
            if (reach > 0.46) {
              polygon(side < 0 ? body : lit, [x, y, ledge - side * 8, ledgeY + 4, toe, toeY]);
            }
          } else {
            // Distant spruce line, baked into the nearest scrolling layer.
            for (let k = 0; k < 4; k++) {
              const px = x + (nx - x) * k / 4;
              const py = y + (ny - y) * k / 4;
              polygon(shadow, [px - 3, py + 5, px, py - random() * 12, px + 3, py + 5]);
            }
          }
          x = nx;
          y = ny;
        }
      }
    }
    ctx.globalCompositeOperation = 'source-atop';
    const mist = ctx.createLinearGradient(0, 0, 0, [155, 150, 95][index]);
    mist.addColorStop(0, 'rgba(213,239,255,0)');
    mist.addColorStop(1, index === 2 ? '#bbd7e7' : '#d0ebf9');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, RIDGE_WIDTH, layer.height);
    if (index === 2) paintValley(ctx, RIDGE_WIDTH, random);
    texture.refresh();
  });
}

function generateSkyDetails(scene: Phaser.Scene): void {
  if (scene.textures.exists(SKY_DETAILS_KEY)) return;
  const texture = scene.textures.createCanvas(SKY_DETAILS_KEY, SCREEN_W, SCREEN_H);
  if (!texture) return;
  const ctx = texture.getContext();
  const x = 310, y = 119;
  const glow = ctx.createRadialGradient(x, y, 14, x, y, 165);
  glow.addColorStop(0, '#fffef1');
  glow.addColorStop(0.28, 'rgba(255,252,224,0.53)');
  glow.addColorStop(1, 'rgba(223,248,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  ctx.fillStyle = '#fffff6';
  ctx.beginPath();
  ctx.arc(x, y, 19, 0, Math.PI * 2);
  ctx.fill();
  // Windswept ribbons of cirrus catch the first light.
  for (const [cx, cy, width] of [[40, 89, 190], [170, 143, 174], [383, 99, 160],
    [605, 122, 201], [761, 84, 198], [844, 153, 131]]) {
    for (let i = 0; i < 4; i++) {
      const u = cx + 27 * Math.sin(i * 7), v = cy + i * 4;
      ctx.fillStyle = i === 3 ? '#f6fcff' : 'rgba(246,253,255,0.42)';
      ctx.beginPath();
      ctx.moveTo(u, v);
      ctx.lineTo(u + width * 0.55, v - 5);
      ctx.lineTo(u + width, v - 7);
      ctx.lineTo(u + width * 0.44, v - (i === 3 ? 2 : -1));
      ctx.fill();
    }
  }
  texture.refresh();
}
