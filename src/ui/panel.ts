import { button, el, isCompact } from "./dom.ts";

/**
 * A window. `build` creates the content once, `refresh` updates it a few times per second while
 * the panel is open.
 */
export abstract class Panel {
  readonly root: HTMLElement;
  protected readonly body = el("div", { class: "panel-body" });
  private built = false;

  constructor(
    readonly title: string,
    kind = "",
  ) {
    const close = button("Close", () => this.close(), { class: "quiet" });
    const head = el("header", { class: "panel-head" }, el("h2", {}, title), close);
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
    if (!this.built) {
      this.build();
      this.built = true;
    }
    this.root.hidden = false;
    raise(this.root);
    this.refresh();
  }

  close(): void {
    this.root.hidden = true;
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

  /** Throws the content away so that the next `open` builds it again. */
  protected rebuild(): void {
    this.body.replaceChildren();
    this.build();
    this.refresh();
  }
}

let top = 20;
function raise(node: HTMLElement): void {
  node.style.zIndex = String(++top);
}

function makeDraggable(node: HTMLElement, handle: HTMLElement): void {
  node.addEventListener("pointerdown", () => raise(node));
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
