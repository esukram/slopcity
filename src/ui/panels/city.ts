import type { Session } from "../../app/session.ts";
import * as storage from "../../app/storage.ts";
import { type City, type CityOptions, createCity, type Difficulty, type DisasterKind } from "../../sim/city.ts";
import { generateLand, type LandOptions } from "../../sim/generator.ts";
import { button, count, el, slider } from "../dom.ts";
import { Panel } from "../panel.ts";

const DIFFICULTY: Record<Difficulty, string> = {
  easy: "Easy, $20,000",
  medium: "Medium, $10,000",
  hard: "Hard, $10,000 borrowed",
};
const NAMES = [
  "Isoburg",
  "Neu Kantenau",
  "Schrägstadt",
  "Bad Raster",
  "Würfelfurt",
  "Kachelheim",
  "Rautenberg",
  "Stufenau",
] as const;

/** Choosing a landscape. Every change shows the new land behind the panel at once. */
export class NewCityPanel extends Panel {
  private land: LandOptions = { seed: randomSeed(), hills: 0.55, water: 0.45, trees: 0.5 };
  private options: CityOptions = {
    name: NAMES[Math.floor(Math.random() * NAMES.length)],
    difficulty: "easy",
    startYear: 1900,
    seed: 1,
  };
  private timer = 0;

  constructor(private readonly show: (c: City) => void) {
    super("New city");
  }

  create(): City {
    // Not crypto.randomUUID: browsers offer that only on secure pages, and the game also runs on plain HTTP.
    const origin = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return createCity({ ...this.options, seed: this.land.seed, origin }, generateLand(this.land));
  }

  private preview(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.show(this.create()), 60);
  }

  protected build(): void {
    const name = el("input", { attrs: { type: "text", maxlength: "32", "aria-label": "Name" } });
    name.value = this.options.name;
    name.addEventListener("input", () => {
      this.options.name = name.value.trim() || "Isoburg";
      this.preview();
    });
    const seed = el("input", { attrs: { type: "number", min: "1", max: "999999", "aria-label": "Map number" } });
    seed.value = String(this.land.seed);
    seed.addEventListener("input", () => {
      this.land.seed = Math.max(1, Math.floor(Number(seed.value)) || 1);
      this.preview();
    });
    const dice = button("Another map", () => {
      this.land.seed = randomSeed();
      seed.value = String(this.land.seed);
      this.preview();
    });
    const land = (["hills", "water", "trees"] as const).map(
      (key) =>
        slider(
          { hills: "Hills", water: "Water", trees: "Trees" }[key],
          { min: 0, max: 100, unit: "%", value: this.land[key] * 100 },
          (v) => {
            this.land[key] = v / 100;
            this.preview();
          },
        ).row,
    );
    const choose = <T extends string>(label: string, entries: [T, string][], value: T, set: (v: T) => void) => {
      const s = el("select", {}, ...entries.map(([v, text]) => el("option", { attrs: { value: v } }, text)));
      s.value = value;
      s.addEventListener("change", () => {
        set(s.value as T);
        this.preview();
      });
      return el("label", { class: "field" }, el("span", {}, label), s);
    };
    this.body.append(
      el("label", { class: "field" }, el("span", {}, "Name"), name),
      el("label", { class: "field" }, el("span", {}, "Map number"), seed, dice),
      ...land,
      choose(
        "Start year",
        [1900, 1950, 2000, 2050].map((y) => [String(y), String(y)]),
        String(this.options.startYear),
        (v) => {
          this.options.startYear = Number(v);
        },
      ),
      choose("Difficulty", Object.entries(DIFFICULTY) as [Difficulty, string][], this.options.difficulty, (v) => {
        this.options.difficulty = v;
      }),
      button(
        "Shape the land",
        () => {
          clearTimeout(this.timer);
          this.show(this.create());
          this.close();
        },
        { class: "primary" },
      ),
      el("p", { class: "note" }, "Next you can raise, lower and plant for free. Then you found the city."),
    );
  }

  override open(): void {
    super.open();
    this.preview();
  }
}

const randomSeed = (): number => 1 + Math.floor(Math.random() * 999_999);

export interface Settings {
  sound: boolean;
  music: boolean;
  /** "auto" runs a slow day; numbers fix the hour. */
  daylight: "auto" | "day" | "evening" | "night";
}

const DISASTERS: Record<DisasterKind, string> = {
  fire: "Fire",
  flood: "Flood",
  tornado: "Tornado",
  earthquake: "Earthquake",
  riot: "Riot",
  monster: "Giant crab",
};

/** Saving, loading, files and settings. */
export class CityPanel extends Panel {
  private readonly slots = el("ul", { class: "slots" });
  private readonly status = el("p", { class: "note", attrs: { role: "status" } });

  constructor(
    private readonly session: Session,
    private readonly actions: {
      open: (c: City) => Promise<void>;
      newCity: () => void;
      settings: Settings;
      onSettings: () => void;
    },
  ) {
    super("City");
  }

