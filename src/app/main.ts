import { Music } from "../audio/music.ts";
import { Sound, type SoundName } from "../audio/sound.ts";
import { hasModel } from "../models/catalogue.ts";
import { CityView } from "../render/city-view.ts";
import { DRY, showerAt } from "../render/daylight.ts";
import type { OverlayKey } from "../render/overlays.ts";
import { renderThumbnails } from "../render/thumbnails.ts";
import { CATALOGUE } from "../sim/catalogue.ts";
import { type City, centreOf, kindOf } from "../sim/city.ts";
import type { Command } from "../sim/commands.ts";
import type { CityEvent } from "../sim/events.ts";
import { tileAt } from "../sim/grid.ts";
import { hashCity } from "../sim/save.ts";
import { button, el, iconButton, isCompact, money, setText } from "../ui/dom.ts";
import { EmergencyBanner } from "../ui/emergency.ts";
import { Hud } from "../ui/hud.ts";
import { Minimap } from "../ui/minimap.ts";
import { Newsroom, type Story } from "../ui/news.ts";
import type { Panel } from "../ui/panel.ts";
import { BudgetPanel } from "../ui/panels/budget.ts";
import { CityPanel, HelpPanel, NewCityPanel, type Settings } from "../ui/panels/city.ts";
import { AdvisorPanel, GraphPanel, NewsPanel, OrdinancePanel } from "../ui/panels/info.ts";
import { PowerPanel } from "../ui/panels/power.ts";
import { inspect, passengers } from "../ui/query.ts";
import { Toolbar } from "../ui/toolbar.ts";
import { QUERY, SIGN, type Tile, type Tool } from "../ui/tools.ts";
import { MapInput } from "./input.ts";
import { Session } from "./session.ts";
import * as storage from "./storage.ts";

const SETTINGS_KEY = "slop-city-settings";
const settings: Settings = { sound: true, music: false, daylight: "auto", mapFolded: false };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}"));
} catch {
  // Without storage the defaults apply.
}

const canvas = document.querySelector("canvas")!;
const ui = document.querySelector<HTMLElement>("#ui")!;
const view = new CityView(canvas);
const sound = new Sound();
const music = new Music();

let pictures = new Map<string, string>();

// ---- Session -----------------------------------------------------------------------------------

const newCity = new NewCityPanel((c) => openCity(c, false));
const session = new Session(newCity.create());
const newsroom = new Newsroom(() => session.city, announce);

const BUILT_SOUND: Partial<Record<string, SoundName>> = {
  zone: "zone",
  line: "zap",
  pipe: "water",
  stream: "water",
  trees: "trees",
};

session.listen((e) => {
  newsroom.hear(e);
  playEvent(e);
  if (e.type === "demolished") view.dust(e.x, e.y);
  if (e.type === "disasterStarted") {
    showPlace({ x: e.x, y: e.y });
    if (session.speed === 0) hud.setSpeed(2);
  }
  if (e.type === "yearEnded") {
    void autosave();
    if (!session.city.autoBudget) {
      resumeSpeed = session.speed;
      hud.setSpeed(0);
      budget.open();
    }
  }
});

/** Every city has its own automatic slot. Returns false when the browser refuses to store it. */
async function autosave(): Promise<boolean> {
  const { city } = session;
  if (!city.founded) return true;
  try {
    await storage.save(city, storage.autosaveId(city));
    return true;
  } catch {
    return false;
  }
}

/** Keeps the running city before another one takes its place. */
async function leaveCity(next: () => void): Promise<void> {
  if ((await autosave()) || confirm(`${session.city.name} could not be saved. Leave it anyway?`)) next();
}

function playEvent(e: CityEvent): void {
  if (e.type === "built") sound.play(BUILT_SOUND[e.what] ?? "build");
  else if (e.type === "terrain") sound.play("land");
  else if (e.type === "demolished") sound.play("dig");
  else if (e.type === "disasterStarted") sound.play("alarm");
  else if (e.type === "milestone") sound.play("fanfare");
  else if (e.type === "blackout" || e.type === "plantRetired") sound.play("zap");
  else if (e.type === "fireSpread" && Math.random() < 0.1) sound.play("crash");
}

