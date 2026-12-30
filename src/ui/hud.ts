import type { Session } from "../app/session.ts";
import { total, yearlyBudget } from "../sim/budget.ts";
import { monthOf, yearOf } from "../sim/city.ts";
import { button, count, el, MONTHS, money, setText } from "./dom.ts";
import { icon } from "./icons.ts";
import type { Panel } from "./panel.ts";

const SPEED_NAMES = ["Pause", "Slow", "Normal", "Fast", "Very fast"] as const;

/** City sign, status strip, speed control and the buttons that open panels. */
export class Hud {
  readonly root = el("header", { class: "hud" });
  private readonly name = el("span", { class: "sign-name" });
  private readonly date = el("span", { class: "sign-date" });
  private readonly funds = el("strong");
  private readonly net = el("small");
  private readonly people = el("strong");
  private readonly bars = (["R", "C", "I"] as const).map((z) => ({
    letter: z,
    fill: el("i", { class: `bar bar-${z}` }),
  }));
  private readonly speeds: HTMLButtonElement[];
  private readonly status: HTMLElement;

  constructor(
    private readonly session: Session,
    menu: readonly Panel[],
  ) {
    const demand = el(
      "div",
      { class: "demand", title: "Demand for homes (R), shops (C) and industry (I)" },
      ...this.bars.map((b) =>
        el("span", { class: "demand-column" }, el("span", { class: "demand-track" }, b.fill), b.letter),
      ),
    );
    this.speeds = SPEED_NAMES.map((name, i) => {
      const b = button(i === 0 ? null : String(i), () => this.setSpeed(i), {
        title: `${name} (${i === 0 ? "Space" : i})`,
        attrs: { "aria-label": name },
      });
      if (i === 0) b.append(icon("pause"));
      return b;
    });
    this.status = el(
      "div",
      { class: "strip" },
      el("div", { class: "figure" }, this.funds, this.net),
      el("div", { class: "figure" }, this.people, el("small", {}, "people")),
      demand,
      el("div", { class: "speeds", attrs: { role: "group", "aria-label": "Speed" } }, ...this.speeds),
    );
    const buttons = menu.map((panel) => {
      const b = button(null, () => panel.toggle(), {
        class: "menu-button",
        title: panel.title,
        attrs: { "aria-expanded": "false" },
      });
      b.append(icon(panel.symbol), panel.title);
      panel.onToggle = (open) => b.setAttribute("aria-expanded", String(open));
      return b;
    });
    this.root.append(
      el("div", { class: "sign" }, this.name, this.date),
      this.status,
      el("div", { class: "menu" }, ...buttons),
    );
  }

  setSpeed(i: number): void {
    this.session.speed = i;
    this.refresh();
  }

  refresh(): void {
    const c = this.session.city;
    this.status.hidden = !c.founded;
    setText(this.name, c.name);
    setText(this.date, c.founded ? `${MONTHS[monthOf(c)]} ${yearOf(c)}` : "Not founded yet");
    setText(this.funds, money(c.funds));
    this.funds.classList.toggle("negative", c.funds < 0);
    const net = total(yearlyBudget(c));
    setText(this.net, `${net < 0 ? "−" : "+"}$${count(Math.abs(net))} a year`);
    this.net.classList.toggle("negative", net < 0);
    setText(this.people, count(c.stats.people));
    this.bars.forEach((b, i) => {
      const d = Math.max(-1, Math.min(1, c.demand[i]));
      b.fill.style.height = `${Math.abs(d) * 50}%`;
      b.fill.style.bottom = d >= 0 ? "50%" : `${50 - Math.abs(d) * 50}%`;
    });
    this.speeds.forEach((b, i) => {
      b.classList.toggle("active", i === this.session.speed);
      b.setAttribute("aria-pressed", String(i === this.session.speed));
    });
  }
}
