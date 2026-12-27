import type { CityView } from "../render/city-view.ts";
import type { Tile } from "../ui/tools.ts";

export interface PointerTarget {
  /** Pointer over the map, or null when it left it. `drag` is the tile where the button went down. */
  hover(at: Tile | null, drag: Tile | null): void;
  /** Button released: use the tool. */
  use(from: Tile, to: Tile): void;
  cancel(): void;
}

/** Mouse and keyboard on the map: tools, panning, zooming and turning. */
export class MapInput {
  private drag: Tile | null = null;
  private pan: { x: number; y: number } | null = null;
  private readonly held = new Set<string>();
  private at: { x: number; y: number } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: CityView,
    private readonly target: PointerTarget,
  ) {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => this.down(e));
    canvas.addEventListener("pointermove", (e) => this.move(e));
    canvas.addEventListener("pointerup", (e) => this.up(e));
    canvas.addEventListener("pointercancel", () => this.reset());
    canvas.addEventListener("pointerleave", () => {
      this.at = null;
      if (!this.drag) this.target.hover(null, null);
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016)));
      },
      { passive: false },
    );
    window.addEventListener("blur", () => this.held.clear());
    window.addEventListener("keyup", (e) => this.held.delete(e.key.toLowerCase()));
  }

  get dragging(): boolean {
    return this.drag !== null;
  }

  /** Returns true when the key moves the map. */
  key(e: KeyboardEvent): boolean {
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
      this.held.add(k);
      return true;
    }
    if (k === "q" || k === "e") this.view.camera.rotate(k === "q" ? -1 : 1);
    else if (k === "+" || k === "=") this.zoomAt(1.25);
    else if (k === "-") this.zoomAt(0.8);
    else return false;
    return true;
  }

  /** Moves the map while keys are held. */
  update(dt: number): void {
    const h = (...keys: string[]) => (keys.some((k) => this.held.has(k)) ? 1 : 0);
    const dx = h("d", "arrowright") - h("a", "arrowleft");
    const dy = h("s", "arrowdown") - h("w", "arrowup");
    if (dx || dy) this.view.camera.pan(dx * dt * 900, dy * dt * 900);
  }

  /** Reports the tile under the pointer again, for example after the camera moved. */
  refresh(): void {
    if (this.at && !this.pan) this.target.hover(this.tileAt(this.at.x, this.at.y), this.drag);
  }

  reset(): void {
    this.drag = null;
    this.pan = null;
    this.canvas.classList.remove("panning");
    this.target.cancel();
  }

  private zoomAt(factor: number): void {
    this.view.camera.zoomBy(factor);
  }

  private tileAt(px: number, py: number): Tile | null {
    const box = this.canvas.getBoundingClientRect();
    const p = this.view.pick(px - box.left, py - box.top);
    return p ? { x: Math.floor(p.x), y: Math.floor(p.y) } : null;
  }

  private down(e: PointerEvent): void {
    (document.activeElement as HTMLElement | null)?.blur();
    this.canvas.setPointerCapture(e.pointerId);
    if (e.button === 0 && !this.pan) {
      this.drag = this.tileAt(e.clientX, e.clientY);
      this.target.hover(this.drag, this.drag);
    } else {
      this.drag = null;
      this.pan = { x: e.clientX, y: e.clientY };
      this.canvas.classList.add("panning");
      this.target.cancel();
    }
  }

  private move(e: PointerEvent): void {
    this.at = { x: e.clientX, y: e.clientY };
    if (this.pan) {
      this.view.camera.pan(this.pan.x - e.clientX, this.pan.y - e.clientY);
      this.pan = { x: e.clientX, y: e.clientY };
      return;
    }
    this.refresh();
  }

  private up(e: PointerEvent): void {
    if (this.pan) {
      this.pan = null;
      this.canvas.classList.remove("panning");
      return;
    }
    const from = this.drag;
    this.drag = null;
    if (!from) return;
    const to = this.tileAt(e.clientX, e.clientY);
    if (to) this.target.use(from, to);
    else this.target.cancel();
  }
}
