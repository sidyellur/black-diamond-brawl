import type Phaser from 'phaser';
import { PixelCanvas } from './pixel';
import { DEPTH } from './depth';

const anchorX = 62, anchorY = 15;

/** Project each silhouette onto the snow once at boot. Rays come from
 * upper left. Spaced samples soften the shadow farther from the trunk. */
export function castMask(source: PixelCanvas): PixelCanvas {
  const mask = new PixelCanvas(source.w, source.h);
  const det = 0.68 * 0.36 + 0.12 * 0.68;
  for (let y = 0; y < 96; y++) for (let x = 0; x < mask.w; x++) {
    const u = x - anchorX, v = y - anchorY;
    const side = (0.36 * u - 0.68 * v) / det;
    const up = (0.12 * u + 0.68 * v) / det;
    const px = Math.round(96 + side), py = Math.round(186 - up);
    if (py < -5 || py > 196 || px < -5 || px > 196) continue;
    const step = 1 + Math.max(0, Math.round(up / 65));
    let sum = 0;
    for (let j = -step; j <= step; j += step) {
      for (let i = -step; i <= step; i += step) sum += source.alphaAt(px + i, py + j);
    }
    if (sum) mask.set(x, y, 0x315788, sum / 9 * (0.48 - Math.max(0, up) / 1000));
  }
  return mask;
}

export function placeShadow(sprite: Phaser.GameObjects.Sprite, frame: string, x: number, y: number,
  w: number, alpha: number): void {
  sprite.setFrame(frame + '-cast').setOrigin(anchorX / 192, anchorY / 192);
  sprite.setDisplaySize(w * 1.97, w * Math.min(1.48, 0.42 + w * 0.004));
  sprite.setDepth(DEPTH.SHADOW - 2);
  sprite.setPosition(x, y).setVisible(true).setAlpha(alpha);
}
