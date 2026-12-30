import type { Session } from "../app/session.ts";
import type { DisasterKind } from "../sim/city.ts";
import { crewLimit } from "../sim/disasters.ts";
import { TILES, xOf, yOf } from "../sim/grid.ts";
import { button, el, setText } from "./dom.ts";
import type { Tile } from "./tools.ts";

export type Crew = "fireCrew" | "policeCrew";

/** What each disaster means, and which crew can do something about it. */
const KINDS: Record<DisasterKind, { name: string; crew?: Crew; text: (burning: string) => string }> = {
  fire: { name: "Fire", crew: "fireCrew", text: (burning) => `${burning}. Crews put it out faster.` },
  riot: { name: "Riot", crew: "policeCrew", text: (burning) => `${burning}. Police can calm it down.` },
  earthquake: { name: "Earthquake", crew: "fireCrew", text: (burning) => `${burning}. Crews put it out faster.` },
  monster: { name: "Giant crab", crew: "fireCrew", text: (burning) => `It leaves on its own. ${burning}.` },
  tornado: { name: "Tornado", text: () => "It cannot be stopped and moves on by itself." },
  flood: { name: "Flood", text: () => "The water falls again by itself." },
};

/** Banner during a disaster: what is happening, where, and what the player can do. */
export class EmergencyBanner {
  readonly root = el("div", { class: "alarm", attrs: { role: "alert" } });
  private readonly text = el("p");
  private readonly send: HTMLButtonElement;
  private next = 0;

  constructor(
    private readonly session: Session,
    private readonly show: (at: Tile) => void,
    selectCrew: (crew: Crew) => void,
    private readonly onEnd: () => void,
    private readonly activeTool: () => string,
  ) {
    this.send = button("", () => {
      const crew = this.crew();
      if (crew) selectCrew(crew);
      this.refresh();
    });
    this.root.append(
      this.text,
      button("Show me", () => this.showNext()),
      this.send,
    );
    this.root.hidden = true;
  }

  private crew(): Crew | undefined {
    const e = this.session.city.emergency;
    return e ? KINDS[e.kind].crew : undefined;
  }

  /** Places where something is happening right now: roaming visitors first, then fires and floods. */
  private sites(): Tile[] {
    const c = this.session.city;
    const roaming = (c.emergency?.actors ?? []).filter((a) => a.kind === "tornado" || a.kind === "monster");
    if (roaming.length > 0) return roaming.map((a) => ({ x: Math.floor(a.x), y: Math.floor(a.y) }));
    const seen = new Set<number>();
    const sites: Tile[] = [];
    for (let t = 0; t < TILES; t++) {
      if (!c.burning[t] && !c.flooded[t]) continue;
      // A burning building counts once, whatever its size.
      const place = c.building[t] || -t - 1;
      if (seen.has(place)) continue;
      seen.add(place);
      sites.push({ x: xOf(t), y: yOf(t) });
    }
    return sites;
  }

  private showNext(): void {
    const sites = this.sites();
    if (sites.length > 0) this.show(sites[this.next++ % sites.length]);
  }

  refresh(): void {
    const c = this.session.city;
    const e = c.emergency;
    if (!e) {
      if (!this.root.hidden) this.onEnd();
      this.root.hidden = true;
      this.next = 0;
      return;
    }
    this.root.hidden = false;
    const { name, crew, text } = KINDS[e.kind];
    const n = c.burning.some((b) => b > 0) ? this.sites().length : 0;
    const burning = n === 0 ? "Nothing is burning" : n === 1 ? "One place is burning" : `${n} places are burning`;
    const out = e.actors.filter((a) => a.kind === crew).length;
    const paused = this.session.speed === 0;
    const time = !paused
      ? "The calendar stands still."
      : out > 0
        ? "The game is paused. The crew starts when you let it run."
        : "The game is paused.";
    setText(this.text, `${name}. ${text(burning)} ${time}`);
    this.send.hidden = crew === undefined;
    if (!crew) return;
    const all = crewLimit(c, crew);
    setText(
      this.send,
      `${crew === "fireCrew" ? "Send fire crew" : "Send police"} (${Math.max(0, all - out)} of ${all} free)`,
    );
    this.send.classList.toggle("active", this.activeTool() === crew);
  }
}
