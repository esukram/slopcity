import type { Session } from "../../app/session.ts";
import { total, yearlyBudget } from "../../sim/budget.ts";
import { DEPARTMENTS, type Department } from "../../sim/catalogue.ts";
import type { Ledger, LedgerKey, Policy } from "../../sim/city.ts";
import { BOND_SIZE, type Command, MAX_BONDS } from "../../sim/commands.ts";
import { button, el, money, section, setText, switchRow } from "../dom.ts";
import { Panel } from "../panel.ts";
import { type Rate, rate } from "../rate.ts";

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
  ["taxR", "Homes", "homes"],
  ["taxC", "Shops and offices", "shops"],
  ["taxI", "Industry", "industry"],
] as const;

type Amount = (l: Ledger) => number;
const sum =
  (keys: readonly LedgerKey[]): Amount =>
  (l) =>
    keys.reduce((n, key) => n + l[key], 0);

/** Taxes, funding, bonds, and last year's result beside the forecast. */
export class BudgetPanel extends Panel {
  private readonly cells: { amount: Amount; last: HTMLElement; next: HTMLElement }[] = [];
  private readonly rates: (() => void)[] = [];
  private bonds = el("div");
  private shownBonds = "";

  constructor(private readonly session: Session) {
    super("Budget", "budget", "wide");
  }

  private row(amount: Amount, name: HTMLElement | string, kind = ""): HTMLElement {
    const last = el("td");
    const next = el("td");
    this.cells.push({ amount, last, next });
    return el("tr", { class: kind }, el("th", { attrs: { scope: "row" } }, name), last, next);
  }

  /** A row whose name stands beside its rate. */
  private rateRow(key: LedgerKey, name: HTMLElement, control: Rate, planned: () => number): HTMLElement {
    this.rates.push(() => control.set(planned()));
    return this.row(sum([key]), el("div", { class: "rate" }, name, ...control.nodes));
  }

  /** The forecast for one line, should its rate change. */
  private readonly amount = (key: LedgerKey, at: (rate: number) => Partial<Policy>) => (rate: number) => {
    const { city } = this.session;
    return money(yearlyBudget(city, { ...city.planned, ...at(rate) })[key]);
  };

  protected build(): void {
    const s = this.session;
    this.cells.length = 0;
    this.rates.length = 0;
    const taxes = TAXES.map(([key, name, color], zone) => {
      const planned = () => s.city.planned.tax[zone];
      const amount = this.amount(key, (v) => {
        const tax: Policy["tax"] = [...s.city.planned.tax];
        tax[zone] = v;
        return { tax };
      });
      const control = rate(name, { max: 20, step: 1, value: planned(), amount }, (v) =>
        this.act({ type: "tax", zone: zone as 0 | 1 | 2, rate: v }),
      );
      return this.rateRow(key, el("span", { class: `zone zone-${color}` }, name), control, planned);
    });
    const departments = ["streets", ...DEPARTMENTS] as const;
    const funding = departments.map((department) => {
      const planned = () => s.city.planned.funding[department];
      const name = FUNDS[department];
      const amount = this.amount(department, (v) => ({ funding: { ...s.city.planned.funding, [department]: v } }));
      const control = rate(name, { max: 100, step: 5, value: planned(), amount }, (v) =>
        this.act({ type: "fund", department, percent: v }),
      );
      return this.rateRow(department, el("span", {}, name), control, planned);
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
    for (const update of this.rates) update();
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
    // Counted from the end, so that Borrow keeps the focus when a bond is added above it.
    const buttons = () => [...this.bonds.querySelectorAll("button")].reverse();
    const focused = buttons().findIndex((b) => b === document.activeElement);
    this.bonds.replaceChildren(
      section("Bonds", el("ul", { class: "rows" }, ...open, el("li", { class: "borrow" }, none, borrow))),
    );
    if (focused < 0) return;
    const next = buttons()[focused];
    // Without a successor the focus goes to the Close button, where another key press costs no money.
    (next && !next.disabled ? next : this.root.querySelector("button"))?.focus();
  }

  private act(cmd: Command): void {
    this.session.run(cmd);
    this.refresh();
  }
}