function openCity(c: City, resume = true): void {
  session.open(c);
  newsroom.reset();
  toasts.replaceChildren();
  view.open(c);
  toolbar.closeFlyout();
  toolbar.select(QUERY);
  hud.setSpeed(0);
  resumeSpeed = 0;
  for (const p of panels) if (resume || p !== newCity) p.reset();
  card.hidden = true;
  refreshUi();
  if (resume)
    announce({ date: "", headline: `Welcome back to ${c.name}`, text: "Time stands still until you choose a speed." });
}

// ---- Panels and HUD ----------------------------------------------------------------------------

let resumeSpeed = 0;
const jump = (x: number, y: number) => view.camera.centreOn(x + 0.5, y + 0.5);
/** On a phone a panel covers the place that it points to. */
const uncoverMap = () => {
  if (isCompact()) for (const p of panels) p.close();
};
const jumpFromPanel = (x: number, y: number) => {
  uncoverMap();
  jump(x, y);
};
const budget = new BudgetPanel(session);
const ordinances = new OrdinancePanel(session);
const graphs = new GraphPanel(session);
/** Overlays belong to the surface, so this leaves the underground view first. */
const showOverlay = (key: OverlayKey) => {
  minimap.underground = false;
  if (toolbar.tool.underground) {
    toolbar.closeFlyout();
    toolbar.select(QUERY);
  }
  minimap.show(key);
  uncoverMap();
};
const advisors = new AdvisorPanel(session, showOverlay);
const power = new PowerPanel(session, showOverlay, jumpFromPanel);
const news = new NewsPanel(session, newsroom, jumpFromPanel);
const help = new HelpPanel();
const cityPanel = new CityPanel(session, {
  open: (c) => leaveCity(() => openCity(c)),
  newCity: () => void leaveCity(() => newCity.open()),
  settings,
  onSettings: applySettings,
});
const panels: Panel[] = [budget, power, ordinances, graphs, advisors, news, help, cityPanel, newCity];

newCity.onToggle = (open) => {
  founding.hidden = session.city.founded || open;
};

const closeBudget = budget.close.bind(budget);
budget.close = () => {
  closeBudget();
  if (resumeSpeed) hud.setSpeed(resumeSpeed);
  resumeSpeed = 0;
};

const hud = new Hud(session, [budget, power, ordinances, advisors, news, graphs, cityPanel]);

const minimap = new Minimap(session, view, {
  folded: settings.mapFolded,
  onFold: (folded) => {
    settings.mapFolded = folded;
    storeSettings();
  },
  onMode: applyMode,
  onHelp: () => help.toggle(),
});
const toolbar = new Toolbar(
  () => session.city,
  () => {
    if (pictures.size === 0) {
      const models = CATALOGUE.filter((t) => !t.zone && hasModel(t.key)).map((t) => ({ key: t.key, size: t.size }));
      pictures = renderThumbnails(models, 112);
    }
    return pictures;
  },
  () => {
    dropPreview();
    applyMode();
  },
);

const hint = el("p", { class: "hint", attrs: { role: "status" } });
const buildOffer = button("", () => acceptOffer(), { class: "primary" });
const offerBar = el(
  "div",
  { class: "offer" },
  button("Cancel", () => dropPreview()),
  buildOffer,
);
offerBar.hidden = true;
const cardTitle = el("h2");
const cardBody = el("div");
// The header stays while the body refreshes. Replacing a button between press and release loses the click.
const card = el(
  "section",
  { class: "card", attrs: { "aria-label": "Details" } },
  el(
    "header",
    {},
    cardTitle,
    iconButton("close", "Close", () => showCard(null), { class: "plain" }),
  ),
  cardBody,
);
card.hidden = true;
const toasts = el("div", { class: "toasts", attrs: { role: "log" } });
const signs = el("div", { class: "signs" });
const founding = el("div", { class: "founding" });
const alarm = new EmergencyBanner(
  session,
  showPlace,
  (crew) => toolbar.select(crewTool(crew, crew === "fireCrew" ? "Fire crew" : "Police")),
  () => {
    if (toolbar.tool.key.endsWith("Crew")) toolbar.select(QUERY);
  },
  () => toolbar.tool.key,
);
founding.append(
  el("p", {}, "Shape the land for free. Raise hills, dig bays, let streams run."),
  button("Change settings", () => newCity.open()),
  button(
    "Found the city",
    () => {
      if (!session.run({ type: "found" }).ok) return;
      sound.play("fanfare");
      hud.setSpeed(2);
      refreshUi();
      announce({
        date: "",
        headline: `${session.city.name} is founded`,
        text: "Start with a power plant, a road and a few zones. The help panel explains the rest.",
      });
    },
    { class: "primary" },
  ),
);
ui.append(
  signs,
  hud.root,
  toolbar.root,
  minimap.root,
  hint,
  card,
  toasts,
  offerBar,
  founding,
  alarm.root,
  ...panels.map((p) => p.root),
);

