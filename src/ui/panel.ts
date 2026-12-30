import { el, iconButton, isCompact } from "./dom.ts";
import { type IconName, icon } from "./icons.ts";

/**
 * A window. `build` creates the content once, `refresh` updates it a few times per second while
 * the panel is open. Only one panel is open at a time.
 */
export abstract class Panel {
  private static current: Panel | null = null;
  readonly root: HTMLElement;
  protected readonly body = el("div", { class: "panel-body" });
  private readonly closeButton = iconButton("close", "Close", () => this.close(), { class: "plain" });
  private built = false;
  /** Had the focus when the panel opened, and gets it back. */
  private opener: Element | null = null;
  /** Tells the button that opens this panel. */
  onToggle: (open: boolean) => void = () => {};

  constructor(
    readonly title: string,
    readonly symbol: IconName,
    kind = "",
  ) {
    const head = el("header", { class: "panel-head" }, icon(symbol), el("h2", {}, title), this.closeButton);
    this.root = el("section", { class: `panel ${kind}`, attrs: { "aria-label": title } }, head, this.body);
    this.root.hidden = true;
    makeDraggable(this.root, head);
  }

  protected abstract build(): void;
  refresh(): void {}

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    if (Panel.current !== this) Panel.current?.close();
    Panel.current = this;
    if (!this.isOpen) this.opener = document.activeElement;
    if (!this.built) {
      this.build();
      this.built = true;
    }
    this.root.hidden = false;
    this.refresh();
    this.onToggle(true);
  }

  close(): void {
    if (Panel.current === this) Panel.current = null;
    const focused = this.root.contains(document.activeElement);
    this.root.hidden = true;
    this.onToggle(false);
    if (focused && this.opener instanceof HTMLElement) this.opener.focus();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** Closes the panel and forgets everything it shows. Called when another city is opened. */
  reset(): void {
    this.close();
    this.body.replaceChildren();
    this.built = false;
  }

  /** True between press and release. A layout that changes in between moves the button away and loses the click. */
  protected get pressed(): boolean {
    return this.body.matches(":active");
  }

  /** Changes the content. If the focused button is not part of it any more, the focus goes to the Close button. */
  protected keepFocus(change: () => void): void {
    const focused = document.activeElement;
    const inside = this.body.contains(focused);
    change();
    if (!inside || focused === document.activeElement) return;
    const next = this.body.contains(focused) ? (focused as HTMLElement) : this.closeButton;
    next.focus({ preventScroll: true });
  }

  /** Throws the content away so that the next `open` builds it again. */
  protected rebuild(): void {
    this.body.replaceChildren();
    this.build();
    this.refresh();
  }
}

function makeDraggable(node: HTMLElement, handle: HTMLElement): void {
  handle.addEventListener("pointerdown", (down) => {
    if (isCompact() || (down.target as HTMLElement).closest("button")) return;
    const box = node.getBoundingClientRect();
    const dx = down.clientX - box.left;
    const dy = down.clientY - box.top;
    handle.setPointerCapture(down.pointerId);
    const move = (e: PointerEvent) => {
      const x = Math.min(innerWidth - 80, Math.max(0, e.clientX - dx));
      const y = Math.min(innerHeight - 40, Math.max(0, e.clientY - dy));
      Object.assign(node.style, { left: `${x}px`, top: `${y}px`, right: "auto", bottom: "auto" });
    };
    const up = () => handle.removeEventListener("pointermove", move);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  });
}