  protected build(): void {
    const { settings, onSettings } = this.actions;
    const toggle = (label: string, value: boolean, set: (v: boolean) => void) => {
      const box = el("input", { attrs: { type: "checkbox" } });
      box.checked = value;
      box.addEventListener("change", () => set(box.checked));
      return el("label", { class: "check" }, box, label);
    };
    const file = el("input", { attrs: { type: "file", accept: ".slopcity", hidden: "" } });
    file.addEventListener("change", () => {
      const f = file.files?.[0];
      file.value = "";
      if (f) void this.attempt(async () => this.actions.open(await storage.importFile(f)), "Opened.");
    });
    const light = el(
      "select",
      { attrs: { "aria-label": "Time of day" } },
      ...(
        [
          ["auto", "Day and night change"],
          ["day", "Always day"],
          ["evening", "Always evening"],
          ["night", "Always night"],
        ] as const
      ).map(([v, t]) => el("option", { attrs: { value: v } }, t)),
    );
    light.value = settings.daylight;
    light.addEventListener("change", () => {
      settings.daylight = light.value as Settings["daylight"];
      onSettings();
    });
    const trouble = el(
      "select",
      { attrs: { "aria-label": "Disaster" } },
      ...Object.entries(DISASTERS).map(([v, t]) => el("option", { attrs: { value: v } }, t)),
    );
    this.body.append(
      el(
        "div",
        { class: "buttons" },
        button("Save", () => void this.save(), { class: "primary" }),
        button("New city", () => {
          this.close();
          this.actions.newCity();
        }),
        button(
          "Save to a file",
          () => void this.attempt(() => storage.exportFile(this.session.city), "The file is in your downloads."),
        ),
        button("Open a file", () => file.click()),
        file,
      ),
      this.status,
      el("h3", {}, "Saved cities"),
      this.slots,
      el("h3", {}, "Settings"),
      toggle("Sound effects", settings.sound, (v) => {
        settings.sound = v;
        onSettings();
      }),
      toggle("Music", settings.music, (v) => {
        settings.music = v;
        onSettings();
      }),
      toggle("Disasters can happen", this.session.city.disasters, (v) =>
        this.session.run({ type: "settings", disasters: v }),
      ),
      el("label", { class: "field" }, el("span", {}, "Light"), light),
      el(
        "div",
        { class: "field" },
        trouble,
        button("Start this disaster", () => {
          const p = this.session.run({ type: "disaster", kind: trouble.value as DisasterKind });
          this.status.textContent = p.ok ? "" : (p.reason ?? "");
          if (p.ok) this.close();
        }),
      ),
    );
  }

  override open(): void {
    super.open();
    this.rebuild();
    void this.listSlots();
    void storage.keepStorage().then((kept) => {
      if (!this.status.textContent)
        this.status.textContent = kept
          ? ""
          : "This browser may delete saves when space runs low. Save important cities to a file.";
    });
  }

  private async save(): Promise<void> {
    const { city } = this.session;
    await this.attempt(() => storage.save(city, storage.manualId(city)), "Saved.");
    await this.listSlots();
  }

  private async attempt(work: () => Promise<void>, done: string): Promise<void> {
    try {
      await work();
      this.status.textContent = done;
    } catch (e) {
      this.status.textContent = e instanceof Error ? e.message : "That did not work";
    }
  }

  private async listSlots(): Promise<void> {
    const saves = await storage.list().catch(() => []);
    this.slots.replaceChildren(
      ...saves.map((s) =>
        el(
          "li",
          {},
          el(
            "span",
            {},
            el("strong", {}, storage.isAutosave(s.id) ? `${s.name} (automatic)` : s.name),
            el("small", {}, `${s.year}, ${count(s.people)} people`),
          ),
          button("Open", () => void this.attempt(async () => this.actions.open(await storage.load(s.id)), "")),
          button(
            "Delete",
            () => {
              if (confirm(`Delete the saved city ${s.name}?`)) void storage.remove(s.id).then(() => this.listSlots());
            },
            { class: "quiet" },
          ),
        ),
      ),
    );
    if (saves.length === 0) this.slots.replaceChildren(el("li", {}, "No saved cities yet."));
  }
}

export class HelpPanel extends Panel {
  constructor() {
    super("How to play");
  }

  protected build(): void {
    const touch: [string, string][] = [
      ["Tap", "Use the tool, or look at a tile"],
      ["Drag", "Draw areas and paths with the tool"],
      ["Tap or slide with a building", "Show it there; then confirm"],
      ["Drag while looking around", "Move the map"],
      ["Two fingers", "Move and zoom the map"],
      ["Magnifier", "Put the tool away"],
    ];
    const mouse: [string, string][] = [
      ["Left mouse button", "Use the tool; drag for areas and paths"],
      ["Right mouse button", "Drag the map"],
      ["Mouse wheel", "Zoom"],
      ["W A S D or arrows", "Move the map"],
      ["Q and E", "Turn the view"],
      ["Space, 1 to 4", "Pause and speed"],
      ["Escape", "Put the tool away"],
    ];
    const keys = matchMedia("(pointer: coarse)").matches ? touch : mouse;
    this.body.append(
      el(
        "p",
        {},
        "A city needs three things to start: a power plant, zones that touch it or a power line, and a road within three tiles of every zone.",
      ),
      el(
        "ol",
        {},
        el("li", {}, "Place a power plant and lay a road."),
        el("li", {}, "Mark light residential and industrial zones along the road, and a few shops."),
        el(
          "li",
          {},
          "Connect plant and zones with a power line. Roads do not carry electricity, so cross them with a line.",
        ),
        el("li", {}, "Let time run and watch the demand bars. Zone what is in demand."),
      ),
      el(
        "p",
        {},
        "Dense zones also need water: a pump at the shore, with electricity, and pipes. Select any building to see what it is missing.",
      ),
      el("dl", { class: "keys" }, ...keys.flatMap(([k, t]) => [el("dt", {}, k), el("dd", {}, t)])),
    );
  }
}
