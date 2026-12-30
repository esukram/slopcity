import type { Session } from "../../app/session.ts";
import * as storage from "../../app/storage.ts";
import { type City, type CityOptions, createCity, type Difficulty, type DisasterKind } from "../../sim/city.ts";
import { generateLand, type LandOptions } from "../../sim/generator.ts";
import { arrange, button, count, el, iconButton, section, setText, switchRow } from "../dom.ts";
import { type IconName, icon } from "../icons.ts";
import { Panel } from "../panel.ts";
import { rate } from "../rate.ts";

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
    super("New city", "land");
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
    const land = (["hills", "water", "trees"] as const).map((key) => {
      const name = { hills: "Hills", water: "Water", trees: "Trees" }[key];
      const control = rate(name, { max: 100, step: 5, value: Math.round(this.land[key] * 100) }, (v) => {
        this.land[key] = v / 100;
        this.preview();
      });
      return el("div", { class: "field" }, el("span", {}, name), ...control.nodes);
    });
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
  /** Only the icons of the overview map are left. Phones fold it in a way of their own. */
  mapFolded: boolean;
}

const LIGHT: readonly (readonly [Settings["daylight"], string])[] = [
  ["auto", "Changing"],
  ["day", "Day"],
  ["evening", "Evening"],
  ["night", "Night"],
];

const DISASTERS: Record<DisasterKind, string> = {
  fire: "Fire",
  flood: "Flood",
  tornado: "Tornado",
  earthquake: "Earthquake",
  riot: "Riot",
  monster: "Giant crab",
};

interface SlotRow {
  name: string;
  node: HTMLElement;
  open: HTMLElement;
  remove: HTMLElement;
}

/** Saving, loading, files and settings. */
export class CityPanel extends Panel {
  private readonly slots = el("ul", { class: "rows slots" });
  private readonly status = el("p", { class: "note", attrs: { role: "status" } });
  /** The text of the status line. Like the list, it changes on the page only while no button is pressed. */
  private message = "";
  private saves: storage.SaveInfo[] = [];
  /** What the list shows. */
  private shown = this.saves;
  /** By the id of the save, because names can repeat. */
  private rows = new Map<string, SlotRow>();

  constructor(
    private readonly session: Session,
    private readonly actions: {
      open: (c: City) => Promise<void>;
      newCity: () => void;
      settings: Settings;
      onSettings: () => void;
    },
  ) {
    super("City", "city");
  }

  protected build(): void {
    const { settings, onSettings } = this.actions;
    const file = el("input", { attrs: { type: "file", accept: ".slopcity", hidden: "" } });
    file.addEventListener("change", () => {
      const f = file.files?.[0];
      file.value = "";
      if (f) void this.attempt(async () => this.actions.open(await storage.importFile(f)), "Opened.");
    });
    const light = LIGHT.map(([value, name]) => {
      const choice = el("input", { attrs: { type: "radio", name: "light", value } });
      choice.checked = settings.daylight === value;
      choice.addEventListener("change", () => {
        settings.daylight = value;
        onSettings();
      });
      return el("label", {}, choice, el("span", {}, name));
    });
    const trouble = el(
      "select",
      { attrs: { "aria-label": "Disaster" } },
      ...Object.entries(DISASTERS).map(([v, t]) => el("option", { attrs: { value: v } }, t)),
    );
    const refusal = el("p", { class: "note", attrs: { role: "status" } });
    const action = (name: IconName, label: string, run: () => void, kind = "") => {
      const b = button(icon(name), run, { class: kind });
      b.append(label);
      return b;
    };
    this.body.append(
      el(
        "div",
        { class: "actions" },
        action("save", "Save", () => void this.save(), "primary"),
        action("export", "Save to a file", () => {
          void this.attempt(() => storage.exportFile(this.session.city), "The file is in your downloads.");
        }),
        action("open", "Open a file", () => file.click()),
        action("land", "New city", () => {
          this.close();
          this.actions.newCity();
        }),
        file,
      ),
      this.status,
      section("Saved cities", this.slots),
      section(
        "Settings",
        switchRow("Sound effects", settings.sound, (v) => {
          settings.sound = v;
          onSettings();
        }),
        switchRow("Music", settings.music, (v) => {
          settings.music = v;
          onSettings();
        }),
        switchRow("Disasters can happen", this.session.city.disasters, (v) =>
          this.session.run({ type: "settings", disasters: v }),
        ),
        el("fieldset", { class: "choice" }, el("legend", {}, "Light"), el("div", {}, ...light)),
      ),
      section(
        "Cause a disaster",
        el(
          "div",
          { class: "field" },
          trouble,
          button("Start this disaster", () => {
            const p = this.session.run({ type: "disaster", kind: trouble.value as DisasterKind });
            refusal.textContent = p.ok ? "" : (p.reason ?? "");
            if (p.ok) this.close();
          }),
        ),
        refusal,
      ),
    );
  }

  override open(): void {
    super.open();
    this.rebuild();
    void this.listSlots();
    void storage.keepStorage().then((kept) => {
      if (kept || this.message) return;
      this.message = "This browser may delete saves when space runs low. Save important cities to a file.";
      this.refresh();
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
      this.message = done;
    } catch (e) {
      this.message = e instanceof Error ? e.message : "That did not work";
    }
    this.refresh();
  }

  private async listSlots(): Promise<void> {
    this.saves = await storage.list().catch(() => []);
    this.refresh();
  }

  override refresh(): void {
    if (this.pressed) return;
    setText(this.status, this.message);
    if (this.saves === this.shown) return;
    this.shown = this.saves;
    const old = this.rows;
    this.rows = new Map(
      this.saves.map((s) => {
        const known = old.get(s.id);
        return [s.id, known?.name === s.name ? known : this.row(s)];
      }),
    );
    const nodes = this.saves.map((s) => {
      const { node, open, remove } = this.rows.get(s.id)!;
      const info = el(
        "span",
        {},
        el("strong", {}, s.name),
        el("small", {}, `${s.year}, ${count(s.people)} people`),
        storage.isAutosave(s.id) && el("small", { class: "automatic" }, "Saved automatically"),
      );
      arrange(node, [info, open, remove]);
      return node;
    });
    if (nodes.length === 0) nodes.push(el("li", {}, "No saved cities yet."));
    this.keepFocus(() => arrange(this.slots, nodes));
  }

  private row({ id, name }: storage.SaveInfo): SlotRow {
    const open = () => void this.attempt(async () => this.actions.open(await storage.load(id)), "");
    const remove = () => {
      if (confirm(`Delete the saved city ${name}?`)) void storage.remove(id).then(() => this.listSlots());
    };
    const label = `Delete ${name}${storage.isAutosave(id) ? ", saved automatically" : ""}`;
    return {
      name,
      node: el("li"),
      open: button("Open", open),
      remove: iconButton("bin", label, remove, { class: "plain" }),
    };
  }
}

export class HelpPanel extends Panel {
  constructor() {
    super("How to play", "help");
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
      ["M", "Fold the overview map"],
      ["Space, 1 to 4", "Pause and speed"],
      ["Escape", "Put the tool away, close the panel"],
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
