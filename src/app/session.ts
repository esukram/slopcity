import type { City } from "../sim/city.ts";
import { apply, type Command, type Plan, plan } from "../sim/commands.ts";
import type { CityEvent } from "../sim/events.ts";
import { step } from "../sim/step.ts";

/** Days per second for the speed buttons; 0 is pause. */
export const SPEEDS = [0, 2, 6, 20, 60] as const;
const EMERGENCY_RATE = 7;
/** Simulation time per frame. Speed drops before the frame rate does. */
const BUDGET_MS = 8;

export type Listener = (e: CityEvent) => void;

/** One running game: owns the city, runs commands and time, and publishes events. */
export class Session {
  speed = 0;
  /** What the player did and when, for bug reports. */
  readonly log: { step: number; cmd: Command }[] = [];
  private debt = 0;
  private readonly listeners: Listener[] = [];
  /** Set when something visible changed since the view last asked. */
  changed = true;
  treesChanged = true;

  constructor(public city: City) {}

  listen(l: Listener): void {
    this.listeners.push(l);
  }

  private readonly emit = (e: CityEvent): void => {
    if (e.type === "started") this.treesChanged = true;
    for (const l of this.listeners) l(e);
  };

  plan(cmd: Command): Plan {
    return plan(this.city, cmd);
  }

  run(cmd: Command): Plan {
    const p = apply(this.city, cmd, this.emit);
    if (p.ok) {
      this.log.push({ step: this.city.steps, cmd });
      this.changed = true;
      this.treesChanged = true;
    }
    return p;
  }

  open(city: City): void {
    this.city = city;
    this.log.length = 0;
    this.debt = 0;
    this.changed = true;
    this.treesChanged = true;
  }

  /** Runs as many days as the speed asks for and the frame can afford. */
  advance(dt: number): void {
    if (!this.city.founded || this.speed === 0) return;
    const rate = this.city.emergency ? EMERGENCY_RATE : SPEEDS[this.speed];
    this.debt = Math.min(this.debt + dt * rate, 12);
    const start = performance.now();
    while (this.debt >= 1) {
      const wasEmergency = this.city.emergency !== null;
      step(this.city, this.emit);
      this.debt--;
      this.changed = true;
      if (this.city.day % 25 === 23 || wasEmergency) this.treesChanged = true;
      // A listener may pause the game, for example at the end of the year.
      if (this.speed === 0) {
        this.debt = 0;
        break;
      }
      if (wasEmergency !== (this.city.emergency !== null)) this.debt = 0;
      if (performance.now() - start > BUDGET_MS) {
        this.debt = Math.min(this.debt, 1);
        break;
      }
    }
  }
}
