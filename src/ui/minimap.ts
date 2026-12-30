import type { Session } from "../app/session.ts";
import type { CityView } from "../render/city-view.ts";
import { IDLE, OVERLAYS, type OverlayKey } from "../render/overlays.ts";
import { HIGHWAY, NETWORKS, RAIL, zoneKind } from "../sim/city.ts";
import { SEA_LEVEL, SIZE, TILES, xOf, yOf } from "../sim/grid.ts";
import { surveyPower } from "../sim/supply.ts";
import { highest, isWet } from "../sim/terrain.ts";
import { button, el, iconButton, isCompact } from "./dom.ts";
import type { IconName } from "./icons.ts";

type Rgb = readonly [number, number, number];
const RAMPS: Record<1 | 2 | 3, readonly [Rgb, Rgb, Rgb]> = {
  1: [
    [226, 230, 214],
    [235, 146, 56],
    [150, 22, 40],
  ],
  2: [
    [190, 52, 42],
    [236, 196, 90],
    [36, 134, 76],
  ],
  3: [
    [58, 68, 84],
    [40, 116, 166],
    [96, 226, 216],
  ],
};
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const ramp = (kind: 1 | 2 | 3, v: number): Rgb => {
  const [a, b, c] = RAMPS[kind];
  return v < 0.5 ? mix(a, b, v * 2) : mix(b, c, v * 2 - 1);
};
const css = (c: Rgb): string => `rgb(${c.map(Math.round).join(" ")})`;

/**
 * Overview map. Clicking it moves the camera; the list below chooses the data overlay. Folded, only the row of icons is
 * left, and the list while an overlay is on. Phones have a "Map" button instead, which always starts folded.
 */
export class Minimap {
  readonly root = el("aside", { class: "map", attrs: { "aria-label": "Map" } });
  overlay: OverlayKey = "none";
  underground = false;
  private readonly canvas = el("canvas", { attrs: { width: String(SIZE), height: String(SIZE) } });
  private readonly frame = el("canvas", { class: "map-frame", attrs: { width: "256", height: "256" } });
  private readonly legend = el("div", { class: "legend" });
  private readonly select: HTMLSelectElement;
  private readonly under: HTMLButtonElement;
  /** Only visible on phones. */
  private readonly toggle = button("Map", () => this.flip(), {
    class: "map-toggle",
    attrs: { "aria-expanded": "false" },
  });
  /** Only visible on larger screens. */
  private readonly folder = iconButton("map", "Overview map (M)", () => this.flip());

  constructor(
    private readonly session: Session,
    private readonly view: CityView,
    private readonly o: {
      folded: boolean;
      onFold: (folded: boolean) => void;
      onMode: () => void;
      onHelp: () => void;
    },
  ) {
    const control = (name: IconName, label: string, key: string, run: () => void) => {
      const title = key ? `${label} (${key})` : label;
      const b = iconButton(name, title, run, { attrs: { "aria-label": label } });
      b.append(el("span", {}, label));
      return b;
    };
    this.select = el(
      "select",
      { attrs: { "aria-label": "Data overlay" } },
      el("option", { attrs: { value: "none" } }, "No overlay"),
      ...OVERLAYS.map((o) => el("option", { attrs: { value: o.key } }, o.name)),
    );
    this.select.addEventListener("change", () => this.show(this.select.value as OverlayKey));
    this.under = control("below", "Underground", "", () => {
      this.underground = !this.underground;
      this.o.onMode();
    });
    const sheet = el("div", { class: "map-sheet" }, this.canvas, this.frame);
    const jump = (e: PointerEvent) => {
      if (e.buttons === 0) return;
      const box = sheet.getBoundingClientRect();
      this.view.camera.centreOn(
        ((e.clientX - box.left) / box.width) * SIZE,
        ((e.clientY - box.top) / box.height) * SIZE,
      );
    };
    sheet.addEventListener("pointerdown", jump);
    sheet.addEventListener("pointermove", jump);
    this.mark(false);
    this.fold(o.folded);
    this.root.append(
      this.toggle,
      sheet,
      this.legend,
      this.select,
      el(
        "div",
        { class: "map-controls" },
        this.folder,
        control("left", "Turn left", "Q", () => this.view.camera.rotate(-1)),
        control("right", "Turn right", "E", () => this.view.camera.rotate(1)),
        this.under,
        control("help", "Help", "", o.onHelp),
      ),
    );
  }

