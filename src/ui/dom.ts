type Child = Node | string | null | undefined | false;

interface Props {
  class?: string;
  title?: string;
  /** Any other attribute. */
  attrs?: Record<string, string>;
  onclick?: (e: MouseEvent) => void;
  oninput?: (e: Event) => void;
}

/** Creates an element with properties and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.title) node.title = props.title;
  for (const [k, v] of Object.entries(props.attrs ?? {})) node.setAttribute(k, v);
  if (props.onclick) node.addEventListener("click", props.onclick as EventListener);
  if (props.oninput) node.addEventListener("input", props.oninput);
  node.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return node;
}

export function button(label: Child, onclick: () => void, props: Props = {}): HTMLButtonElement {
  const press = (e: MouseEvent) => {
    onclick();
    // After a mouse click the keyboard belongs to the map again, so that space pauses the game.
    if (e.detail > 0) b.blur();
  };
  const b = el("button", { ...props, onclick: press }, label);
  b.type = "button";
  return b;
}

/** True on phones, where the stylesheet moves the tools to the bottom. Keep the query equal to the one in style.css. */
export const isCompact = (): boolean => matchMedia("(max-width: 700px), (max-height: 500px)").matches;

export interface Slider {
  row: HTMLElement;
  set(value: number): void;
}

/** Labelled range input that shows its value and can be updated without fighting the user. */
export function slider(
  label: string,
  o: { min: number; max: number; step?: number; unit?: string; value: number },
  change: (v: number) => void,
): Slider {
  const input = el("input", {
    attrs: { type: "range", min: String(o.min), max: String(o.max), step: String(o.step ?? 1), "aria-label": label },
  });
  input.value = String(o.value);
  const show = () => `${input.value}${o.unit ?? ""}`;
  const value = el("output", {}, show());
  input.addEventListener("input", () => {
    value.textContent = show();
    change(Number(input.value));
  });
  return {
    row: el("label", { class: "slider" }, el("span", {}, label), input, value),
    set(v) {
      if (document.activeElement === input && input.matches(":active")) return;
      input.value = String(v);
      value.textContent = show();
    },
  };
}

/** Sets text only when it differs, so refreshing panels does not cause layout work. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const whole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
export const count = (n: number): string => whole.format(Math.round(n));
export const money = (n: number): string => `${n < 0 ? "−" : ""}$${whole.format(Math.abs(Math.round(n)))}`;
const fine = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
/** Keeps decimals, because a grid can be short by a fraction of a megawatt. */
export const megawatts = (n: number): string => `${fine.format(n)} MW`;
export const percent = (n: number): string => `${Math.round(n * 100)}%`;
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
