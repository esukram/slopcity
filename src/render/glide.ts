/** How briskly a value follows. It has come 90 percent of the way after a quarter of a second. */
const PACE = 16;

/** Follows a target with a soft start and end, turns around on the way without a jump, and really arrives. */
export class Glide {
  private speed = 0;

  constructor(public value = 0) {}

  /** Moves on by `dt` seconds, the same way at every frame rate. */
  towards(target: number, dt: number): number {
    const left = this.value - target;
    const push = (this.speed + PACE * left) * dt;
    const fade = Math.exp(-PACE * dt);
    this.speed = (this.speed - PACE * push) * fade;
    this.value = target + (left + push) * fade;
    // The rest of the way is less than anybody can see.
    if (Math.abs(this.value - target) < 1e-3 && Math.abs(this.speed) < 0.02) this.jump(target);
    return this.value;
  }

  jump(value: number): void {
    [this.value, this.speed] = [value, 0];
  }
}
