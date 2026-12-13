import { activeTrail, center, gates, lips } from '../src/summit/course';
import { rails } from '../src/summit/railsModel';
import { neutral, type Command, type SummitRun } from '../src/summit/run';

// The direct line follows every gate and blue launch. The alternate line
// picks the first rail on Ridge and three rails on Glacier Rush.
const railChoices: Record<typeof activeTrail.id, number[]> = { ridge: [0], timber: [], glacier: [1, 4, 6] };
const targets = (grind: boolean) =>
  [
    ...gates,
    ...lips.map((lip, i) =>
      grind && railChoices[activeTrail.id].includes(i) ? { d: rails[i].start, x: rails[i].x } : lip
    )
  ].sort((a, b) => a.d - b.d);
const direct = targets(false);
const alternate = targets(true);

/** Sample every 100 ms, clearing the hit and jump taps after the first tick. */
export function driveLine(run: SummitRun, stars = true): Command {
  const p = run.player;
  if (p.grind) {
    const { sweet, balance } = p.grind;
    return { ...neutral(), jump: sweet, steer: Math.abs(balance) > 0.3 ? -Math.sign(balance) : 0 };
  }
  const mark = (stars ? alternate : direct).find((m) => m.d > p.d);
  let u = mark ? mark.x - center(mark.d) : 0;
  if (activeTrail.id === 'ridge') {
    // Ridge has isolated obstacles in the middle of the run.
    const h = run.hazards.find(
      (o) => o.d - p.d >= -0.5 && o.d - p.d < 24 && Math.abs(o.x - center(o.d) - u) < o.r + 1.5
    );
    if (h) {
      const x = h.x - center(h.d);
      u = x + Math.sign(u - x || 1) * (h.r + 1.45);
    }
  }
  const delta = u - p.u - 0.15 * p.vx;
  const steer = Math.abs(delta) > 0.44 ? Math.sign(delta) : 0;
  const spin = stars && !!p.air && p.progress > 0.27 && !p.grab;
  return {
    steer: spin ? steer || 1 : steer,
    hit: spin || !!(run.target && !p.cooldown && !p.air),
    jump: stars && p.canBrace && !p.brace,
    brake: false,
    boost: true
  };
}
