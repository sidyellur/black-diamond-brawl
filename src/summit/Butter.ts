import { smooth } from './course';
import type { Command, Racer } from './run';

/** A flatland trick balances on the trailing contact point. Load the tail,
 * pivot on the snow, then roll onto the new front foot. Only a completed
 * pivot changes stance. Braking or jumping takes priority over style. */
export class Butter {
  elapsed = 0;
  direction = 0;
  private pivotAt = 0;
  private lastScored = -100;

  get press() {
    if (!this.elapsed) return 0;
    const end = this.direction ? this.pivotAt + 0.65 : 0.83;
    return smooth(0, 0.22, this.elapsed) * (1 - smooth(end - 0.25, end, this.elapsed));
  }
  get turn() {
    return this.direction * smooth(0, 0.62, this.elapsed - this.pivotAt);
  }
  cancel() {
    this.elapsed = this.direction = this.pivotAt = 0;
  }
  step(p: Racer, input: Command, dt: number) {
    if (p.air || p.grind || p.stun || p.powder || p.popAt || p.speed < 8 ||
        input.hit || input.jump || input.brake || input.boost) {
      this.cancel();
      return;
    }
    if (!this.elapsed && !input.flip) return;
    this.elapsed += dt;
    if (!this.direction && this.elapsed < 0.4 && input.steer) {
      this.direction = Math.sign(input.steer);
      this.pivotAt = Math.max(0.17, this.elapsed);
    }
    // Skidding the deck across the fall line sheds more speed than pressing.
    p.speed -= dt * (0.7 * this.press + 2.35 * Math.sin(Math.PI * Math.abs(this.turn)));
    if (this.elapsed < (this.direction ? this.pivotAt + 0.65 : 0.83)) return;
    const label = this.direction ? 'Butter 180°' : 'Tail press';
    if (this.direction) p.switch = !p.switch;
    p.load = Math.max(p.load, 0.4);
    this.cancel();
    // Let riders pivot back straight away without farming little pivots.
    if (p.d - this.lastScored < 48) return;
    this.lastScored = p.d;
    return label;
  }
}