function applySettings(): void {
  sound.enabled = settings.sound;
  if (settings.music) music.start(sound.unlock());
  else music.stop();
  storeSettings();
}

function storeSettings(): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Settings then last for this visit only.
  }
}

function applyMode(): void {
  const underground = minimap.underground || toolbar.tool.underground === true;
  view.setMode(underground ? "none" : minimap.overlay, underground);
  minimap.mark(underground);
}

function announce(s: Story): void {
  const { at } = s;
  const toast = el(
    "article",
    { class: s.urgent ? "toast urgent" : "toast" },
    el("h3", {}, s.headline),
    el("p", {}, s.text),
    at ? button("Go there", () => jump(at.x, at.y), { class: "quiet" }) : null,
  );
  // On a phone it lies over the middle of the map, so a tap takes it away.
  toast.addEventListener("click", () => isCompact() && toast.remove());
  toasts.append(toast);
  while (toasts.children.length > 3) toasts.firstElementChild?.remove();
  setTimeout(() => toast.remove(), s.urgent ? 14_000 : 9000);
}

// ---- Tools -------------------------------------------------------------------------------------

/** What the preview shows, and the state of the city it was made for. */
let hovered: { at: Tile; drag: Tile | null; stamp: string } | null = null;
const stamp = () => `${session.city.revision}/${session.city.steps}`;

/** Where a finger put a building that the player still has to confirm. */
let offer: Tile | null = null;

/** Takes the preview away, and an open offer with it. */
function dropPreview(): void {
  offer = null;
  showOffer(null);
  hovered = null;
  view.ghost = null;
  view.setMarks({ tiles: [], refused: [] });
  describeTool();
}

/** The pointer is gone: only what waits for a confirmation stays. */
function restPreview(): void {
  if (offer) preview(offer, null);
  else dropPreview();
}

/** The offer takes the place of the hint while it can be accepted. */
function showOffer(price: string | null): void {
  offerBar.hidden = price === null;
  hint.hidden = price !== null;
  if (price !== null) setText(buildOffer, `Build: ${price}`);
}

function acceptOffer(): void {
  if (offer && build(offer, offer)) dropPreview();
}

function describeTool(): void {
  const { tool } = toolbar;
  hint.className = "hint";
  hint.textContent = tool.price ? `${tool.name}: ${tool.price}. ${tool.hint}` : tool.hint;
}

function commandFor(tool: Tool, from: Tile, to: Tile): Command | null {
  return tool.command ? tool.command(tool.gesture === "point" ? to : from, to) : null;
}

/** Works the plan out again and shows its tiles, price or reason. */
function preview(at: Tile, drag: Tile | null): void {
  const { tool } = toolbar;
  const cmd = commandFor(tool, drag ?? at, at);
  const plan = cmd ? session.plan(cmd) : null;
  hovered = { at, drag, stamp: stamp() };
  if (!plan) {
    view.setMarks({ tiles: [tileAt(at.x, at.y)], refused: [] });
    return;
  }
  view.setMarks({ tiles: plan.tiles, refused: plan.refused });
  const b = tool.building;
  if (b && cmd?.type === "place")
    view.ghost = { key: b.key, x: cmd.x + b.size / 2, y: cmd.y + b.size / 2, size: b.size, ok: plan.ok };
  hint.className = plan.ok ? "hint good" : "hint bad";
  const price = plan.cost > 0 ? money(plan.cost) : "Free";
  showOffer(offer && plan.ok ? price : null);
  if (plan.ok && cmd?.type === "dispatch") {
    hint.textContent = tool.hint;
    return;
  }
  hint.textContent = plan.ok
    ? `${tool.name}: ${price}`
    : `${tool.name}: ${plan.reason}${plan.cost > 0 ? ` (${price})` : ""}`;
}

