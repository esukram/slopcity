import type { CityView } from "../render/city-view.ts";
import type { Tile } from "../ui/tools.ts";

export interface PointerTarget {
  /** Pointer over the map, or null when it left it. `drag` is the tile where the button went down. */
  hover(at: Tile | null, drag: Tile | null, touch: boolean): void;
  /** Button or finger released: use the tool. Returns false while the preview has to stay. */
  use(from: Tile, to: Tile, touch: boolean): boolean;
  cancel(): void;
  /** True while the tool only looks, so that a single finger can move the map. */
  looksOnly(): boolean;
  /** True while the tool needs one exact tile, which a finger would hide. */
  aimsAtTile(): boolean;
}

interface Point {
  x: number;
  y: number;
}

/** A finger that moves less than this many pixels taps. */
const TAP = 10;
/** Fingers closer to their middle than this do not zoom, because tiny changes would make big jumps. */
const MIN_REACH = 20;
/** A sliding finger aims this many pixels above itself, so that it does not hide the tile. */
const AIM_ABOVE = 64;

/**
 * Mouse, touch and keyboard on the map: tools, panning, zooming and turning. One finger uses the tool, or
 * moves the map when the tool only looks. A tap means the tile under the finger; sliding with a tool for a single
 * tile aims above the finger. More fingers always move and zoom the map and never build.
 */
export class MapInput {
  private drag: Tile | null = null;
  private pan: Point | null = null;
  private readonly held = new Set<string>();
  private at: Point | null = null;
  private readonly fingers = new Map<number, Point>();
  /** Where a finger went down that may still become a tap. */
  private tap: Point | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: CityView,
    private readonly target: PointerTarget,
  ) {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    // Without this the browser makes a fling of a quick slide, and the next tap only stops the fling: no click.
    canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    const touch = (e: PointerEvent) => e.pointerType === "touch";
    canvas.addEventListener("pointerdown", (e) => (touch(e) ? this.touchDown(e) : this.down(e)));
    canvas.addEventListener("pointermove", (e) => (touch(e) ? this.touchMove(e) : this.move(e)));
    canvas.addEventListener("pointerup", (e) => (touch(e) ? this.touchUp(e) : this.up(e)));
    canvas.addEventListener("pointercancel", () => this.reset());
    // A second finger takes the drag back, also when it lands on a button next to the map.
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (touch(e) && this.fingers.size > 0 && e.target !== canvas) this.reset();
      },
      true,
    );
    canvas.addEventListener("pointerleave", (e) => {
      // A finger leaves whenever it is lifted, and the reason for a refusal has to stay readable.
      if (touch(e)) return;
      this.at = null;
      if (!this.drag) this.target.hover(null, null, false);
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
    if (this.at && !this.pan) this.target.hover(this.tileAt(this.at.x, this.at.y), this.drag, this.fingers.size > 0);
  }

  reset(): void {
    this.drag = null;
    this.pan = null;
    this.tap = null;
    if (this.fingers.size > 0) this.at = null;
    this.fingers.clear();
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
      this.target.hover(this.drag, this.drag, false);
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
    if (to) this.target.use(from, to, false);
    else this.target.cancel();
  }
  private touchDown(e: PointerEvent): void {
    (document.activeElement as HTMLElement | null)?.blur();
    this.canvas.setPointerCapture(e.pointerId);
    const p = { x: e.clientX, y: e.clientY };
    this.fingers.set(e.pointerId, p);
    this.tap = null;
    // Not the primary touch: another finger is already down, perhaps on a button next to the map.
    if (this.fingers.size > 1 || !e.isPrimary) {
      this.drag = null;
      this.at = null;
      this.target.cancel();
    } else if (this.target.looksOnly()) this.tap = p;
    else {
      if (this.target.aimsAtTile()) this.tap = p;
      this.at = p;
      this.drag = this.tileAt(p.x, p.y);
      this.target.hover(this.drag, this.drag, true);
    }
  }

  private touchMove(e: PointerEvent): void {
    if (!this.fingers.has(e.pointerId)) return;
    const p = { x: e.clientX, y: e.clientY };
    if (this.tap && Math.hypot(p.x - this.tap.x, p.y - this.tap.y) < TAP) return;
    this.tap = null;
    if (this.drag) {
      this.fingers.set(e.pointerId, p);
      this.at = this.aim(p);
      this.refresh();
      return;
    }
    const before = this.grip();
    this.fingers.set(e.pointerId, p);
    const after = this.grip();
    const { camera } = this.view;
    camera.pan(before.x - after.x, before.y - after.y);
    if (after.reach === before.reach) return;
    const box = this.canvas.getBoundingClientRect();
    camera.zoomAround(after.reach / before.reach, after.x - box.left, after.y - box.top);
  }

  private touchUp(e: PointerEvent): void {
    if (!this.fingers.delete(e.pointerId)) return;
    const from = this.tap ? this.tileAt(this.tap.x, this.tap.y) : this.drag;
    const aim = this.aim({ x: e.clientX, y: e.clientY });
    const to = this.tap ? from : this.tileAt(aim.x, aim.y);
    this.tap = null;
    this.drag = null;
    this.at = null;
    if (!from) return;
    if (!to || this.target.use(from, to, true)) this.target.cancel();
  }

  /** The point that a sliding finger means. */
  private aim(p: Point): Point {
    return this.target.aimsAtTile() ? { x: p.x, y: p.y - AIM_ABOVE } : p;
  }

  /** Middle of all fingers on the map and their mean distance from it. */
  private grip(): Point & { reach: number } {
    const all = [...this.fingers.values()];
    const mean = (f: (p: Point) => number) => all.reduce((sum, p) => sum + f(p), 0) / all.length;
    const x = mean((p) => p.x);
    const y = mean((p) => p.y);
    return {
      x,
      y,
      reach: Math.max(
        MIN_REACH,
        mean((p) => Math.hypot(p.x - x, p.y - y)),
      ),
    };
  }
}
