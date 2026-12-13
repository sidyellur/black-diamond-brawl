import { STEP, SummitRun, type Command } from './run';
import { smooth } from './course';

// Store only input changes. A replay drives a separate simulation from the
// same seed, so it cannot advance a race, play rewards or modify its score.
interface Change {
  tick: number;
  command: Command;
}
export class Highlights {
  private changes: Change[] = [];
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
    const end = Math.min(this.tick, moment + Math.round(2 / STEP));
    const start = Math.max(0, end - Math.round(4.25 / STEP));
    return new Replay(new SummitRun(seed), this.title, this.changes, start, end, moment);
  }
}

export class Replay {
  private tick = 0;
  private next = 0;
  private clock = 0;
  constructor(
    readonly run: SummitRun,
    readonly title: string,
    private changes: readonly Change[],
    private start: number,
    private end: number,
    private moment: number
  ) {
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