/** Runs the tool. Returns false when the city refused. */
function build(from: Tile, to: Tile): boolean {
  const cmd = commandFor(toolbar.tool, from, to);
  if (!cmd) return true;
  const result = session.run(cmd);
  if (!result.ok) sound.play("error");
  // Show what the player did in this very frame.
  else sinceSync = Infinity;
  // After a refusal the whole drag stays marked, because the reason belongs to it.
  preview(to, result.ok ? null : from);
  refreshUi();
  return result.ok;
}

const input = new MapInput(canvas, view, {
  hover(at, drag, touch) {
    // A mouse shows its own preview and builds at once, so nothing waits for a confirmation any more.
    if (!touch && offer) dropPreview();
    if (!at) {
      restPreview();
      return;
    }
    const same =
      hovered && hovered.at.x === at.x && hovered.at.y === at.y && hovered.drag === drag && hovered.stamp === stamp();
    if (!same) preview(at, drag);
  },
  use(from, to, touch) {
    const { tool } = toolbar;
    if (tool.key === QUERY.key) {
      showCard(to);
      return true;
    }
    if (tool.key === SIGN.key) {
      askSign(to);
      return true;
    }
    // A finger hides what it points at, so the player sees the building before paying. A crew has no time for that.
    if (touch && tool.gesture === "point" && !tool.key.endsWith("Crew")) {
      offer = to;
      preview(to, null);
      return false;
    }
    return build(from, to);
  },
  cancel: restPreview,
  looksOnly: () => toolbar.tool.key === QUERY.key,
  aimsAtTile: () => toolbar.tool.gesture === "point",
});

function askSign(at: Tile): void {
  const old = session.city.signs.find((s) => s.x === at.x && s.y === at.y);
  const text = prompt("Text for the sign", old?.text ?? "");
  if (text !== null) session.run({ type: "sign", x: at.x, y: at.y, text });
}

let inspected: Tile | null = null;
function showCard(at: Tile | null): void {
  inspected = at;
  card.hidden = at === null;
  if (at) sound.play("click");
  refreshCard();
  if (at) uncoverCard();
}

/** Closes a panel that lies over the card, or selecting a tile would seem to do nothing. */
function uncoverCard(): void {
  const a = card.getBoundingClientRect();
  for (const p of panels) {
    if (!p.isOpen) continue;
    const b = p.root.getBoundingClientRect();
    if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) p.close();
  }
}

function refreshCard(): void {
  if (!inspected) return;
  const r = inspect(session.city, tileAt(inspected.x, inspected.y));
  setText(cardTitle, r.title);
  cardBody.replaceChildren(
    r.problem ? el("p", { class: "problem" }, r.problem) : "",
    el("dl", {}, ...r.facts.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)])),
    r.note ? el("p", { class: "note" }, r.note) : "",
  );
}

// ---- Emergencies -------------------------------------------------------------------------------

const crewTool = (crew: "fireCrew" | "policeCrew", name: string): Tool => ({
  key: crew,
  name,
  hint: "Select the fire to send a crew there. It works on all marked tiles.",
  price: "",
  gesture: "point",
  command: (_, at) => ({ type: "dispatch", crew, x: at.x, y: at.y }),
});

/** Moves the camera to a tile and close enough to see what happens there. */
function showPlace(at: Tile): void {
  jump(at.x, at.y);
  view.camera.zoomAtLeast(38);
}

// ---- Frame loop --------------------------------------------------------------------------------

function refreshUi(): void {
  hud.refresh();
  toolbar.refresh();
  minimap.refresh();
  refreshCard();
  alarm.refresh();
  if (offer && !input.dragging && hovered?.stamp !== stamp()) preview(offer, null);
  founding.hidden = session.city.founded || newCity.isOpen;
  for (const p of panels) if (p.isOpen) p.refresh();
}

