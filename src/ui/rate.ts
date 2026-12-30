import { el } from "./dom.ts";

export interface RateOptions {
  max: number;
  step: number;
  value: number;
  /** What a rate brings or costs in a year. Asked for every rate whenever the card opens. */
  amount?: (rate: number) => string;
}

export interface Rate {
  /** The button with the current rate, and the card that it opens. */
  nodes: [HTMLElement, HTMLElement];
  set(rate: number): void;
}

const COLUMNS = 3;
const ARROWS: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 };
const MOVES: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS };

/** After a mouse click the keyboard belongs to the map again. Not every browser gives a clicked button the focus. */
function releaseKeys(e: MouseEvent): void {
  if (e.detail > 0) (document.activeElement as HTMLElement | null)?.blur();
}

/** Shows a percentage. A click opens a card with all rates to choose from; the arrow keys change it without the card. */
export function rate(title: string, o: RateOptions, change: (rate: number) => void): Rate {
  let current = o.value;
  const pick = el("button", { class: "pick", attrs: { type: "button", "aria-haspopup": "dialog" } });
  const cells = el("div", { class: "rates" });
  const card = el(
    "div",
    { class: "rate-card", attrs: { popover: "auto", role: "dialog", "aria-label": title, tabindex: "-1" } },
    el("div", { class: "rate-head" }, title, o.amount && el("small", {}, "This year")),
    cells,
  );
  // The browser then knows that a click on the button is no click outside of the card.
  pick.popoverTargetElement = card;

  const show = (value: number) => {
    current = value;
    if (pick.textContent === `${value}%`) return;
    pick.textContent = `${value}%`;
    pick.setAttribute("aria-label", `${title}, ${value}%`);
  };
  const choose = (value: number) => {
    if (value === current) return;
    show(value);
    change(value);
  };

  const fill = () => {
    const count = o.max / o.step + 1;
    cells.replaceChildren(
      ...Array.from({ length: count }, (_, i) => {
        const value = i * o.step;
        const cell = el(
          "button",
          { attrs: { type: "button", "aria-pressed": String(value === current), value: String(value) } },
          `${value}%`,
          o.amount && el("small", {}, o.amount(value)),
        );
        // The arrow keys move inside the card, so Tab leaves it.
        cell.tabIndex = -1;
        cell.addEventListener("click", (e) => {
          choose(value);
          card.hidePopover();
          releaseKeys(e);
        });
        return cell;
      }),
    );
  };
  const place = () => {
    const box = pick.getBoundingClientRect();
    const below = box.bottom + 3;
    const top = below + card.offsetHeight + 8 <= innerHeight ? below : box.top - card.offsetHeight - 3;
    card.style.left = `${Math.max(8, Math.min(innerWidth - 8, box.right) - card.offsetWidth)}px`;
    card.style.top = `${Math.max(8, top)}px`;
  };
  /** The card does not move with its button, so it closes when the button moves. */
  const watch = () => {
    const open = new AbortController();
    const close = () => {
      open.abort();
      card.hidePopover();
    };
    const { signal } = open;
    window.addEventListener("resize", close, { signal });
    window.addEventListener("scroll", (e) => e.target !== card && close(), { signal, capture: true });
    card.addEventListener("beforetoggle", (e) => e.newState === "closed" && open.abort(), { signal });
  };

  pick.addEventListener("click", (e) => {
    e.preventDefault();
    if (card.matches(":popover-open")) {
      card.hidePopover();
      releaseKeys(e);
      return;
    }
    fill();
    card.showPopover();
    place();
    watch();
    const cell = cells.querySelector<HTMLElement>('[aria-pressed="true"]') ?? (cells.firstElementChild as HTMLElement);
    cell.focus({ preventScroll: true });
  });
  pick.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const by = ARROWS[e.key];
    // The map uses the arrows and the space bar too.
    if (by || e.key === " ") e.stopPropagation();
    if (!by) return;
    e.preventDefault();
    choose(Math.min(o.max, Math.max(0, current + by * o.step)));
  });
  card.addEventListener("focusout", (e) => {
    const next = e.relatedTarget;
    if (next instanceof Node && next !== pick && !card.contains(next)) card.hidePopover();
  });
  card.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      card.hidePopover();
      pick.focus();
      return;
    }
    const by = MOVES[e.key];
    if (!by) return;
    e.preventDefault();
    const all = [...cells.children] as HTMLElement[];
    const at = all.indexOf(e.target as HTMLElement);
    all[at < 0 ? 0 : at + by]?.focus();
  });

  show(o.value);
  return { nodes: [pick, card], set: show };
}
