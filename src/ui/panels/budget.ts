import type { Session } from "../../app/session.ts";
import { total, yearlyBudget } from "../../sim/budget.ts";
import { DEPARTMENTS, type Department } from "../../sim/catalogue.ts";
import type { Ledger, LedgerKey } from "../../sim/city.ts";
import { BOND_SIZE, MAX_BONDS } from "../../sim/commands.ts";
import { button, el, money, type Slider, setText, slider } from "../dom.ts";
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

/** Taxes, funding, bonds, and last year's result beside the forecast. */
export class BudgetPanel extends Panel {
  private readonly cells: { key: LedgerKey | "total"; last: HTMLElement; next: HTMLElement }[] = [];
  private readonly sliders: { set: () => void }[] = [];
  private bonds = el("div");
  private shownBonds = "";

  constructor(private readonly session: Session) {
    super("Budget", "wide");
  }

  private row(key: LedgerKey | "total", name: Slider | string): HTMLElement {
    const last = el("td");
    const next = el("td");
    this.cells.push({ key, last, next });
    return el(
      "tr",
      { class: key === "total" ? "sum" : "" },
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
      return this.row(key, control);
    });
    const funding = (["streets", ...DEPARTMENTS] as const).map((department) => {
      const control = slider(
        FUNDS[department],
        { min: 0, max: 100, step: 5, unit: "%", value: s.city.planned.funding[department] },
        (v) => s.run({ type: "fund", department, percent: v }),
      );
      this.sliders.push({ set: () => control.set(s.city.planned.funding[department]) });
      return this.row(department, control);
    });
    const head = (name: string) =>
      el("tr", { class: "group" }, el("th", {}, name), el("th", {}, "Last year"), el("th", {}, "This year"));
    const auto = el("input", { attrs: { type: "checkbox" } });
    auto.checked = s.city.autoBudget;
    auto.addEventListener("change", () => s.run({ type: "settings", autoBudget: auto.checked }));
    this.shownBonds = "";
    this.bonds = el("div", { class: "bonds" });
    this.body.append(
      el(
        "table",
        { class: "ledger" },
        el(
          "tbody",
          {},
          head("Taxes"),
          ...taxes,
          head("Funding"),
          ...funding,
          this.row("ordinances", "Ordinances"),
          this.row("bonds", "Interest on bonds"),
          this.row("total", "Result"),
        ),
      ),
      this.bonds,
      el("label", { class: "check" }, auto, "Do not stop at the end of the year"),
      el("p", { class: "note" }, "Changes apply from the start of the next month."),
    );
  }

  override refresh(): void {
    const c = this.session.city;
    const forecast = yearlyBudget(c);
    const amount = (l: Ledger, key: LedgerKey | "total") => money(key === "total" ? total(l) : l[key]);
    for (const cell of this.cells) {
      setText(cell.last, amount(c.lastLedger, cell.key));
      setText(cell.next, amount(forecast, cell.key));
      cell.next.classList.toggle("negative", cell.key === "total" && total(forecast) < 0);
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
      return el("li", {}, `${money(b.principal)} from ${b.year} at ${b.rate}%`, pay);
    });
    this.bonds.replaceChildren(
      el("h3", {}, "Bonds"),
      open.length ? el("ul", {}, ...open) : el("p", {}, "The city has no debts."),
      borrow,
    );
  }

  private act(cmd: { type: "borrow" } | { type: "repay"; index: number }): void {
    this.session.run(cmd);
    this.refresh();
  }
}
