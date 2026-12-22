// Poses the real View in repeatable moments. Development only: Vite's
// production build never includes this page. Driven by scripts/shots.mjs.
import { View } from '../../src/summit/View';
import { SummitRun, STEP, neutral, type Command } from '../../src/summit/run';
import { center, clamp, gates, lips } from '../../src/summit/course';

type Scene = { until: (r: SummitRun) => boolean; hit?: boolean; boost?: boolean; tricks?: boolean; intro?: number; replay?: number; finish?: number };
const at = (d: number) => (r: SummitRun) => r.player.d >= d && !r.player.air && !r.player.stun;
const scenes: Record<string, Scene> = {
  start: { until: (r) => r.time > 0.05, intro: 1 },
  carve: { until: (r) => r.player.d > 130 && Math.abs(r.player.edge) > 0.85 && !r.player.air },
  ride: { until: at(430) },
  deep: { until: at(2250) },
  boost: { until: (r) => r.player.d > 240 && r.boosting && r.player.speed > 19, boost: true },
  air: { until: (r) => r.player.d > 200 && r.player.flight > 1 && r.player.progress > 0.45, tricks: true },
  land: { until: (() => { let up = false; return (r: SummitRun) => { if (r.player.flight > 1 && r.player.air) up = true; return up && !r.player.air; }; })() },
  hit: { until: (r) => r.player.d > 150 && r.lastCheck > 6 && r.time - r.lastCheck > 0.16 && r.time - r.lastCheck < 0.2, hit: true },
  closeup: { until: (r) => r.player.d > 130 && Math.abs(r.player.edge) > 0.85 && !r.player.air, replay: 0.12 },
  portrait: { until: at(300) }
};
const query = new URLSearchParams(location.search);
const scene = scenes[query.get('scene') ?? 'ride'];
const run = new SummitRun(Number(query.get('seed') ?? 202));
const input = neutral();

/** A plain gate-to-gate rider, so shots show believable lines. */
function drive(c: Command) {
  const p = run.player;
  c.jump = c.hit = c.flip = c.boost = false;
  const mark = [...gates, ...(scene.until === scenes.air.until || scene.until === scenes.land.until ? lips : [])]
    .filter((g) => g.d > p.d + 1)
    .sort((a, b) => a.d - b.d)[0];
  let u = mark ? mark.x - center(mark.d) : 0;
  for (const h of run.hazards) {
    if (h.d <= p.d || h.d > p.d + 24) continue;
    const hu = h.x - center(h.d);
    if (Math.abs(u - hu) < h.r + 1.5) { u = hu + Math.sign(p.u - hu || 1) * (h.r + 1.7); break; }
  }
  const cross = (center(p.d + 1) - center(p.d - 1)) * 0.5 * p.speed;
  const v = clamp((u - p.u) * 0.42 - (p.vx - cross) * 0.08, -1, 1);
  c.steer = Math.abs(v) < 0.18 ? 0 : Math.sign(v);
  c.boost = !!scene.boost && !p.air && run.meter > 15;
  c.hit = (!!scene.hit && !!run.target && !p.cooldown) || (!!scene.tricks && !!p.air && p.air < STEP * 3);
}

const history: Command[] = [];
let ticks = 0;
while (ticks < 40000 && !scene.until(run) && !run.player.finish) {
  drive(input);
  history.push({ ...input });
  run.step(input);
  ticks++;
}
// Replay the same inputs, drawing only the last second. Tracks and spray
// then hold what a player would really see.
const shown = new SummitRun(run.seed);
const view = new View(document.querySelector('canvas')!, shown);
const frame = 6,
  lead = Number(query.get('lead') ?? 0.7);
const from = Math.max(0, history.length - Math.round(lead / STEP));
for (let i = 0; i < from; i++) shown.step(history[i]);
async function show() {
  await new Promise((r) => setTimeout(r, 600));
  for (let i = from; i < history.length; i += frame) {
    let n = 0;
    for (; n < frame && i + n < history.length; n++) shown.step(history[i + n]);
    view.draw(shown, n * STEP, shown.time, scene.intro ?? 0, scene.finish ?? 0, scene.replay);
  }
  // Draw and copy in one task: the drawing buffer isn't preserved.
  const draw = () => view.draw(shown, 0, shown.time, scene.intro ?? 0, scene.finish ?? 0, scene.replay);
  draw();
  view.renderer.info.autoReset = true;
  (window as unknown as Record<string, unknown>).capture = () => {
    draw();
    return view.renderer.domElement.toDataURL('image/png');
  };
  (window as unknown as Record<string, unknown>).stats = { ...view.renderer.info.render, textures: view.renderer.info.memory.textures, time: shown.time, d: shown.player.d, speed: shown.player.speed };
}
void show();
