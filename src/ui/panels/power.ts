import type { Session } from "../../app/session.ts";
import type { OverlayKey } from "../../render/overlays.ts";
import { type Building, type City, kindOf } from "../../sim/city.ts";
import { loadOf, type PowerGrid, powerOutput, surveyPower, TIGHT } from "../../sim/supply.ts";
import { arrange, button, count, el, megawatts, percent, setText } from "../dom.ts";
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

interface Row {
  /** Where "Go there" leads. The row belongs to the grid of this plant, whatever else joins or leaves the grid. */
  plant: Building;
  node: HTMLElement;
  title: HTMLElement;
  goTo: HTMLElement;
  load: HTMLElement;
  text: HTMLElement;
}

/** Output and demand of every separate power grid, and the plants that feed nobody. */
export class PowerPanel extends Panel {
  private shown = "";
  private readonly demand = el("dd");
  private readonly unconnected = el("dd");
  private readonly show = button("Show on the map", () => this.showOverlay("power"), { class: "quiet" });
  /** One row for every grid, those with consumers first. */
  private rows: Row[] = [];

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
    if (this.pressed) return;
    const c = this.session.city;
    const grids = surveyPower(c).grids.sort((a, b) => b.supply - a.supply);
    const used = grids.filter((g) => !g.idle);
    const idle = grids.filter((g) => g.idle);
    // Demand changes all the time while the city grows. It is updated in place.
    const key = JSON.stringify(grids.map((g) => [g.supply, g.idle, g.plants.map((b) => [b.type, b.x, b.y])]));
    if (key !== this.shown) {
      this.shown = key;
      this.keepFocus(() => this.layOut(c, used, idle));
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
    this.rows = [...used, ...idle].map((g) => this.rowOf(g));
    if (this.rows.length === 0) {
      arrange(this.body, [el("p", {}, "The city has no power plant yet.")]);
      return;
    }
    const plants = (g: PowerGrid) => facts(plantsByType(c, g).map((p) => [p.name, megawatts(p.output)]));
    used.forEach((g, i) => {
      const { node, title, goTo, load, text } = this.rows[i];
      node.className = "power-grid";
      setText(title, used.length > 1 ? `Grid ${i + 1}` : "Grid");
      const header = goTo.closest("header") ?? el("header", {}, title, goTo);
      arrange(node, [header, el("div", { class: "power-load" }, load), text, plants(g)]);
    });
    idle.forEach((g, i) => {
      const { node, goTo } = this.rows[used.length + i];
      node.className = "power-idle";
      arrange(node, [plants(g), goTo]);
    });
    const nodes = this.rows.map((r) => r.node);
    arrange(this.body, [
      facts([
        ["Output for the city", megawatts(sum(used, (g) => g.supply))],
        ["Demand", this.demand],
        ["Output that reaches nobody", megawatts(sum(idle, (g) => g.supply))],
        ["Buildings without a connection", this.unconnected],
      ]),
      this.show,
      ...nodes.slice(0, used.length),
      ...(idle.length > 0 ? [el("h3", {}, "Not connected to any consumers")] : []),
      ...nodes.slice(used.length),
    ]);
  }

  private rowOf(g: PowerGrid): Row {
    const known = this.rows.filter((r) => g.plants.includes(r.plant));
    // Of two grids that were joined, the one with the focus stays.
    const row = known.find((r) => r.goTo === document.activeElement) ?? known[0];
    if (row) return row;
    const [plant] = g.plants;
    return {
      plant,
      node: el("section"),
      title: el("h3"),
      goTo: button("Go there", () => this.jump(plant.x, plant.y), { class: "quiet" }),
      load: el("i"),
      text: el("p"),
    };
  }
}

const facts = (rows: readonly (readonly [string, string | HTMLElement])[]): HTMLElement =>
  el(
    "dl",
    { class: "power-facts" },
    ...rows.flatMap(([k, v]) => [el("dt", {}, k), typeof v === "string" ? el("dd", {}, v) : v]),
  );
