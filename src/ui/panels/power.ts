import type { Session } from "../../app/session.ts";
import type { OverlayKey } from "../../render/overlays.ts";
import { type City, kindOf } from "../../sim/city.ts";
import { loadOf, type PowerGrid, powerOutput, surveyPower, TIGHT } from "../../sim/supply.ts";
import { button, count, el, megawatts, percent, setText } from "../dom.ts";
import { Panel } from "../panel.ts";

const sum = (grids: readonly PowerGrid[], get: (g: PowerGrid) => number): number =>
  grids.reduce((n, g) => n + get(g), 0);

/** The plants of a grid by type, the strongest first: "8 × Hydro power plant", 200. */
function plantsByType(c: City, grid: PowerGrid): { name: string; output: number }[] {
  const types = new Map<string, { n: number; output: number }>();
  for (const b of grid.plants) {
    const { name } = kindOf(b);
    const entry = types.get(name) ?? { n: 0, output: 0 };
    types.set(name, { n: entry.n + 1, output: entry.output + powerOutput(c, b) });
  }
  return [...types]
    .map(([name, { n, output }]) => ({ name: `${n} × ${name}`, output }))
    .sort((a, b) => b.output - a.output);
}

/** Output and demand of every separate power grid, and the plants that feed nobody. */
export class PowerPanel extends Panel {
  private shown = "";
  private readonly demand = el("dd");
  private readonly unconnected = el("dd");
  /** One row for every grid with consumers, in the order of the survey. */
  private rows: { load: HTMLElement; text: HTMLElement }[] = [];

  constructor(
    private readonly session: Session,
    private readonly showOverlay: (key: OverlayKey) => void,
    private readonly jump: (x: number, y: number) => void,
  ) {
    super("Power", "power");
  }

  protected build(): void {
    this.shown = "";
  }

  override refresh(): void {
    const c = this.session.city;
    const grids = surveyPower(c).grids.sort((a, b) => b.supply - a.supply);
    const used = grids.filter((g) => !g.idle);
    const idle = grids.filter((g) => g.idle);
    // Demand changes all the time while the city grows. It is updated in place, because a button that is
    // replaced between press and release loses the click.
    const key = JSON.stringify(grids.map((g) => [g.supply, g.idle, g.plants.map((b) => [b.type, b.x, b.y])]));
    if (key !== this.shown) {
      this.shown = key;
      this.layOut(c, used, idle);
    }
    setText(this.demand, megawatts(sum(used, (g) => g.demand)));
    setText(this.unconnected, count(c.stats.offGrid));
    used.forEach((g, i) => {
      const { load, text } = this.rows[i];
      const share = loadOf(g);
      // Sums of many small demands are not exact, so an amount that rounds to nothing is not missing.
      const missing = g.demand - g.supply;
      load.className = g.short ? "short" : share > TIGHT ? "tight" : "";
      load.style.width = percent(Math.min(1, share));
      setText(
        text,
        `${megawatts(g.demand)} of ${megawatts(g.supply)} requested (${percent(share)}), ` +
          (missing >= 0.005 ? `${megawatts(missing)} missing.` : `${megawatts(Math.max(0, -missing))} in reserve.`) +
          (g.short ? " Some buildings are cut off." : ""),
      );
    });
  }

  private layOut(c: City, used: readonly PowerGrid[], idle: readonly PowerGrid[]): void {
    this.rows = used.map(() => ({ load: el("i"), text: el("p") }));
    if (used.length + idle.length === 0) {
      this.body.replaceChildren(el("p", {}, "The city has no power plant yet."));
      return;
    }
    const plants = (g: PowerGrid) => facts(plantsByType(c, g).map((p) => [p.name, megawatts(p.output)]));
    this.body.replaceChildren(
      facts([
        ["Output for the city", megawatts(sum(used, (g) => g.supply))],
        ["Demand", this.demand],
        ["Output that reaches nobody", megawatts(sum(idle, (g) => g.supply))],
        ["Buildings without a connection", this.unconnected],
      ]),
      button("Show on the map", () => this.showOverlay("power"), { class: "quiet" }),
      ...used.map((g, i) =>
        el(
          "section",
          { class: "power-grid" },
          el("header", {}, el("h3", {}, used.length > 1 ? `Grid ${i + 1}` : "Grid"), this.goTo(g)),
          el("div", { class: "power-load" }, this.rows[i].load),
          this.rows[i].text,
          plants(g),
        ),
      ),
      idle.length > 0 ? el("h3", {}, "Not connected to any consumers") : "",
      ...idle.map((g) => el("div", { class: "power-idle" }, plants(g), this.goTo(g))),
    );
  }

  private goTo(g: PowerGrid): HTMLElement {
    const [{ x, y }] = g.plants;
    return button("Go there", () => this.jump(x, y), { class: "quiet" });
  }
}

const facts = (rows: readonly (readonly [string, string | HTMLElement])[]): HTMLElement =>
  el(
    "dl",
    { class: "power-facts" },
    ...rows.flatMap(([k, v]) => [el("dt", {}, k), typeof v === "string" ? el("dd", {}, v) : v]),
  );
