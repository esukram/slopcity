import { type IconName, icon } from "./icons.ts";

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

/** After a mouse click the keyboard belongs to the map again. Not every browser gives a clicked button the focus. */
export function releaseKeys(e: MouseEvent): void {
  if (e.detail > 0) (document.activeElement as HTMLElement | null)?.blur();
}

export function button(label: Child, onclick: () => void, props: Props = {}): HTMLButtonElement {
  const press = (e: MouseEvent) => {
    onclick();
    releaseKeys(e);
  };
  const b = el("button", { ...props, onclick: press }, label);
  b.type = "button";
  return b;
}

/** A button that only shows an icon. The label is its tooltip and its name for screen readers. */
export function iconButton(name: IconName, label: string, onclick: () => void, props: Props = {}): HTMLButtonElement {
  return button(icon(name), onclick, { title: label, ...props, attrs: { "aria-label": label, ...props.attrs } });
}

/** On or off. The caller puts it into a label. */
export function switchBox(on: boolean, change: (on: boolean) => void): HTMLInputElement {
  const box = el("input", { class: "switch", attrs: { type: "checkbox", role: "switch" } });
  box.checked = on;
  box.addEventListener("change", () => change(box.checked));
  return box;
}

/** A line with a label on the left and a switch on the right. */
export const switchRow = (label: string, on: boolean, change: (on: boolean) => void): HTMLElement =>
  el("label", { class: "switch-row" }, label, switchBox(on, change));

/** A titled part of a panel. */
export const section = (title: string, ...children: Child[]): HTMLElement =>
  el("section", { class: "section" }, el("h3", {}, title), ...children);

/** True on phones, where the stylesheet moves the tools to the bottom. Keep the query equal to the one in style.css. */
export const isCompact = (): boolean => matchMedia("(max-width: 700px), (max-height: 500px)").matches;

/** Sets text only when it differs, so refreshing panels does not cause layout work. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Makes `nodes` the children of `parent`. Children that stay are moved only if the order requires it, and the one
 * with the focus never moves, because it would lose the focus.
 */
export function arrange(parent: HTMLElement, nodes: readonly HTMLElement[]): void {
  for (const child of [...parent.children]) if (!nodes.includes(child as HTMLElement)) child.remove();
  const focused = nodes.find((n) => n.parentNode === parent && n.contains(document.activeElement));
  let next: HTMLElement | null = null;
  for (const node of nodes.toReversed()) {
    const inPlace = node.parentNode === parent && node.nextSibling === next;
    if (node !== focused && !inPlace) parent.insertBefore(node, next);
    next = node;
  }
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
