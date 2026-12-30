import type { Session } from "../../app/session.ts";
import type { OverlayKey } from "../../render/overlays.ts";
import { type Yearly, yearOf } from "../../sim/city.ts";
import { ORDINANCES, type Ordinance, ordinanceCost } from "../../sim/ordinances.ts";
import { type Advice, advise } from "../advisors.ts";
import { button, count, el, money, percent, setText, switchBox } from "../dom.ts";
import type { Newsroom, Story } from "../news.ts";
import { Panel } from "../panel.ts";

export class OrdinancePanel extends Panel {
  private readonly rows: { ordinance: Ordinance; box: HTMLInputElement; price: HTMLElement }[] = [];

  constructor(private readonly session: Session) {
    super("Ordinances", "rules");
  }

  protected build(): void {
    this.rows.length = 0;
    for (const ordinance of ORDINANCES) {
      const box = switchBox(false, (on) => this.session.run({ type: "ordinance", key: ordinance.key, on }));
      const price = el("small");
      this.rows.push({ ordinance, box, price });
      this.body.append(
        el(
          "label",
          { class: "ordinance" },
          el("strong", {}, ordinance.name),
          price,
          box,
          el("span", {}, ordinance.text),
        ),
      );
    }
    this.body.append(
      el(
        "p",
        { class: "note" },
        "Amounts are for the current population. Changes apply from the start of the next month.",
      ),
    );
  }

  override refresh(): void {
    const c = this.session.city;
    for (const { ordinance, box, price } of this.rows) {
      box.checked = c.planned.ordinances.includes(ordinance.key);
      const cost = ordinanceCost(c, ordinance);
      setText(price, `${cost < 0 ? "Earns" : "Costs"} ${money(Math.abs(cost))} a year`);
    }
  }
}

/** How much an advisor worries. The colour beside the word is in the stylesheet. */
const LEVELS: Record<Advice["level"], string> = { 0: "Fine", 1: "Watch", 2: "Urgent" };

export class AdvisorPanel extends Panel {
  private shown = "";
  private texts: HTMLElement[] = [];
  constructor(
    private readonly session: Session,
    private readonly showOverlay: (key: OverlayKey) => void,
  ) {
    super("Advisors", "people");
  }

  protected build(): void {
    this.shown = "";
  }

  override refresh(): void {
    const advice = advise(this.session.city);
    // Figures in the text change all the time. Replacing a button between press and release loses the click.
    const key = JSON.stringify(advice.map((a) => [a.who, a.level, a.overlay]));
    if (key !== this.shown) {
      this.shown = key;
      this.layOut(advice);
    }
    advice.forEach((a, i) => {
      setText(this.texts[i], a.text);
    });
  }

  private layOut(advice: readonly Advice[]): void {
    this.texts = advice.map(() => el("p"));
    this.body.replaceChildren(
      ...advice.map((a, i) => {
        const { overlay } = a;
        return el(
          "article",
          { class: `advice level-${a.level}` },
          el(
            "header",
            {},
            el("h3", {}, a.who, el("small", {}, a.role)),
            el("span", { class: "level" }, LEVELS[a.level]),
          ),
          this.texts[i],
          overlay ? button("Show on the map", () => this.showOverlay(overlay), { class: "quiet" }) : null,
        );
      }),
    );
  }
}

export class NewsPanel extends Panel {
  private shown: Story | undefined;
  constructor(
    private readonly session: Session,
    private readonly newsroom: Newsroom,
    private readonly jump: (x: number, y: number) => void,
  ) {
    super("Newspaper", "news");
  }

  protected build(): void {}

  override open(): void {
    this.shown = undefined;
    this.body.replaceChildren();
    super.open();
  }

  override refresh(): void {
    const { stories } = this.newsroom;
    if (stories[0] === this.shown && this.body.hasChildNodes()) return;
    this.shown = stories[0];
    const c = this.session.city;
    const masthead = el("p", { class: "masthead" }, `${c.name} Courier`);
    if (stories.length === 0) {
      this.body.replaceChildren(masthead, el("p", {}, "Nothing has happened yet. The editor is sharpening pencils."));
      return;
    }
    this.body.replaceChildren(
      masthead,
      ...stories.slice(0, 14).map((s, i) => {
        const { at } = s;
        return el(
          "article",
          { class: i === 0 ? "story lead" : "story" },
          el("h3", {}, s.headline),
          el("p", {}, s.text),
          el("footer", {}, s.date, at ? button("Go there", () => this.jump(at.x, at.y), { class: "quiet" }) : null),
        );
      }),
    );
  }
}

const SERIES: readonly { name: string; get: (y: Yearly) => number; show: (n: number) => string }[] = [
  { name: "People", get: (y) => y.people, show: count },
  { name: "Jobs in shops and offices", get: (y) => y.jobsC, show: count },
  { name: "Jobs in industry", get: (y) => y.jobsI, show: count },
  { name: "Funds", get: (y) => y.funds, show: money },
  { name: "Land value", get: (y) => y.landValue, show: percent },
  { name: "Pollution", get: (y) => y.pollution, show: percent },
  { name: "Crime", get: (y) => y.crime, show: percent },
  { name: "Road traffic", get: (y) => y.traffic, show: percent },
  { name: "Education", get: (y) => y.education, show: percent },
  { name: "Health", get: (y) => y.health, show: percent },
];

/** One small chart per figure, all over the same years. */
export class GraphPanel extends Panel {
  private shownYears = -1;
  constructor(private readonly session: Session) {
    super("History", "graph", "wide");
  }

  protected build(): void {
    this.shownYears = -1;
  }

  override refresh(): void {
    const { history } = this.session.city;
    if (history.length === this.shownYears) return;
    this.shownYears = history.length;
    if (history.length < 2) {
      this.body.replaceChildren(el("p", {}, "The charts start after two full years."));
      return;
    }
    this.body.replaceChildren(
      el(
        "div",
        { class: "charts" },
        ...SERIES.map((s) => chart(s.name, history.map(s.get), s.show, history[0].year, yearOf(this.session.city) - 1)),
      ),
    );
  }
}

function chart(name: string, values: number[], show: (n: number) => string, from: number, to: number): HTMLElement {
  const w = 260;
  const h = 64;
  const top = Math.max(...values, 0);
  const bottom = Math.min(...values, 0);
  const span = top - bottom || 1;
  const x = (i: number) => (i / (values.length - 1)) * (w - 8) + 4;
  const y = (v: number) => h - 5 - ((v - bottom) / span) * (h - 12);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${name} from ${from} to ${to}, now ${show(values[values.length - 1])}`);
  const add = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  };
  add("line", { x1: "0", x2: String(w), y1: String(y(0)), y2: String(y(0)), class: "axis" });
  add("polyline", { points: values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), class: "line" });
  add("circle", { cx: String(x(values.length - 1)), cy: String(y(values[values.length - 1])), r: "3", class: "dot" });
  return el(
    "figure",
    {},
    el("figcaption", {}, name, el("strong", {}, show(values[values.length - 1]))),
    svg as unknown as HTMLElement,
    el("div", { class: "years" }, el("span", {}, String(from)), el("span", {}, String(to))),
  );
}