  /** Folds or unfolds the map. Phones forget it, larger screens remember it. */
  flip(): void {
    if (isCompact()) {
      const open = this.root.classList.toggle("open");
      this.toggle.setAttribute("aria-expanded", String(open));
    } else {
      const folded = !this.root.classList.contains("folded");
      this.fold(folded);
      this.o.onFold(folded);
    }
  }

  private fold(folded: boolean): void {
    this.root.classList.toggle("folded", folded);
    this.folder.setAttribute("aria-expanded", String(!folded));
  }

  show(key: OverlayKey): void {
    this.overlay = key;
    this.select.value = key;
    this.o.onMode();
    this.refresh();
  }

  mark(underground: boolean): void {
    this.under.classList.toggle("active", underground);
    this.under.setAttribute("aria-pressed", String(underground));
    this.root.classList.toggle("overlaid", this.overlay !== "none");
    this.toggle.classList.toggle("active", underground || this.overlay !== "none");
  }

  refresh(): void {
    const c = this.session.city;
    const g = this.canvas.getContext("2d")!;
    const image = g.createImageData(SIZE, SIZE);
    const overlay = OVERLAYS.find((o) => o.key === this.overlay);
    const power = this.overlay === "power" ? surveyPower(c) : null;
    for (let t = 0; t < TILES; t++) {
      const x = xOf(t);
      const y = yOf(t);
      const rise = Math.max(0, highest(c.height, x, y) - SEA_LEVEL) / 20;
      let color: Rgb = mix([132, 168, 96], [186, 176, 128], rise);
      if (c.trees[t] > 1) color = mix(color, [70, 118, 70], 0.7);
      if (isWet(c.height, x, y) || c.stream[t]) color = [66, 134, 166];
      const zone = zoneKind(c.zone[t]);
      if (zone)
        color = (
          [
            [84, 176, 96],
            [72, 128, 214],
            [226, 164, 56],
          ] as const
        )[zone - 1];
      if (c.building[t]) color = zone ? mix(color, [30, 40, 50], 0.28) : [240, 240, 236];
      const s = c.surface[t];
      if (s & NETWORKS) color = s & HIGHWAY ? [40, 44, 52] : s & RAIL ? [122, 74, 54] : [92, 98, 108];
      if (c.burning[t]) color = [240, 80, 30];
      if (overlay) {
        const v = overlay.value(c, t);
        const pale = isWet(c.height, x, y) ? ([150, 178, 192] as const) : mix(color, [214, 220, 218], 0.75);
        color = v < 0 ? pale : ramp(overlay.ramp, v / 255);
        if (power?.at(t)?.idle) color = ramp(IDLE.ramp, IDLE.value / 255);
      }
      image.data.set([color[0], color[1], color[2], 255], t * 4);
    }
    g.putImageData(image, 0, 0);
    if (overlay) {
      const stops = [0, 0.5, 1].map((v) => css(ramp(overlay.ramp, v))).join(", ");
      const bar = el("i");
      bar.style.background = `linear-gradient(90deg, ${stops})`;
      this.legend.replaceChildren(overlay.low, bar, overlay.high);
      if (power) {
        const swatch = el("i");
        swatch.style.background = css(ramp(IDLE.ramp, IDLE.value / 255));
        this.legend.append(el("span", { class: "extra" }, swatch, "Plant without consumers"));
      }
    }
    this.legend.hidden = !overlay;
  }

  /** Outline of the visible area. */
  drawFrame(): void {
    const g = this.frame.getContext("2d")!;
    g.clearRect(0, 0, 256, 256);
    g.beginPath();
    for (const [x, y] of this.view.camera.corners()) g.lineTo((x / SIZE) * 256, (y / SIZE) * 256);
    g.closePath();
    g.lineWidth = 3;
    g.strokeStyle = "#fff";
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = "#1e2b38";
    g.stroke();
  }
}
