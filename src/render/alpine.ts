import type Phaser from 'phaser';
import { LANES, SEGMENT_LENGTH } from '../config';
import { CUTS } from '../practice/bigAir';
import type { Segment } from '../track/segment';
import type { DrawnSegment } from './RoadRenderer';
import { projectEntity, type Camera } from './projectEntity';

type Ink = Phaser.GameObjects.Graphics;

export function drawStrip(g: Ink, track: Segment[], drawn: Map<number, DrawnSegment>, camera: Camera): void {
  for (const c of CUTS) {
    let near = null;
    for (let i = c.start; i <= c.end; i++) {
      const far = projectEntity(LANES[c.lane], i * SEGMENT_LENGTH, track, drawn, camera);
      if (near && far && far.screenY < 560) {
        const a = near.screenW * 0.17, b = far.screenW * 0.17;
        const x = far.screenX, y = far.screenY;
        g.fillStyle(0x35b5ea, 0.36).beginPath().moveTo(near.screenX - a, near.screenY)
          .lineTo(x - b, y).lineTo(x + b, y).lineTo(near.screenX + a, near.screenY).closePath().fillPath();
        if (i % 3 === 0) {
          for (const dir of [-1, 1]) {
            g.lineStyle(Math.max(1, b * 0.1), 0x026b9b).lineBetween(x, y, x + dir * b * 0.52, y + b * 0.22);
          }
        }
      }
      near = far;
    }
  }
}

// Weather follows position. A retry meets the same squall even at a different pace.
export function drawFlurry(g: Ink, ms: number, z: number, reduced: boolean): number {
  g.clear();
  const band = Math.max(0, Math.sin(z / 9100 - 0.95));
  const strength = band * band;
  if (!strength) return 0;
  // Leave the near field and every HUD element clear.
  for (let i = 0; i < 16; i++) {
    g.fillStyle(0xe8f6ff, strength * (0.34 - 0.021 * i)).fillRect(-40, i * 24 - 18, 1040, 24);
  }
  if (reduced) return strength;
  for (let i = 0; i < 96; i++) {
    const depth = (i % 7 + 1) / 7;
    const y = (i * 143 + ms * (0.065 + depth * 0.17)) % 570 - 15;
    const x = (i * 317 + ms * depth * 0.12 + 30 * Math.sin(ms / 1200 + i)) % 1040 - 40;
    g.lineStyle(1 + depth, 0xffffff, strength * (0.35 + depth * 0.5))
      .lineBetween(x, y, x + depth * 4, y + depth * 8);
  }
  return strength;
}

export function celebrate(scene: Phaser.Scene, reduced: boolean): void {
  if (reduced) return;
  const g = scene.add.graphics().setDepth(100);
  const palette = [0xffb536, 0x68ddff, 0xffffff, 0x51dfa2];
  scene.tweens.addCounter({
    from: 0, to: 1, duration: 1750,
    onUpdate: tween => {
      const t = tween.getValue() ?? 0;
      g.clear();
      for (let i = 0; i < 72; i++) {
        const side = i % 2 ? 1 : -1;
        const x = 480 + side * (480 - (90 + (i * 71) % 320) * t);
        const y = 320 - (850 + (i * 53) % 510) * t + 1150 * t * t;
        const angle = i + 14 * t;
        g.lineStyle(3, palette[i % 4], 1 - t * t)
          .lineBetween(x, y, x + 8 * Math.cos(angle), y + 8 * Math.sin(angle));
      }
    },
    onComplete: () => g.destroy()
  });
}
