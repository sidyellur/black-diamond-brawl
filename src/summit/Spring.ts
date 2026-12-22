/** A damped spring with a closed-form step. The result does not depend on how
 * a second is divided into frames, and any dt is stable. The target is taken
 * to move in a straight line from its last value over the step, so a low frame
 * rate doesn't add a stair-step to a smooth input. */
export class Spring {
  value = 0;
  velocity = 0;
  private target = 0;
  private readonly damped: number;

  /** `rate` is in radians per second. `damping` below 1 overshoots. */
  constructor(
    private readonly rate: number,
    private readonly damping: number
  ) {
    this.damped = rate * Math.sqrt(Math.max(1e-6, 1 - damping * damping));
  }

  snap(value: number) {
    this.value = this.target = value;
    this.velocity = 0;
  }

  kick(velocity: number) {
    this.velocity += velocity;
  }

  step(target: number, dt: number): number {
    if (dt <= 0) return this.value;
    const slope = (target - this.target) / dt,
      lag = (2 * this.damping * slope) / this.rate,
      decay = this.damping * this.rate;
    const e = this.value - this.target + lag,
      v = (this.velocity - slope + decay * e) / this.damped;
    const fade = Math.exp(-decay * dt),
      c = Math.cos(this.damped * dt),
      s = Math.sin(this.damped * dt);
    const offset = fade * (e * c + v * s);
    this.value = target - lag + offset;
    this.velocity = slope - decay * offset + fade * this.damped * (v * c - e * s);
    this.target = target;
    return this.value;
  }
}
