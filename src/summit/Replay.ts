import { STEP, SummitRun, type Command } from './run';
import { smooth } from './course';

// The saved ghost still contains just input changes. Keep a few temporary
// checkpoints for Best Moment so starting a clip never has to simulate a
// whole race in the button handler.
interface Change {
  tick: number;
  command: Command;
}
const CLIP = Math.round(4.25 / STEP);
const TAIL = Math.round(2 / STEP);
const INTERVAL = Math.round(0.5 / STEP);
interface Checkpoint {
  tick: number;
  change: number;
  run: SummitRun;
}

// Retain the simulation prototypes, share the immutable course and rails,
// and give every playback its own mutable rider, trick and scoring state.
function copy<T extends object>(source: T, fields?: Partial<T>): T {
  return Object.assign(Object.create(Object.getPrototypeOf(source)), source, fields);
}

function snapshot(run: SummitRun) {
  const racers = run.racers.map((r) => {
    const f = r.freestyle;
    return copy(r, {
      contact: copy(r.contact),
      butter: copy(r.butter),
      grind: r.grind && { ...r.grind },
      freestyle: copy(f, { yaw: copy(f.yaw), pitch: copy(f.pitch), holds: f.holds.slice() })
    });
  });
  return copy(run, {
    racers,
    player: racers[0],
    threat: run.threat && racers[run.threat.id],
    carving: copy(run.carving),
    passed: new Set(run.passed),
    grabTypes: new Set(run.grabTypes),
    splits: run.splits.slice(),
    events: run.events.slice()
  });
}

export class Highlights {
  private changes: Change[] = [];
  private recent: Checkpoint[] = [];
  private bestStart?: Checkpoint;
  private tick = 0;
  private value = 0;
  private peak = 0;
  private title = 'Finish line';
  record(input: Command, run: SummitRun) {
    const prev = this.changes[this.changes.length - 1]?.command;
    if (
      !prev ||
      input.steer !== prev.steer ||
      input.hit !== prev.hit ||
      !!input.flip !== !!prev.flip ||
      input.boost !== prev.boost ||
      input.jump !== prev.jump ||
      input.brake !== prev.brake
    ) {
      this.changes.push({ tick: this.tick, command: { ...input } });
    }
    this.tick++;
    for (const event of run.events) {
      // Prioritize the biggest landed trick. On a ground run, show a
      // counter, pass or near miss, falling back to the finish.
      const weight =
        event.sound === 'railExit'
          ? 3150
          : event.sound === 'trickLand'
            ? 3000
            : event.sound === 'counter'
              ? 2200
              : event.sound === 'shove'
                ? 1400
                : event.sound === 'nearMiss'
                  ? 900
                  : 0;
      const value = (event.knockdown && event.points ? 2960 : weight) + (event.points ?? 0);
      if (!weight || value < this.value) continue;
      this.title = event.text ?? 'Best moment';
      this.value = value;
      this.peak = this.tick - Math.round((event.sound === 'trickLand' ? 0.76 : 0) / STEP);
    }
    if (this.tick % INTERVAL === 0)
      this.recent.push({ tick: this.tick, change: this.changes.length - 1, run: snapshot(run) });
    // Keep the last checkpoint at or before the rolling clip start. Pin it
    // once the winning moment has its full two seconds of follow-through.
    if (this.recent[1]?.tick <= this.tick - CLIP) this.recent.shift();
    if (this.value && this.tick === this.peak + TAIL) this.bestStart = this.recent[0];
  }
  // Digital controls need seven bits. Packing just changes keeps even a long
  // run small enough for Preferences on iOS and browser storage.
  tape(): number[] {
    return this.changes.map(
      ({ tick, command: c }) =>
        tick * 128 +
        64 * Number(!!c.flip) +
        (c.steer + 1) +
        4 * Number(c.jump) +
        8 * Number(c.hit) +
        16 * Number(c.boost) +
        32 * Number(c.brake)
    );
  }
  play(seed: number) {
    const moment = this.value ? this.peak : this.tick;
    const end = Math.min(this.tick, moment + TAIL);
    const start = Math.max(0, end - CLIP);
    const checkpoint = end === this.tick ? this.recent[0] : this.bestStart;
    return new Replay(seed, this.title, this.changes, start, end, moment, checkpoint);
  }
}

export class Replay {
  readonly run: SummitRun;
  private tick = 0;
  private next = 0;
  private clock = 0;
  constructor(
    seed: number,
    readonly title: string,
    private changes: readonly Change[],
    private start: number,
    private end: number,
    private moment: number,
    checkpoint?: Checkpoint
  ) {
    if (checkpoint && checkpoint.run.seed === seed && checkpoint.tick <= start) {
      this.run = snapshot(checkpoint.run);
      this.tick = checkpoint.tick;
      this.next = checkpoint.change;
    } else this.run = new SummitRun(seed);
    while (this.tick < start) this.step();
  }
  private step() {
    while (this.next + 1 < this.changes.length && this.changes[this.next + 1].tick <= this.tick) this.next++;
    this.run.step(this.changes[this.next].command);
    this.tick++;
  }
  get progress() {
    return (this.tick - this.start) / Math.max(1, this.end - this.start);
  }
  advance(dt: number, sound?: (run: SummitRun) => void) {
    const rate = 0.38 + 0.62 * smooth(0.46, 1.46, Math.abs(this.tick - this.moment) * STEP);
    this.clock += dt * rate;
    const before = this.tick;
    while (this.clock >= STEP && this.tick < this.end) {
      this.step();
      sound?.(this.run);
      this.clock -= STEP;
    }
    return (this.tick - before) * STEP;
  }
}