/** Signs of the player, and passenger numbers in the underground view and the traffic overlay. */
function labels(): { x: number; y: number; text: string; kind: string }[] {
  const c = session.city;
  const list = c.signs.map((s) => ({ x: s.x + 0.5, y: s.y + 0.5, text: s.text, kind: "place-sign" }));
  const below = view.showsUnderground;
  if (!below && minimap.overlay !== "traffic") return list;
  for (const b of c.buildings) {
    if (!b) continue;
    const { key } = kindOf(b);
    if (key !== "metro" && (key !== "station" || below)) continue;
    list.push({
      ...centreOf(b),
      text: passengers(b),
      kind: b.riders < 0.05 ? "place-sign station idle" : "place-sign station",
    });
  }
  return list;
}

function refreshSigns(): void {
  const list = labels();
  while (signs.children.length > list.length) signs.lastElementChild?.remove();
  while (signs.children.length < list.length) signs.append(el("span"));
  list.forEach((s, i) => {
    const node = signs.children[i] as HTMLElement;
    setText(node, s.text);
    if (node.className !== s.kind) node.className = s.kind;
    const p = view.project(s.x, s.y, view.showsUnderground ? 0.15 : 0.9);
    node.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
  });
}

const HOURS = { day: 12, evening: 18.7, night: 23 } as const;
/** One cosmetic day takes six minutes and starts in the morning. */
const hourAt = (seconds: number): number =>
  settings.daylight === "auto" ? (9 + (seconds / 360) * 24) % 24 : HOURS[settings.daylight];

let last = performance.now();
let clock = 0;
/** Seconds in which the city was running. The wind in the view counts the same ones. */
let played = 0;
let sinceSync = 0;
let sinceUi = 0;

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  sinceSync += dt;
  sinceUi += dt;
  input.update(dt);
  session.advance(dt);
  if (session.changed && (sinceSync > 0.25 || session.speed === 0 || session.city.emergency)) {
    view.sync(session.treesChanged);
    session.changed = false;
    session.treesChanged = false;
    sinceSync = 0;
  }
  if (sinceUi > 0.25) {
    sinceUi = 0;
    refreshUi();
    input.refresh();
  }
  const running = session.speed > 0 || !session.city.founded;
  if (running) played += dt;
  view.render(dt, hourAt(clock), running, settings.daylight === "auto" ? showerAt(played) : DRY);
  refreshSigns();
  minimap.drawFrame();
  requestAnimationFrame(frame);
}

function resize(): void {
  view.resize(innerWidth, innerHeight, devicePixelRatio);
}
window.addEventListener("resize", resize);

const unlock = () => {
  sound.unlock();
  if (settings.music) applySettings();
};
// Lifting a finger counts as a user action for the browser, touching the screen does not.
for (const type of ["pointerdown", "pointerup", "keydown"]) window.addEventListener(type, unlock, { once: true });

window.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const on = (selector: string) => e.target instanceof HTMLElement && e.target.matches(selector);
  if (e.key !== "Escape" && on("input, select, textarea")) return;
  // The browser presses the button.
  if (e.key === " " && on("button")) return;
  if (e.key === "Escape") {
    if (input.dragging) input.reset();
    else {
      toolbar.closeFlyout();
      toolbar.select(QUERY);
      showCard(null);
      panels.find((p) => p.isOpen)?.close();
    }
  } else if (e.key === " ") hud.setSpeed(session.speed === 0 ? resumeSpeed || 2 : 0);
  else if (/^[1-4]$/.test(e.key)) hud.setSpeed(Number(e.key));
  else if (e.key.toLowerCase() === "m") {
    if (!e.repeat) minimap.flip();
  } else if (!input.key(e) && !toolbar.hotkey(e.key.toLowerCase())) return;
  e.preventDefault();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && session.city.founded) void autosave();
});

async function start(): Promise<void> {
  resize();
  view.open(session.city);
  describeTool();
  applyMode();
  const saves = await storage.list().catch(() => []);
  if (saves[0]) {
    try {
      openCity(await storage.load(saves[0].id));
    } catch {
      newCity.open();
    }
  } else newCity.open();
  refreshUi();
  requestAnimationFrame(frame);
}

/** For the smoke test and for bug reports from the browser console. */
declare global {
  interface Window {
    slopCity: { session: Session; view: CityView; open: (c: City) => void; hash: () => number };
  }
}
window.slopCity = { session, view, open: openCity, hash: () => hashCity(session.city) };

void start();
