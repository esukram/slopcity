import type { City } from "../sim/city.ts";
import { unavailable } from "../sim/commands.ts";
import { button, el, isCompact } from "./dom.ts";
import { icon } from "./icons.ts";
import { GROUPS, QUERY, SCULPT_GROUPS, type Tool, type ToolGroup } from "./tools.ts";

/** Tool rail on the left with one flyout per group. */
export class Toolbar {
  readonly root = el("nav", { class: "rail", attrs: { "aria-label": "Tools" } });
  private readonly flyout = el("div", { class: "flyout" });
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly last = new Map<string, Tool>();
  private openGroup: ToolGroup | null = null;
  tool: Tool = QUERY;

  constructor(
    private readonly city: () => City,
    private readonly pictures: () => Map<string, string>,
    private readonly onSelect: (tool: Tool) => void,
  ) {
    for (const group of GROUPS) {
      const b = button(null, () => this.press(group), {
        class: "rail-button",
        title: `${group.name} (${group.hotkey.toUpperCase()})`,
        attrs: { "aria-label": group.name },
      });
      b.append(icon(group.icon));
      this.buttons.set(group.key, b);
      this.root.append(b);
    }
    this.flyout.hidden = true;
    this.root.append(this.flyout);
    this.mark();
  }

  hotkey(key: string): boolean {
    const group = GROUPS.find((g) => g.hotkey === key);
    if (!group || this.buttons.get(group.key)?.disabled) return false;
    this.press(group);
    return true;
  }

  /** Before the city is founded only the landscape tools work. */
  refresh(): void {
    const founded = this.city().founded;
    for (const [key, b] of this.buttons) b.disabled = !founded && !SCULPT_GROUPS.includes(key);
  }

  select(tool: Tool): void {
    this.tool = tool;
    const group = GROUPS.find((g) => g.tools.some((t) => t.key === tool.key));
    if (group) this.last.set(group.key, tool);
    this.mark();
    this.onSelect(tool);
  }

  closeFlyout(): void {
    this.flyout.hidden = true;
    this.openGroup = null;
    this.mark();
  }

  private press(group: ToolGroup): void {
    if (group.tools.length === 1) {
      this.closeFlyout();
      this.select(group.tools[0]);
      return;
    }
    if (this.openGroup === group) {
      this.closeFlyout();
      return;
    }
    this.openGroup = group;
    this.select(this.last.get(group.key) ?? group.tools.find((t) => !this.lock(t)) ?? group.tools[0]);
    this.fill(group);
  }

  private lock(tool: Tool): string | null {
    return tool.building ? unavailable(this.city(), tool.building.key) : null;
  }

  private fill(group: ToolGroup): void {
    const items = group.tools.map((tool) => {
      const locked = this.lock(tool);
      const picture = tool.building ? this.pictures().get(tool.building.key) : undefined;
      const swatch = el("span", { class: "swatch" });
      if (picture) {
        const img = el("img", { attrs: { alt: "", width: "56", height: "56" } });
        img.src = picture;
        swatch.append(img);
      } else if (tool.color) swatch.style.background = tool.color;
      else swatch.append(icon(group.icon));
      const b = button(
        null,
        () => {
          this.select(tool);
          // On a phone the list covers the map that the tool is for.
          if (isCompact()) this.closeFlyout();
          else this.fill(group);
        },
        { class: `tool${tool.key === this.tool.key ? " chosen" : ""}` },
      );
      b.disabled = locked !== null;
      b.append(
        swatch,
        el("span", { class: "tool-name" }, tool.name),
        el("span", { class: "tool-price" }, locked ?? tool.price),
      );
      return b;
    });
    const focused = this.flyout.contains(document.activeElement);
    this.flyout.replaceChildren(el("h2", {}, group.name), ...items);
    this.flyout.hidden = false;
    if (focused) this.flyout.querySelector<HTMLElement>(".chosen")?.focus();
    this.mark();
  }

  private mark(): void {
    for (const [key, b] of this.buttons) {
      const group = GROUPS.find((g) => g.key === key)!;
      const active = group.tools.some((t) => t.key === this.tool.key);
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    }
  }
}
