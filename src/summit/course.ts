import { mulberry32 } from '../track/prng';

// All three axes use metres. The descent axis d corresponds to negative world Z.
export const LENGTH = 1200;
export const START_ALTITUDE = 3120;
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
export const center = (d: number) => 9 * Math.sin(d / 61) - 3.8 * Math.sin(d / 30);
export const grade = (d: number) => 0.324 - 0.083 * Math.cos(d / 64) + 0.055 * Math.sin(d / 18);
export const elevation = (d: number) => -0.324 * d + 5.312 * Math.sin(d / 64) + 0.99 * (Math.cos(d / 18) - 1);
export const districts = [
  { d: 0, label: 'Summit Ridge' },
  { d: 300, label: 'The Narrows' },
  { d: 605, label: 'Glacier Bowl' },
  { d: 925, label: 'Last Light Pass' }
];
export const section = (d: number) => districts.filter((x) => d >= x.d).pop() ?? districts[0];
export const lips = [122, 264, 478, 648, 822, 1000, 1130].map((d, i) => ({
  d,
  x: center(d) + [0, -4, 3, 0, -4, 4, 0][i],
  height: [1.25, 1.7, 1.4, 2.1, 1.65, 1.5, 2.1][i]
}));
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
export const gates: Gate[] = [38, 84, 200, 331, 388, 432, 548, 592, 723, 766, 900, 951, 1069, 1182].map(
  (d, i) => ({
    d,
    x: center(d) + [0, 4, -5, 4, -4, 3, -5, 1, 5, -3, 4, -3, 5, 0][i],
    half: 3.4
  })
);
export function hazardsFor(seed: number) {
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
