import { mulberry32 } from '../track/prng';
import { activeTrail, courseFor } from './trails';

export { activeTrail, TRAILS, trailFor, courseFor, type TrailId } from './trails';

// All three axes use metres. The descent axis d corresponds to negative world Z.
export const LENGTH = 1200;
export const START_ALTITUDE = activeTrail.altitude;
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
export const { center, elevation, grade, districts, lips, gates } = courseFor(activeTrail.id);
export const section = (d: number) => districts.filter((x) => d >= x.d).pop() ?? districts[0];
export function height(x: number, d: number): number {
  const u = x - center(d),
    a = Math.abs(u);
  const side = Math.max(0, a - 11);
  // The bank is continuous across the groomed edge. Rollers get larger in deep powder.
  let h =
    elevation(d) +
    0.085 * Math.sin(0.23 * x + 0.15 * d) +
    0.13 * Math.sin(0.36 * x - 0.067 * d) +
    smooth(9, 20, a) * (0.46 * Math.sin(x * 0.56 + d * 0.3) + 0.64 * Math.sin(0.8 * x - d * 0.09)) +
    side * (0.18 + 0.1 * Math.sin(x * 0.093 + d * 0.028) + 0.06 * Math.sin(d * 0.08));
  for (const lip of lips) {
    const t = d - lip.d;
    if (t < -10 || t > 6) continue;
    const k = 1 - smooth(2.35, 4.3, Math.abs(x - lip.x));
    h += lip.height * k * (t <= 0 ? (1 + t / 10) ** 2 : 1 - smooth(0, 6, t));
  }
  return h;
}
export interface Hazard {
  x: number;
  d: number;
  r: number;
  kind: 'tree' | 'rock';
}
export interface Gate {
  x: number;
  d: number;
  half: number;
}

// Leave the direct line between gates and launches clear, even when the
// seeded rocks move. Longer glacier flights need extra room to touch down.
function slalom(seed: number): Hazard[] {
  const alpine = activeTrail.id === 'glacier';
  const rand = mulberry32(seed ^ (alpine ? 0x198fe3 : 0x631a4d));
  const hazards: Hazard[] = [];
  const marks = [...gates, ...lips].sort((a, b) => a.d - b.d);
  for (let i = 1; i < marks.length; i++) {
    const a = marks[i - 1],
      b = marks[i];
    const min = a.d + ('half' in a ? 12 : alpine ? 72 : 54);
    const max = b.d - ('half' in b ? 12 : 34);
    if (max < min) continue;
    const d = min + Math.floor(rand() * (max - min + 1));
    const from = a.x - center(a.d),
      to = b.x - center(b.d);
    const line = from + (to - from) * ((d - a.d) / (b.d - a.d));
    // An inside marker encourages an early edge change. The outer one
    // limits the width of the turn without closing off the next gate.
    const side = to > from ? -1 : 1;
    const inner = line + side * (3.15 + rand() * 1.6);
    const outer = -side * (8.3 + rand() * 2);
    for (const u of [inner, outer]) {
      const tree = !alpine && rand() < 0.88;
      const r = tree ? 0.62 + rand() * 0.22 : 1.05 + rand() * 0.6;
      hazards.push({ d, x: center(d) + u, r, kind: tree ? 'tree' : 'rock' });
    }
  }
  return hazards;
}

export function hazardsFor(seed: number) {
  // Preserve the original seeded Summit Ridge obstacle sequence.
  if (activeTrail.id !== 'ridge') return slalom(seed);
  const rand = mulberry32(seed ^ 0x52b347);
  const hazards: Hazard[] = [];
  for (let d = 53; d < LENGTH - 40; d += 19 + Math.floor(13 * rand())) {
    if (lips.some((l) => d > l.d - 34 && d < l.d + 54) || gates.some((g) => Math.abs(g.d - d) < 10)) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const pattern = d > 320 && d < 605 ? [side * 3, -side * 9] : [side * (3 + rand() * 5), -side * 11];
    for (const u of pattern) {
      const tree = d < 600 || d > 920 ? rand() < 0.76 : rand() < 0.14;
      hazards.push({ d, x: center(d) + u, r: tree ? 0.7 : 1.05 + rand() * 0.75, kind: tree ? 'tree' : 'rock' });
    }
  }
  // A few isolated islands break up the straight fall line. The orange flags mark
  // a clear lane around each island, with at least two seconds to change edge.
  for (const [d, sign] of [
    [69, -1],
    [225, 1],
    [359, -1],
    [574, 1],
    [745, -1],
    [925, 1],
    [1092, -1]
  ]) {
    if (hazards.some((h) => Math.abs(h.d - d) < 9)) continue;
    hazards.push({ d, x: center(d) + sign * 0.3, r: 1.23, kind: d < 600 ? 'tree' : 'rock' });
  }
  return hazards.sort((a, b) => a.d - b.d);
}
