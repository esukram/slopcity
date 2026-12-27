import { type City, createCity, yearOf } from "../src/sim/city.ts";
import { apply, type Command } from "../src/sim/commands.ts";
import type { CityEvent } from "../src/sim/events.ts";
import { generateLand, type Land } from "../src/sim/generator.ts";
import { inMap, SEA_LEVEL, TILES, tileAt, VSIZE, xOf, yOf } from "../src/sim/grid.ts";
import { gaps } from "../src/sim/growth.ts";
import { step } from "../src/sim/step.ts";
import { isWet } from "../src/sim/terrain.ts";

const PITCH = 7;
const X0 = 22;
const Y0 = 22;
const CELLS = 12;

function flatten(land: Land): void {
  for (let v = 0; v < land.height.length; v++)
    land.height[v] = v % VSIZE < 8 ? SEA_LEVEL - 1 : v % VSIZE === 8 ? SEA_LEVEL : SEA_LEVEL + 1;
  land.stream.fill(0);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 9; x++) land.trees[tileAt(x, y)] = 0;
}

/**
 * A simple automatic mayor for balance tests. Works only through player commands: it extends a
 * grid of blocks ahead of demand, keeps power and water in surplus and adds services as the city
 * can pay for them.
 */
export class Mayor {
  readonly events: CityEvent[] = [];
  readonly log: { step: number; cmd: Command }[] = [];
  readonly city: City;
  private readonly cells: [number, number][] = [];
  private used = 0;
  private plants = 0;
  private pumps = 0;
  private readonly services: { key: string; at: number }[] = [];

  constructor(
    seed = 5,
    readonly options: { dense?: boolean; tax?: number; services?: boolean; natural?: boolean } = {},
  ) {
    const land = generateLand({ seed, hills: 0.6, water: 0.42, trees: 0.5 });
    // A plain with a lake on the west side, so results do not depend on the landscape.
    if (!options.natural) flatten(land);
    this.city = createCity({ name: "Testburg", difficulty: "easy", startYear: 1950, seed }, land);
    this.city.disasters = false;
    const middle = (CELLS - 1) / 2;
    for (let cy = 0; cy < CELLS; cy++) for (let cx = 0; cx < CELLS; cx++) this.cells.push([cx, cy]);
    this.cells.sort(
      (a, b) =>
        Math.hypot(a[0] - middle, a[1] - middle) - Math.hypot(b[0] - middle, b[1] - middle) ||
        a[1] - b[1] ||
        a[0] - b[0],
    );
    if (options.natural) {
      // Sculpt a plateau for the grid before founding, where it is free.
      const [cx, cy] = this.cells[0];
      const [ax, ay] = [X0 + (cx - 3) * PITCH, Y0 + (cy - 3) * PITCH];
      this.do({ type: "level", ax, ay, bx: ax + 7 * PITCH, by: ay + 7 * PITCH });
    }
    this.do({ type: "found" });
    if (options.tax !== undefined)
      for (const zone of [0, 1, 2] as const) this.do({ type: "tax", zone, rate: options.tax });
  }

  do(cmd: Command): boolean {
    this.log.push({ step: this.city.steps, cmd });
    return apply(this.city, cmd, (e) => this.events.push(e)).ok;
  }

  /** Roads, power line and pipe around a cell; returns its top left inner tile. */
  private prepare([cx, cy]: [number, number]): [number, number] {
    const x = X0 + cx * PITCH;
    const y = Y0 + cy * PITCH;
    const ring: [number, number, number, number][] = [
      [x, y, x + PITCH, y],
      [x, y, x, y + PITCH],
      [x + PITCH, y, x + PITCH, y + PITCH],
      [x, y + PITCH, x + PITCH, y + PITCH],
    ];
    for (const [ax, ay, bx, by] of ring) {
      this.do({ type: "line", net: "road", ax, ay, bx, by });
      this.do({ type: "line", net: "pipe", ax, ay, bx, by });
      this.do({ type: "line", net: "line", ax, ay, bx, by });
    }
    return [x + 1, y + 1];
  }

  private nextCell(): [number, number] | null {
    return this.used < this.cells.length ? this.prepare(this.cells[this.used++]) : null;
  }

  private zone(kind: number): void {
    const at = this.nextCell();
    if (!at) return;
    const dense = this.options.dense !== false && this.city.stats.people > 600;
    this.do({ type: "zone", zone: kind + (dense ? 3 : 0), ax: at[0], ay: at[1], bx: at[0] + 5, by: at[1] + 5 });
  }

  private place(key: string): boolean {
    const at = this.nextCell();
    return at !== null && this.do({ type: "place", key, x: at[0], y: at[1] });
  }

  /** Builds a pump on the nearest free shore tile and joins it to the grid. */
  private addPump(): void {
    const c = this.city;
    const [cx, cy] = this.cells[0];
    const [gx, gy] = [X0 + cx * PITCH, Y0 + cy * PITCH];
    let best = -1;
    let bestDistance = 1e9;
    for (let t = 0; t < TILES; t++) {
      const [x, y] = [xOf(t), yOf(t)];
      if (c.building[t] || c.surface[t] || c.stream[t] || isWet(c.height, x, y)) continue;
      let shore = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) if (inMap(x + dx, y + dy) && isWet(c.height, x + dx, y + dy)) shore++;
      const d = Math.abs(x - gx) + Math.abs(y - gy);
      if (shore >= 3 && d < bestDistance) {
        bestDistance = d;
        best = t;
      }
    }
    if (best < 0 || !this.do({ type: "place", key: "pump", x: xOf(best), y: yOf(best) })) return;
    this.pumps++;
    for (const net of ["line", "pipe"] as const)
      this.do({ type: "line", net, ax: xOf(best), ay: yOf(best), bx: gx, by: gy });
  }

  /** Decisions once a month. */
  private manage(): void {
    const c = this.city;
    if (this.plants === 0 || (c.stats.powerDemand > c.stats.powerSupply * 0.75 && c.funds > 6000)) {
      if (this.place("coal")) this.plants++;
    }
    if (this.pumps === 0 || c.stats.waterDemand > c.stats.waterSupply * 0.75) this.addPump();
    const gap = gaps(c);
    for (const kind of [1, 3, 2]) {
      let free = 0;
      for (let t = 0; t < c.zone.length; t++)
        if (c.zone[t] && ((c.zone[t] - 1) % 3) + 1 === kind && !c.building[t]) free++;
      if (free < 14 && gap[kind - 1] > 0 && c.funds > 900) this.zone(kind);
    }
    if (this.options.services !== false) {
      const wanted = [
        ["police", 900, 1500],
        ["fire", 1200, 1500],
        ["school", 1500, 1500],
        ["bigpark", 1000, 1500],
        ["hospital", 2500, 2500],
        ["bigpark", 1800, 2000],
        ["library", 3000, 3000],
        ["college", 6000, 6000],
      ] as const;
      for (const [key, every, funds] of wanted) {
        const have = this.services.filter((s) => s.key === key).length;
        if (c.stats.people > every * (1 + have * 2.5) && c.funds > funds && this.place(key))
          this.services.push({ key, at: c.day });
      }
    }
  }

  play(years: number, onYear?: (c: City) => void): void {
    const end = this.city.day + years * 300;
    while (this.city.day < end) {
      if (this.city.day % 25 === 0) this.manage();
      const before = yearOf(this.city);
      step(this.city, (e) => this.events.push(e));
      if (yearOf(this.city) !== before) onYear?.(this.city);
    }
  }
}
