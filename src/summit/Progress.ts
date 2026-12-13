import { activeTrail, TRAILS, sprint, type TrailId } from './course';
import { STEP, SummitRun, neutral } from './run';
import type { Highlights } from './Replay';

// Input tapes simulate the entire pack. Contact and stance must use the
// same model that recorded the line or the ghost can miss whole features.
const MODEL = 3;

export interface TrailRecord {
  model: number;
  priorTime: number;
  score: number;
  stars: number;
  seed: number;
  time: number;
  tape: number[];
}
export type Logbook = Record<TrailId, TrailRecord>;

interface Goal {
  label: string;
  achieved: (r: SummitRun) => boolean;
  progress: (r: SummitRun) => string;
}
function count(label: string, unit: string, target: number, value: (r: SummitRun) => number): Goal {
  return {
    label,
    achieved: (r) => value(r) >= target,
    progress: (r) => Math.min(target, value(r)) + '/' + target + ' ' + unit
  };
}
export const goals: Record<TrailId, Goal[]> = {
  ridge: [
    { label: 'Finish in the top three', achieved: (r) => r.rank <= 3, progress: () => 'Top 3 finish' },
    sprint
      ? count('Pass 10 gates', 'gates', 10, (r) => r.gateCount)
      : count('Pass 30 gates', 'gates', 30, (r) => r.gateCount),
    sprint
      ? count('Complete a rail', 'rail', 1, (r) => r.grinds)
      : count('Land 3 different grabs', 'grabs', 3, (r) => r.grabTypes.size)
  ],
  timber: [
    sprint
      ? count('Link turns 3 times', 'links', 3, (r) => r.carving.links)
      : count('Link turns 12 times', 'links', 12, (r) => r.carving.links),
    sprint
      ? count('Carve through 3 gates', 'carved gates', 3, (r) => r.carvedGates)
      : count('Carve through 8 gates', 'carved gates', 8, (r) => r.carvedGates),
    { label: 'Win the race', achieved: (r) => r.rank === 1, progress: () => 'Win the race' }
  ],
  glacier: [
    sprint ? count('Land 3 spins', 'spins', 3, (r) => r.spins) : count('Land 2 flips', 'flips', 2, (r) => r.flips),
    sprint
      ? count('Pop off 2 rails', 'rail pops', 2, (r) => r.railPops)
      : count('Stick 4 perfect landings', 'perfect', 4, (r) => r.perfects),
    {
      label: sprint ? 'Finish under 1 minute' : 'Finish under 3 minutes',
      achieved: (r) => r.time < (sprint ? 60 : 180),
      progress: () => (sprint ? 'Under 1 min' : 'Under 3 min')
    }
  ]
};
export const starCount = (book: Logbook) =>
  TRAILS.reduce((sum, t) => sum + goals[t.id].filter((_, i) => book[t.id].stars & (1 << i)).length, 0);

function validTape(data: unknown, time: number): data is number[] {
  if (!Array.isArray(data) || !data.length || data.length > time / STEP + 1) return false;
  let last = -1;
  for (const code of data) {
    const tick = Math.floor(code / 128);
    if (!Number.isSafeInteger(code) || tick <= last || tick >= Math.round(time / STEP) || (code & 3) === 3)
      return false;
    if (last === -1 && tick !== 0) return false;
    // A flip/press is an edge. It cannot stay high for the entire race.
    if (code & 64 && last === -1 && data.length === 1) return false;
    last = tick;
  }
  return true;
}

function readTrail(entry?: Partial<TrailRecord>): TrailRecord {
  const { score = 0, stars = 0, time = 0, seed = -1, tape = [] } = entry ?? {};
  const recorded =
    typeof time === 'number' &&
    time >= 30 &&
    time < 1200 &&
    Number.isInteger(seed) &&
    seed >= 0 &&
    seed <= 0xffffffff &&
    validTape(tape, time);
  const validTime = recorded && entry?.model === MODEL;
  const prior = recorded && !validTime ? time : entry?.priorTime;
  return {
    model: MODEL,
    priorTime: typeof prior === 'number' && prior >= 30 && prior < 1200 ? prior : 0,
    score: Number.isSafeInteger(score) && score > 0 ? score : 0,
    stars: Number.isInteger(stars) && stars >= 0 && stars <= 7 ? stars : 0,
    time: validTime ? time : 0,
    seed: validTime ? seed : 0,
    tape: validTime ? tape : []
  };
}
export function readBook(data: string | null, previousScore: string | null): Logbook {
  let stored: Partial<Logbook> | null = null;
  try {
    stored = JSON.parse(data ?? 'null');
  } catch {
    /* Recover each local record independently. */
  }
  const ridge = readTrail(stored?.ridge);
  const old = Number(previousScore);
  if (Number.isSafeInteger(old)) ridge.score = Math.max(ridge.score, old);
  return { ridge, timber: readTrail(stored?.timber), glacier: readTrail(stored?.glacier) };
}

// Previous runs used a different flight model and input encoding. Keep
// the earned sprint stars and scores without simulating a misleading ghost.
export function sprintBook(current: string | null, legacy: string | null, score: string | null) {
  const book = readBook(current, score);
  if (legacy) {
    const old = readBook(legacy, score);
    for (const { id } of TRAILS) {
      book[id].score = Math.max(book[id].score, old[id].score);
      book[id].stars |= old[id].stars;
    }
  }
  return book;
}

export function recordFinish(book: Logbook, r: SummitRun, highlight: Highlights) {
  const id = activeTrail.id,
    previous = book[id];
  if (!r.player.finish) return { earned: 0, faster: false };
  const earned = goals[id].reduce((mask, g, i) => (g.achieved(r) ? mask | (1 << i) : mask), 0) & ~previous.stars;
  const faster = !previous.time || previous.time > r.time;
  book[id] = { ...previous, score: Math.max(previous.score, r.score), stars: previous.stars | earned };
  if (faster) {
    const tape = highlight.tape();
    if (validTape(tape, r.time)) Object.assign(book[id], { time: r.time, seed: r.seed, tape });
  }
  return { earned, faster };
}

// A ghost is a separate fixed-step simulation. It takes the same line with
// its own original pack. It cannot block a check, give a draft or score twice.
export class PaceGhost {
  readonly run: SummitRun;
  private input = neutral();
  private index = 0;
  private tick = 0;
  constructor(private record: TrailRecord) {
    this.run = new SummitRun(record.seed);
  }
  step() {
    if (this.run.player.finish) return;
    const code = this.record.tape[this.index];
    if (Math.floor(code / 128) === this.tick) {
      this.input.steer = (code & 3) - 1;
      this.input.jump = !!(code & 4);
      this.input.hit = !!(code & 8);
      this.input.flip = !!(code & 64);
      this.input.boost = !!(code & 16);
      this.input.brake = !!(code & 32);
      this.index++;
    }
    this.run.step(this.input);
    this.tick++;
  }
}
