import type Phaser from 'phaser';
import type { ProjectedPoint } from './project';
import { UI } from './palette';

/** Draw in the world camera under the boards, using their projected contacts. */
export function drawWake(g: Phaser.GameObjects.Graphics, front: ProjectedPoint,
  rider: Phaser.GameObjects.Sprite, active: boolean, phase: number): void {
  const color = active ? 0x00dceb : 0xa8cbde;
  for (const side of [-1, 1]) {
    const start = front.screenX + side * 12;
    const end = rider.x + side * 55;
    const top = front.screenY;
    const bottom = rider.y - 9;
    g.fillStyle(0x165c85, active ? 0.34 : 0.14);
    g.fillTriangle(start, top, end, bottom, end + side * 16, bottom);
    for (let i = 0; i < 4; i++) {
      const t = (i + phase) / 4;
      const x = start + (end - start) * t;
      const y = top + (bottom - top) * t;
      g.lineStyle(3, color, 0.9).lineBetween(x, y, x + side * 7, y + 5);
      g.lineStyle(2, 0xffffff, 0.95).lineBetween(x, y - 1, x + side * 7, y + 4);
    }
  }
}

export function drawGrab(g: Phaser.GameObjects.Graphics, rider: Phaser.GameObjects.Sprite,
  perfect: boolean, progress: number): void {
  const color = perfect ? UI.accentWarn : UI.accentInfo;
  const y = rider.y - rider.displayHeight * 0.42;
  for (let i = 0; i < 10; i++) {
    const angle = (i + progress) * Math.PI / 5;
    const x = rider.x + 54 * Math.cos(angle);
    const cy = y + 41 * Math.sin(angle);
    const r = i % 2 ? 4 : 7;
    g.fillStyle(color, 0.95).fillTriangle(x - r, cy, x, cy - r, x + r, cy);
    g.fillStyle(0xffffff, 0.95).fillTriangle(x - r, cy, x, cy + r, x + r, cy);
  }
}

/** Paired pennants point inwards at a park takeoff. */
export function drawGate(g: Phaser.GameObjects.Graphics, point: ProjectedPoint, ready: boolean): void {
  const h = Math.min(115, point.screenW * 0.32);
  if (h < 10) return;
  const y = point.screenY;
  for (const side of [-1, 1]) {
    const x = point.screenX + side * h * 0.66;
    const tip = x - side * h * 0.4;
    g.lineStyle(Math.max(2, h * 0.045), UI.panel).lineBetween(x, y, x, y - h);
    g.fillStyle(UI.panel).fillTriangle(x, y - h, tip, y - h * 0.8, x, y - h * 0.6);
    g.fillStyle(ready ? UI.accentGood : UI.accentWarn).fillTriangle(x, y - h * 0.95,
      tip + side * h * 0.08, y - h * 0.8, x, y - h * 0.65);
    g.fillStyle(0xffffff).fillRect(x - 2, y - h * 0.48, 4, h * 0.16);
  }
}

/** Faceted enamel badge, with one cut diamond per perfect landing. */
export function drawParkBadge(g: Phaser.GameObjects.Graphics, perfect: number): void {
  const metal = perfect === 6 ? 0x67e9ff : perfect >= 5 ? 0xffb82c :
    perfect >= 3 ? 0xc0d8ed : perfect ? 0xe88a58 : 0x596f84;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      g.fillStyle(metal, 0.9 - i * 0.23);
      g.fillTriangle(480 + side * 39, 72 + i * 9, 480 + side * (124 - i * 19), 65 + i * 11,
        480 + side * 42, 80 + i * 9);
    }
  }
  g.fillStyle(metal).fillCircle(480, 76, 38);
  g.fillStyle(0x112239).fillCircle(480, 76, 34);
  g.lineStyle(1, metal).strokeCircle(480, 76, 30);
  g.fillStyle(metal).fillTriangle(480, 50, 500, 75, 480, 102);
  g.fillStyle(metal, 0.6).fillTriangle(480, 50, 460, 75, 480, 102);
  g.fillStyle(0xffffff, 0.9).fillTriangle(480, 50, 460, 75, 480, 73);
  g.fillStyle(0xffffff, 0.4).fillTriangle(480, 50, 500, 75, 480, 73);
  for (let i = 0; i < 6; i++) {
    const x = 405 + 30 * i;
    g.fillStyle(i < perfect ? metal : UI.panelEdge);
    g.fillTriangle(x - 8, 285, x, 275, x + 8, 285);
    g.fillTriangle(x - 8, 285, x, 295, x + 8, 285);
  }
}
