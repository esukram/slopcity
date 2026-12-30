import type { Session } from "../../app/session.ts";
import { total, yearlyBudget } from "../../sim/budget.ts";
import { DEPARTMENTS, type Department } from "../../sim/catalogue.ts";
import type { Ledger, LedgerKey } from "../../sim/city.ts";
import { BOND_SIZE, MAX_BONDS } from "../../sim/commands.ts";
import { button, el, money, type Slider, section, setText, slider, switchRow } from "../dom.ts";
import { Panel } from "../panel.ts";

const FUNDS: Record<Department | "streets", string> = {
  streets: "Roads, rails and pipes",
  police: "Police",
  fire: "Fire service",
  health: "Health",
  education: "Education",
  leisure: "Parks and leisure",
  transit: "Public transport and ports",
  utilities: "Power and water",
};
const TAXES = [
  ["taxR", "Homes"],
  ["taxC", "Shops and offices"],
  ["taxI", "Industry"],
] as const;

type Amount = (l: Ledger) => number;
const sum =
  (keys: readonly LedgerKey[]): Amount =>
  (l) =>
    keys.reduce((n, key) => n + l[key], 0);

/** Taxes, funding, bonds, and last year's result beside the forecast. */
export class BudgetPanel extends Panel {
  private readonly cells: { amount: Amount; last: HTMLElement; next: HTMLElement }[] = [];
  private readonly sliders: { set: () => void }[] = [];
  private bonds = el("div");
  private shownBonds = "";

  constructor(private readonly session: Session) {
    super("Budget", "budget", "wide");
  }

  private row(amount: Amount, name: Slider | string, kind = ""): HTMLElement {
    const last = el("td");
    const next = el("td");
    this.cells.push({ amount, last, next });
    return el(
      "tr",
      { class: kind },
      el("th", { attrs: { scope: "row" } }, typeof name === "string" ? name : name.row),
      last,
      next,
    );
  }

  protected build(): void {
    const s = this.session;
    this.cells.length = 0;
    this.sliders.length = 0;
    const taxes = TAXES.map(([key, name], zone) => {
      const control = slider(name, { min: 0, max: 20, unit: "%", value: s.city.planned.tax[zone] }, (v) =>
        s.run({ type: "tax", zone: zone as 0 | 1 | 2, rate: v }),
      );
      this.sliders.push({ set: () => control.set(s.city.planned.tax[zone]) });
      return this.row(sum([key]), control);
    });
    const departments = ["streets", ...DEPARTMENTS] as const;
    const funding = departments.map((department) => {
      const control = slider(
        FUNDS[department],
        { min: 0, max: 100, step: 5, unit: "%", value: s.city.planned.funding[department] },
        (v) => s.run({ type: "fund", department, percent: v }),
      );
      this.sliders.push({ set: () => control.set(s.city.planned.funding[department]) });
      return this.row(sum([department]), control);
    });
    const column = (name: string) => el("th", { attrs: { scope: "col" } }, name);
    this.shownBonds = "";
    this.bonds = el("div");
    this.body.append(
      el(
        "table",
        { class: "ledger" },
        el("thead", {}, el("tr", {}, el("td"), column("Last year"), column("This year"))),
        el("tbody", {}, this.row(sum(TAXES.map(([key]) => key)), "Taxes", "group"), ...taxes),
        el("tbody", {}, this.row(sum(departments), "Funding", "group"), ...funding),
        el(
          "tbody",
          {},
          this.row(sum(["ordinances"]), "Ordinances", "group"),
          this.row(sum(["bonds"]), "Interest on bonds", "group"),
        ),
        el("tfoot", {}, this.row(total, "Result")),
      ),
      this.bonds,
      switchRow("Do not stop at the end of the year", s.city.autoBudget, (on) =>
        s.run({ type: "settings", autoBudget: on }),
      ),
      el("p", { class: "note" }, "Changes apply from the start of the next month."),
    );
  }

  override refresh(): void {
    const c = this.session.city;
    const forecast = yearlyBudget(c);
    for (const { amount, last, next } of this.cells) {
      setText(last, money(amount(c.lastLedger)));
      setText(next, money(amount(forecast)));
      next.classList.toggle("negative", amount === total && total(forecast) < 0);
    }
    for (const s of this.sliders) s.set();
    const key = JSON.stringify([c.bonds, c.funds >= 10000]);
    if (key === this.shownBonds) return;
    this.shownBonds = key;
    const borrow = button(`Borrow ${money(BOND_SIZE)} at ${6 + c.bonds.length}%`, () => this.act({ type: "borrow" }));
    borrow.disabled = c.bonds.length >= MAX_BONDS;
    const open = c.bonds.map((b, i) => {
      const pay = button("Pay back", () => this.act({ type: "repay", index: i }));
      pay.disabled = c.funds < b.principal;
      return el("li", {}, el("span", {}, `${money(b.principal)} from ${b.year} at ${b.rate}%`), pay);
    });
    const none = open.length === 0 && el("span", {}, "The city has no debts.");
    this.bonds.replaceChildren(
      section("Bonds", el("ul", { class: "rows" }, ...open, el("li", { class: "borrow" }, none, borrow))),
    );
  }

  private act(cmd: { type: "borrow" } | { type: "repay"; index: number }): void {
    this.session.run(cmd);
    this.refresh();
  }
}
