// Observe display frames, not the fixed 120 Hz simulation ticks or the
// slow-motion replay clock. A single missed frame shouldn't resize WebGL.
const levels = [1, 0.86, 0.74, 0.64];

export class RenderScale {
  private level = 0;
  private seconds = 0;
  private frames = 0;
  private stable = 0;
  private slow = 0;

  get value() {
    return levels[this.level];
  }

  /** Still too slow with nothing left to lower: drop the costly passes. */
  get exhausted() {
    return this.slow > 1;
  }

  reset() {
    // Keep the device's working resolution across race restarts.
    this.seconds = this.frames = this.stable = this.slow = 0;
  }

  sample(seconds: number): boolean {
    if (seconds <= 0) return false;
    this.seconds += Math.min(seconds, 0.1);
    this.frames++;
    if (this.seconds < 1) return false;
    const fps = this.frames / this.seconds;
    this.seconds = this.frames = 0;
    // Downshift promptly on a heavy stretch. Require sustained headroom
    // before trying a sharper image, so a borderline device won't flicker.
    this.stable = fps >= 55 ? this.stable + 1 : 0;
    this.slow = fps < 42 && this.level === levels.length - 1 ? this.slow + 1 : 0;
    if (fps < 42 && this.level < levels.length - 1) this.level++;
    else if (this.stable >= 6 && this.level > 0) this.level--;
    else return false;
    this.stable = 0;
    return true;
  }
}
