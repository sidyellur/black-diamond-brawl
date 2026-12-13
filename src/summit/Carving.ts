/** Kinematics sampled at the end of a physics tick. u is measured from the
 * fall line so a passive rider following a bend cannot earn a turn. */
interface Board {
  readonly d: number;
  readonly u: number;
  readonly speed: number;
  readonly edge: number;
  readonly air: number;
  readonly stun: number;
  readonly powder: boolean;
}

/** Each new run or replay owns its own pair of edges. */
export class Carving {
  chain = 0;
  links = 0;
  pulse = 0;
  private side = 0;
  private startU = 0;
  private startD = 0;
  private hold = 0;
  private loaded = false;
  private lastSide = 0;
  private lastD = 0;
  private age = 0;
  private linedUp = false;

  /** Returns boost earned on this tick. Braking or riding a rail breaks the link. */
  step(board: Board, dt: number, blocked = false): number {
    this.pulse = Math.max(0, this.pulse - dt / 0.65);
    if (blocked || board.air || board.stun || board.powder || board.speed < 11) {
      this.side = this.lastSide = this.chain = this.pulse = 0;
      this.linedUp = false;
      return 0;
    }
    this.age += dt;
    const distance = board.d - this.lastD;
    if (this.age > 3.2 || distance > 55) this.chain = 0;
    if (this.age > 1.8 || distance > 36) this.linedUp = false;

    // Require sustained pressure AND real movement across the piste. A tap
    // or a rapid left/right flick never builds enough of an arc.
    const side = Math.abs(board.edge) >= 0.42 ? Math.sign(board.edge) : 0;
    if (side !== this.side) {
      this.side = side;
      this.startD = board.d;
      this.startU = board.u;
      this.hold = 0;
      this.loaded = false;
    }
    if (!side || this.loaded || (this.chain && side === this.lastSide)) return 0;
    this.hold += dt;
    if (this.hold < 0.21 || board.d - this.startD < 5 || (board.u - this.startU) * side < 2.25) return 0;

    this.loaded = true;
    this.lastSide = side;
    this.lastD = board.d;
    this.age = 0;
    this.linedUp = true;
    this.chain++;
    if (this.chain === 1) return 0;
    this.links++;
    this.pulse = 1;
    // Pay per downhill metre, capped per turn. Short repetitive turns
    // cannot build boost any faster than an open series of S turns.
    return Math.min(6, distance * 0.2);
  }

  /** One clean approach can upgrade a single gate in the middle 2.2 m. */
  gate(offset: number): boolean {
    const precise = this.linedUp && Math.abs(offset) <= 1.1;
    this.linedUp = false;
    return precise;
  }
}
