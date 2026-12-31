import {
  Color,
  type Material,
  MathUtils,
  Mesh,
  MeshLambertMaterial,
  PCFShadowMap,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { modelFor, shapeOf } from "../models/catalogue.ts";
import { SCHEMES } from "../models/palette.ts";
import { CAMBER, deckSag } from "../models/structures.ts";
import {
  type Actor,
  AXIS_EW,
  activeBuildings,
  BRIDGE,
  type Building,
  buildingAt,
  type City,
  centreOf,
  footprint,
  HIGHWAY,
  kindOf,
  LINE,
  NETWORKS,
  Phase,
  PIPE,
  RAIL,
  ROAD,
  SUBWAY,
  TUNNEL,
} from "../sim/city.ts";
import { DX, DY, E, inMap, N, NEXT, S, SEA_LEVEL, SIZE, TILES, tileAt, vertexAt, W, xOf, yOf } from "../sim/grid.ts";
import { plainLinks, rampDirection, surfaceLinks } from "../sim/links.ts";
import { hash2 } from "../sim/rng.ts";
import { type PowerSurvey, surveyPower } from "../sim/supply.ts";
import { highest, isFlat, isWet, lowest, slopeDirection, surfaceHeight } from "../sim/terrain.ts";
import { nearestRoad } from "../sim/traffic.ts";
import { createBuildingMaterial, createBuildingShadow } from "./building-material.ts";
import { CityCamera } from "./camera.ts";
import { setCalm } from "./clouds.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { CrewLight } from "./crew-light.ts";
import { Daylight, DRY, mistAt, nightAt } from "./daylight.ts";
import { type Fire, FireLight } from "./fire-light.ts";
import { Forest } from "./forest.ts";
import { Glide } from "./glide.ts";
import { Ground } from "./ground.ts";
import { type Instance, Instances } from "./instances.ts";
import { LampGlow } from "./lamp-glow.ts";
import { keepColours, type OverlayKey, paintOverlay } from "./overlays.ts";
import { type IconKind, Icons, Particles } from "./particles.ts";
import { MOST, Pieces } from "./pieces.ts";
import { createRain } from "./rain.ts";
import { Ships } from "./ships.ts";
import { Sight } from "./sight.ts";
import { Streams } from "./streams.ts";
import { bytesOf, createTileTextures, GroundFlag, IN_USE, PRESENT, paintMist } from "./tile-textures.ts";
import { Tornado } from "./tornado.ts";
import { createUniforms } from "./uniforms.ts";
import { type Net, type NetworkMaps, Vehicles } from "./vehicles.ts";
import { Flood, Water } from "./water.ts";

const WHITE = [1, 1, 1] as const;
/** Height of the highway deck above the ground. */
const DECK = 0.3;
/** From here on, whatever sinks into the ground on the way to another view is out of sight. */
const GONE = 0.97;
const schemes = Object.values(SCHEMES).map((s) =>
  s.map((hex) => {
    const c = new Color(hex);
    return [c.r, c.g, c.b] as const;
  }),
);

/** A building as it was last drawn. One that has `grown` by itself also has a scaffold while it rises. */
interface Riser {
  key: string;
  instance: Instance;
  size: number;
  grown: boolean;
  /** Height of its plinth on a slope, or 0. */
  plinth: number;
  /** Start of the rise in uTime, and seconds until everything is done. */
  born: number;
  time: number;
  /** How far it has to rise. */
  reach: number;
  /** What sits on it: a rotor, or a fire with its badge. `least` is the lowest height at which it still shows. */
  tops: { it: { x: number; y: number; z: number }; height: number; least: number }[];
  /** Once it has left the city. `heavy` ones collapse, the others make way for the player. */
  fall?: { at: number; time: number; heavy: boolean };
}

const STAYS = { at: Infinity, time: 1, heavy: false };

/** When a building is done with rising or falling. */
const endOf = (r: Riser): number => (r.fall ? r.fall.at + r.fall.time : r.born + r.time);

/** When the rubble of a falling building shows: its lot breaks up, and its dust hides the ground where it has none. */
const rubbleAt = (r: Riser): number => (r.fall ? r.fall.at + 0.55 * r.fall.time : -Infinity);

const tilesOf = ({ instance: { x, z }, size }: Riser) => footprint(x - size / 2, z - size / 2, size);

/** How far a building has come down, 0 to 1, after a share `t` of its time. The last quarter is for the lot. */
function descent(t: number, heavy: boolean): number {
  const s = MathUtils.clamp(t / 0.75, 0, 1);
  // The bulldozer gets going at once. A collapse gives way a little first and then goes down with its full weight.
  return heavy ? 0.03 * Math.min(1, 7 * s) + 0.97 * s ** 3 : 0.3 * s + 0.7 * s * s;
}

/** How far a building has come at `now`: `t` of its rise, `past` of the time it takes to fall and `down` of the way. */
function progress({ born, time, fall = STAYS }: Riser, now: number): { t: number; past: number; down: number } {
  const past = MathUtils.clamp((now - fall.at) / fall.time, 0, 1);
  // A fall takes over from wherever the rise has come to.
  const t = MathUtils.clamp((Math.min(now, fall.at) - born) / time, 0, 1);
  return { t, past, down: descent(past, fall.heavy) };
}

/** How many pieces should have broken off a building by `now`. The bulldozer leaves only a few bits. */
const lostBy = ({ size, reach, fall = STAYS }: Riser, now: number): number =>
  (fall.heavy ? 8 + 14 * size * reach : 2 + 2 * size) * MathUtils.smoothstep((now - fall.at) / fall.time, 0, 0.72);

export interface Marks {
  tiles: readonly number[];
  refused: readonly number[];
}

/** Draws a city. Reads the state and never changes it. */
export class CityView {
  readonly camera = new CityCamera();
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly shared = createUniforms();
  private readonly tornado = new Tornado(this.shared);
  private roaming: Actor | null = null;
  private actorX = 0;
  private actorZ = 0;
  private readonly tiles = createTileTextures();
  private readonly ground: Ground;
  private readonly water: Water;
  private readonly streams: Streams;
  private readonly flood: Flood;
  private readonly light: Daylight;
  private readonly buildings: Instances;
  /** Decks, ramps and piers. They keep their height in data overlays, like the traffic they carry. */
  private readonly works: Instances;
  /** Buildings that rise or fall, and the scaffolds around them. Refilled in every frame. */
  private readonly fresh: Instances;
  private risers: Riser[] = [];
  /** Every building of the last sync, to notice the ones that have left the city since. */
  private readonly standing = new Map<Building, Riser>();
  private signs: { x: number; y: number; z: number; kind: IconKind }[] = [];
  /** Nothing rises or falls, and the pool has been emptied since. */
  private idle = true;
  /** When a building was finished, in uTime, or Infinity for a site. A new `ready` tells of a site that no sync has seen. */
  private readonly born = new WeakMap<Building, { at: number; ready: number }>();
  private readonly trees: Forest;
  private readonly sight = new Sight();
  /** Which programs are in use. Null before the first frame. */
  private calm: boolean | null = null;
  private readonly moving: Instances;
  private readonly below: Instances;
  private readonly particles: Particles;
  /** Pieces fall on land or water, and nothing falls off the edge of the map. */
  private readonly pieces = new Pieces((x, z) => {
    const { height, building } = this.city!;
    const [tx, tz] = [Math.floor(x), Math.floor(z)];
    if (!inMap(tx, tz) || building[tileAt(tx, tz)]) return Number.NaN;
    return isWet(height, tx, tz) ? WATER_Y : surfaceHeight(height, x, z) * STEP;
  });
  private readonly icons: Icons;
  private readonly vehicles = new Vehicles(this.shared);
  private readonly ships = new Ships(this.shared);
  private readonly maps: NetworkMaps;
  private readonly deck = new Float32Array(TILES);
  private city: City | null = null;
  private chimneys: { x: number; y: number; z: number; kind: "smoke" | "steam"; size: number }[] = [];
  private turbines: { x: number; y: number; z: number; speed: number }[] = [];
  private readonly fires: Fire[] = [];
  private readonly fireLight = new FireLight(this.shared);
  private readonly crewLight = new CrewLight(this.shared);
  private readonly lampGlow = new LampGlow(this.shared);
  private marks: Marks = { tiles: [], refused: [] };
  private overlay: OverlayKey = "none";
  private power: PowerSurvey | null = null;
  private underground = false;
  /** Strength of the cloud shadows without regard to mist. */
  private clouds = 0;
  private readonly flat = new Glide(this.shared.uFlatten);
  private readonly under = new Glide(this.shared.uUnderground);
  private readonly plan = new Glide(this.shared.uPlan);
  private readonly change = new Glide(this.shared.uChange);
  /** The land or its streams have changed since the last mist. */
  private newLand = true;
  private width = 1;
  private height = 1;
  private spin = 0;
  private readonly away = new Vector3();
  /** Building shown at the pointer while placing it. */
  ghost: { key: string; x: number; y: number; size: number; ok: boolean } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    const material = createBuildingMaterial(this.shared);
    const shadow = createBuildingShadow(this.shared);
    this.ground = new Ground(this.shared, this.tiles);
    this.water = new Water(this.shared, this.tiles);
    this.streams = new Streams(this.shared);
    this.flood = new Flood(this.shared, this.tiles);
    this.light = new Daylight(this.shared);
    this.buildings = new Instances(material, modelFor, shadow, true);
    const standing = createBuildingMaterial(this.shared, true);
    this.works = new Instances(standing, modelFor, createBuildingShadow(this.shared, false, true));
    const rising = createBuildingMaterial(this.shared, false, true);
    this.fresh = new Instances(rising, modelFor, createBuildingShadow(this.shared, true));
    this.buildings.group.add(this.fresh.group);
    // A site too small to see gets the shaders ready now, or the first building would make the game stutter.
    const nothing = { scale: 0, turn: 0, tint: WHITE, seed: 0, powered: 0, abandoned: 0, occupancy: 0 };
    this.fresh.add("site:1", { ...nothing, x: 0, y: 0, z: 0 });
    this.fresh.end();
    this.trees = new Forest(material, shadow, this.tiles.canopy);
    this.moving = new Instances(material, modelFor, shadow);
    this.moving.group.add(this.vehicles.lights.mesh, this.ships.group);
    this.below = new Instances(standing, modelFor);
    this.particles = new Particles(this.shared);
    this.icons = new Icons(this.shared);
    this.scene.background = this.light.background;
    this.scene.add(
      this.ground.group,
      this.water.group,
      this.streams.mesh,
      this.flood.mesh,
      this.light.group,
      this.buildings.group,
      this.works.group,
      this.trees.group,
      this.moving.group,
      this.tornado.group,
      this.below.group,
      this.particles.points,
      this.crewLight.glow,
      createRain(this.shared, this.tiles),
      this.icons.points,
    );
    const none = new Float32Array(TILES);
    this.maps = {
      road: new Uint8Array(TILES),
      rail: new Uint8Array(TILES),
      highway: new Uint8Array(TILES),
      ramp: new Uint8Array(TILES),
      subway: new Uint8Array(TILES),
      loadSubway: none,
      loadRoad: none,
      loadRail: none,
      loadHighway: none,
      surface: (net, tile, x, y) => this.drivingHeight(net, tile, x, y),
    };
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(2, pixelRatio));
    this.renderer.setSize(width, height, false);
    this.camera.resize(width, height);
  }

  /** Shows another city and moves the camera to its middle. */
  open(city: City): void {
    this.city = city;
    this.particles.clear();
    this.pieces.live = [];
    this.fireLight.glows.clear();
    this.crewLight.clear();
    this.standing.clear();
    this.risers = [];
    this.ships.fleet.clear();
    // No colours of the last city.
    this.change.jump(1);
    this.vehicles.update(this.maps);
    for (const b of activeBuildings(city)) this.born.set(b, { at: -Infinity, ready: b.ready });
    this.sync(true);
    this.camera.centreOn(SIZE / 2, SIZE / 2);
    this.camera.target.y = surfaceHeight(city.height, SIZE / 2, SIZE / 2) * STEP;
  }

  setMarks(marks: Marks): void {
    this.marks = marks;
    this.syncGround();
  }

  setMode(overlay: OverlayKey, underground: boolean): void {
    if (overlay !== this.overlay) {
      // The change starts from what is on screen, also in the middle of another one.
      keepColours(this.tiles.before.image.data as Float32Array, bytesOf(this.tiles.overlay), this.shared.uChange.value);
      this.tiles.before.needsUpdate = true;
      this.change.jump(0);
    }
    this.overlay = overlay;
    this.underground = underground;
    this.syncGround();
  }

  get showsUnderground(): boolean {
    return this.underground;
  }

  pick(px: number, py: number): { x: number; y: number } | null {
    const c = this.city;
    if (!c) return null;
    const ground = (x: number, y: number) => surfaceHeight(c.height, x, y) * STEP;
    if (this.underground) return this.camera.pick(px, py, ground);
    // Bridges and highways are what the player sees, not the riverbed below them.
    return this.camera.pick(px, py, (x, y) => {
      const t = tileAt(Math.floor(x), Math.floor(y));
      const net = this.maps.highway[t] ? "highway" : "road";
      return c.surface[t] & (BRIDGE | HIGHWAY)
        ? Math.max(ground(x, y), this.drivingHeight(net, t, x, y))
        : ground(x, y);
    });
  }

  /** Screen position of a map point. */
  project(x: number, y: number, lift = 0): { x: number; y: number } {
    const h = this.city ? surfaceHeight(this.city.height, x, y) * STEP : 0;
    const p = this.camera.camera.position
      .clone()
      .set(x, h + lift, y)
      .project(this.camera.camera);
    return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height };
  }

  /** Brings everything in line with the city. Trees are only rebuilt on request. */
  sync(withTrees: boolean): void {
    const c = this.city;
    if (!c) return;
    const heights = bytesOf(this.tiles.height);
    if (heights.some((h, i) => h !== c.height[i])) {
      heights.set(c.height);
      this.tiles.height.needsUpdate = true;
      this.ground.update(c.height);
      this.water.update(c.height);
      this.paintShore(c);
    }
    if (this.streams.update(c.height, c.stream)) this.newLand = true;
    this.syncNetworks(c);
    this.power = surveyPower(c);
    this.syncBuildings(c);
    this.ships.fleet.sync(c);
    this.syncGround();
    if (withTrees) this.trees.plant(c, this.streams.stones);
    this.maps.loadRoad = c.loadRoad;
    this.maps.loadRail = c.loadRail;
    this.maps.loadHighway = c.loadHighway;
    this.maps.loadSubway = c.loadSubway;
    this.vehicles.update(this.maps);
  }

  /** Moves the buildings that rise or fall, also in a pause. */
  private raise(c: City, dt: number): void {
    const idle = this.risers.length === 0;
    if (idle && this.idle) return;
    this.idle = idle;
    const now = this.shared.uTime.value;
    // Finished buildings want their smoke and warnings, and in a pause no other sync would come.
    if (!idle && this.risers.every((r) => now >= endOf(r))) this.syncBuildings(c);
    if (this.risers.some((r) => now >= rubbleAt(r) && now - dt < rubbleAt(r))) this.syncGround();
    this.fresh.begin();
    // Many at once share the pieces that are left, so that none has to vanish for another.
    const need = this.risers.reduce((sum, r) => sum + lostBy(r, endOf(r)) - lostBy(r, now - dt), 0);
    const share = Math.min(1, (MOST - this.pieces.live.length) / need);
    for (const r of this.risers) {
      this.pose(r, now, share * (lostBy(r, now) - lostBy(r, now - dt)));
      this.stirUp(c, r, now, dt);
    }
    this.fresh.end();
    this.icons.set(this.signs);
  }

  /** Draws a rising or falling building as it is at `now`, with its lot, its scaffold and what sits on it. */
  private pose(r: Riser, now: number, loss: number): void {
    const { key, instance, size, grown, plinth, reach, tops, fall = STAYS } = r;
    const { x, z } = instance;
    const { heavy } = fall;
    const { t, past, down } = progress(r, now);
    const y = instance.y - plinth * down;
    // Rises with confidence, goes a touch too far and settles.
    const left = 1 - t ** 1.35;
    const up = (1 - 1.6 * left ** 3 + 0.6 * left ** 2) * (1 - down);
    // A tower at the edge of the map would show below it, so it goes less deep and starts a little squeezed.
    const depth = y + 0.7 + 0.7 * (Math.min(x, z, SIZE - x, SIZE - z) - size / 2);
    // The storeys of a collapsing one are crushed on the way, and it tips over. Broad ones hardly do.
    const frail = heavy ? Math.min(1, reach / size) : 0;
    const sunk = MathUtils.clamp(reach * (1 - up - 0.25 * frail * down), 0, depth);
    const tall = up + sunk / reach;
    // It leaves bare soil, which breaks up in the end.
    const clear = MathUtils.clamp((past - 0.55) / 0.45, 0, 1);
    const soil = Math.max(grown ? 1 - Math.min(1, up) ** 4 : 0, 1 - (1 - down) ** 4) + clear;
    // It also breaks open, shudders and goes dark.
    const broken = MathUtils.clamp(1.56 * frail * past - 0.12, 0, 1);
    const tip = heavy && past > 0 ? 0.26 * frail * past + 0.012 * Math.sin(now * 50) * (1 - down) : 0;
    const lean = [tip * Math.cos(instance.seed * 40), tip * Math.sin(instance.seed * 40)] as const;
    const powered = instance.powered * (heavy ? Math.max(0, 1 - 4 * past) : 1);
    // The lot ends up a hair lower, below that of whatever is built there next.
    const lot = y - 0.02 * past;
    if (past < 1) this.fresh.add(key, { ...instance, y: lot, sunk: sunk / tall, tall, soil, lean, powered, broken });
    if (fall !== STAYS && past < 1 && plinth) this.fresh.add("plinth", { ...instance, y, turn: 0 });
    // Pieces break off where it is by now. RISE in building-material.ts moves it in the same way.
    const place = (p: Vector3) => {
      p.applyAxisAngle(this.camera.camera.up, instance.turn);
      p.y = tall * (p.y - tall * (lean[0] * p.x + lean[1] * p.z)) - sunk;
      return p.set(x + p.x + lean[0] * p.y, lot + p.y, z + p.z + lean[1] * p.y);
    };
    const tips = new Vector3(4 * lean[0], 0, 4 * lean[1]);
    for (let i = loss && Math.random(); i < loss && this.pieces.live.length < MOST; i++)
      for (let k = 0; k < 40 && !this.pieces.breakOff(now, key, instance, heavy, tips, place); k++);
    for (const { it, height, least } of tops) {
      it.y = y + Math.max(least, height * tall - sunk);
      // The blades of a rotor are not crushed, so they go deeper than the mast.
      if (past > 0) it.y -= (1 - tall) * (reach - height);
      if (past > 0) [it.x, it.z] = [x + lean[0] * (it.y - y), z + lean[1] * (it.y - y)];
    }
    if (grown && t < 1 && past < 1) {
      const site = `site:${size}`;
      // It sinks fast at first, so that a low roof is soon free. A hair lower, or its soil would fight with the new lot.
      const gone = (1 - (1 - t) ** 1.6 * (1 - down)) * (modelFor(site).height + 0.1);
      this.fresh.add(site, { ...instance, abandoned: 0, y: lot - 0.01, sunk: gone, soil: 1 + clear });
    }
  }

  /** Raises a little dust at the foot of a rising building, or as much as comes down. Many at once share the slots. */
  private stirUp(c: City, r: Riser, now: number, dt: number): void {
    const { instance, size, plinth, time, fall = STAYS } = r;
    const { x, z } = instance;
    const { heavy } = fall;
    const { t, past, down } = progress(r, now);
    const y = instance.y - plinth * down;
    const before = descent(Math.max(0, now - dt - fall.at) / fall.time, heavy);
    const most = Math.min(size * (heavy ? 12 + 12 * size : 20), 900 / this.risers.length);
    let puffs = (down - before + (past > 0 && before === 0 ? 0.15 : 0)) * most;
    if (t > 0 && t < 0.6 && past === 0) puffs = dt * size * Math.min(16 / time, 400 / this.risers.length);
    const push = past > 0 ? (heavy ? 3.6 : 2.4) / Math.sqrt(size) : 0;
    const power = past > 0 ? (heavy ? 0.8 : 0.6) * size ** 0.7 : 1;
    for (let i = Math.random(); i < puffs; i++) {
      const angle = Math.random() * 2 * Math.PI;
      const far = size * (0.3 + 0.2 * Math.random());
      // Around a rising one, and from all over the lot of a falling one.
      const any = () => size * (Math.random() - 0.5);
      const [dx, dz] = push ? [any(), any()] : [far * Math.cos(angle), far * Math.sin(angle)];
      const tile = tileAt(Math.floor(x + dx), Math.floor(z + dz));
      // A dam stands in its stream, and comes down in dust all the same.
      if ((c.stream[tile] && !push) || isWet(c.height, xOf(tile), yOf(tile))) continue;
      this.particles.emit(push ? "burst" : "grit", x + dx, y + 0.1, z + dz, power, [dx * push, dz * push]);
    }
  }

  /** Lets the buildings fall that have left the city since the last sync. */
  private fell(c: City): void {
    const now = this.shared.uTime.value;
    // One that makes way for a new site is gone at once, or it would show between the storeys of the scaffold.
    const free = (r: Riser) => ![...tilesOf(r)].some((t) => c.building[t]);
    this.risers = this.risers.filter((r) => r.fall && now < endOf(r) && free(r));
    // Only the shock itself. What burns down later goes at once.
    const quake = c.emergency?.kind === "earthquake" && c.emergency.tick < 3 ? c.emergency : null;
    let first: { x: number; y: number } | null = null;
    for (const [b, r] of this.standing) {
      if (c.buildings[b.id] === b || !free(r)) continue;
      const heavy = c.rubble[tileAt(b.x, b.y)] === 1;
      const { x, z } = r.instance;
      const vary = hash2(b.x, b.y, 9);
      first ??= { x, y: z };
      // Never in lockstep: they follow the shock of an earthquake, or the first one that goes.
      const shock = heavy ? quake : null;
      const far = Math.hypot(x - (shock ?? first).x, z - (shock ?? first).y);
      const wait = shock ? far / 18 + 0.2 * vary : far > 0 ? Math.min(0.3, 0.04 * far) + 0.2 * vary : 0;
      const time = heavy ? 0.9 + 0.25 * r.size : 0.6 + 0.1 * r.size;
      this.risers.push({ ...r, fall: { at: now + wait, time, heavy } });
      this.particles.release(x, z, r.size);
    }
    this.standing.clear();
    // Their rotors go down with them.
    this.turbines = this.turbines.filter((w) => this.risers.some((r) => r.tops.some((o) => o.it === w)));
  }

  /** Smooths the distance to open water over three tiles. */
  private paintShore(c: City): void {
    const shore = bytesOf(this.tiles.shore);
    const reach = 3;
    for (let t = 0; t < TILES; t++) {
      let near = 0;
      for (let y = Math.max(0, yOf(t) - reach); y <= Math.min(SIZE - 1, yOf(t) + reach); y++) {
        for (let x = Math.max(0, xOf(t) - reach); x <= Math.min(SIZE - 1, xOf(t) + reach); x++) {
          if (isWet(c.height, x, y)) near = Math.max(near, 1 - Math.hypot(x - xOf(t), y - yOf(t)) / (reach + 0.5));
        }
      }
      shore[t] = Math.round(near * 255);
    }
    this.tiles.shore.needsUpdate = true;
  }

  private syncNetworks(c: City): void {
    for (let t = 0; t < TILES; t++) {
      const s = c.surface[t];
      this.maps.road[t] = s & ROAD ? surfaceLinks(c, t, ROAD) | PRESENT : 0;
      this.maps.rail[t] = s & RAIL ? surfaceLinks(c, t, RAIL) | PRESENT : 0;
      this.maps.highway[t] = s & HIGHWAY ? surfaceLinks(c, t, HIGHWAY) | PRESENT : 0;
      this.maps.ramp[t] = rampDirection(c, t) + 1;
      this.maps.subway[t] = c.under[t] & SUBWAY ? plainLinks(c.under, t, SUBWAY) | PRESENT : 0;
      this.deck[t] = s & BRIDGE ? bridgeHeight(c, t) * STEP + (s & HIGHWAY ? 0 : CAMBER) : Number.NaN;
    }
  }

  private syncGround(): void {
    const c = this.city;
    if (!c) return;
    const net = bytesOf(this.tiles.net);
    const info = bytesOf(this.tiles.ground);
    const now = this.shared.uTime.value;
    const covered = new Set(this.risers.filter((r) => now < rubbleAt(r)).flatMap((r) => [...tilesOf(r)]));
    for (let t = 0; t < TILES; t++) {
      const bridge = (c.surface[t] & BRIDGE) !== 0;
      net[t * 4] = bridge ? 0 : this.maps.road[t];
      net[t * 4 + 1] = bridge ? 0 : this.maps.rail[t];
      net[t * 4 + 3] = this.maps.highway[t];
      let flags = 0;
      if (c.rubble[t] && !covered.has(t)) flags |= GroundFlag.rubble;
      if (c.building[t]) flags |= GroundFlag.built;
      if (bridge) flags |= GroundFlag.bridge;
      if (c.water[t] !== 2) flags |= GroundFlag.pipeDry;
      if (c.flooded[t]) flags |= GroundFlag.flooded;
      info[t * 4] = c.zone[t];
      info[t * 4 + 1] = flags;
      info[t * 4 + 2] = c.under[t] & PIPE ? plainLinks(c.under, t, PIPE) | PRESENT : 0;
      info[t * 4 + 3] = this.maps.subway[t] ? this.maps.subway[t] | (c.loadSubway[t] > 0.05 ? IN_USE : 0) : 0;
    }
    for (const t of this.marks.tiles) info[t * 4 + 1] |= GroundFlag.highlight;
    for (const t of this.marks.refused) info[t * 4 + 1] |= GroundFlag.refused;
    if (this.power) paintOverlay(c, this.overlay, this.power, bytesOf(this.tiles.overlay));
    this.tiles.net.needsUpdate = true;
    this.tiles.ground.needsUpdate = true;
    this.tiles.overlay.needsUpdate = true;
  }

  /** Places a lamp on every second tile of normal roads. Post, head and pool of light all follow from this. */
  private syncLamps(c: City, out: Instances): void {
    const before = bytesOf(this.shared.tLamp.value).slice();
    const heads = bytesOf(this.shared.tLamp.value).fill(0);
    for (let t = 0; t < TILES; t++) {
      const tx = xOf(t);
      const ty = yOf(t);
      if ((c.surface[t] & ~LINE) !== ROAD || (tx + ty) % 2 === 0) continue;
      const links = this.maps.road[t] & 15;
      // The post takes a kerb without a side street, north or west if possible, because utility poles stand in the south
      // and east. On a crossing it takes the south-west corner. The kerb bulges a little opposite a side street.
      const d = [0, 3, 2, 1].find((d) => !(links & (1 << d))) ?? 0;
      let [ux, uz, shift]: number[] = [DX[d], DY[d], links === (15 ^ (1 << d)) ? 0.04 : 0];
      if (links === 15) [ux, uz, shift] = [-Math.SQRT1_2, Math.SQRT1_2, 0.2];
      // On a bend it stands at the outer kerb, off the middle, so that the pole in the corner does not hide the head.
      const bend = [N | E, E | S, S | W, W | N].includes(links);
      if (bend) [ux, uz, shift] = [(links & E ? -1 : 1) * (links & S ? 0.94 : 0.34), links & S ? -0.34 : 0.94, 0.5];
      const x = (bend ? (links & E) / E : 0.5) + ux * shift;
      const z = (bend ? (links & S) / S : 0.5) + uz * shift;
      const powered = this.power?.lit(t) ? 1 : 0;
      const order = Math.floor(256 * hash2(tx, ty, 8));
      const [hx, hz] = [x + 0.196 * ux, z + 0.196 * uz];
      const level = 8 * surfaceHeight(c.height, tx + hx, ty + hz) + 0.5;
      if (powered) heads.set([255 * hx, 255 * hz, order, level], t * 4);
      const at = { x: tx + x, y: surfaceHeight(c.height, tx + x, ty + z) * STEP, z: ty + z, turn: Math.atan2(ux, uz) };
      const tilt = slopeTilt(slopeDirection(c.height, tx, ty));
      out.add("streetlight", { ...at, tilt, tint: WHITE, seed: order / 255, powered, abandoned: 0, occupancy: 0 });
    }
    if (heads.some((n, i) => n !== before[i])) this.shared.tLamp.value.needsUpdate = true;
  }

  private syncBuildings(c: City): void {
    const out = this.buildings;
    out.begin();
    this.works.begin();
    this.chimneys = [];
    this.fell(c);
    const icons: { x: number; y: number; z: number; kind: IconKind }[] = [];
    this.fires.length = 0;
    const burning = new Set<number>();
    for (let t = 0; t < TILES; t++) {
      if (c.burning[t]) {
        if (c.building[t]) burning.add(c.building[t]);
        else {
          const x = xOf(t) + 0.5;
          const z = yOf(t) + 0.5;
          const y = surfaceHeight(c.height, x, z) * STEP + 0.28;
          this.fires.push({ x, y, z, radius: 0.36, tall: false });
          if (this.fires.length < 3 || (xOf(t) + yOf(t)) % 2 === 0) icons.push({ x, y: y + 1, z, kind: "fire" });
        }
      }
      if (c.surface[t]) this.addStructure(c, t, out);
      if (
        c.zone[t] &&
        !c.building[t] &&
        !c.burning[t] &&
        c.power[t] !== 2 &&
        c.founded &&
        (xOf(t) + yOf(t)) % 2 === 0
      ) {
        icons.push({
          x: xOf(t) + 0.5,
          y: surfaceHeight(c.height, xOf(t) + 0.5, yOf(t) + 0.5) * STEP + 0.25,
          z: yOf(t) + 0.5,
          kind: "power",
        });
      }
    }
    this.syncLamps(c, out);
    for (const b of activeBuildings(c)) this.addBuilding(c, b, out, icons, burning.has(b.id));
    this.flood.update(c.flooded, c.height);
    out.end();
    this.works.end();
    const crews = (c.emergency?.actors ?? []).filter((a) => a.kind === "fireCrew" || a.kind === "policeCrew");
    const posts = crews.map((a) => this.crewPost(c, a));
    for (const { x, y, z } of posts) icons.push({ x, y: y + 0.88, z, kind: "crew" });
    // The light bar sits at the front of a fire engine, see crewVehicle.
    const bars = posts.map(({ x, y, z, turn, tilt = [0, 0] }, i) => {
      const ahead = crews[i].kind === "fireCrew" ? 0.269 : -0.02;
      const [dx, dz] = [ahead * Math.cos(turn), -ahead * Math.sin(turn)];
      return { x: x + dx, y: y + 0.37 + tilt[0] * dx + tilt[1] * dz, z: z + dz };
    });
    this.crewLight.place(bars, (tile) => {
      const b = buildingAt(c, tile);
      return b ? highest(c.height, b.x, b.y) * STEP + modelFor(modelKey(b)).height : 0;
    });
    this.signs = icons;
    this.icons.set(icons);
  }

  /** Crews park on the nearest road, where the player can see them. */
  private crewPost(c: City, a: Actor): Pick<Instance, "x" | "y" | "z" | "turn" | "tilt"> {
    const road = nearestRoad(c, Math.floor(a.x), Math.floor(a.y), 1);
    const tile = road?.tile ?? tileAt(Math.floor(a.x), Math.floor(a.y));
    const x = xOf(tile) + 0.5;
    const z = yOf(tile) + 0.5;
    const links = this.maps.road[tile];
    const turn = links & (E | W) ? 0 : Math.PI / 2;
    const tilt = c.surface[tile] & BRIDGE ? undefined : slopeTilt(slopeDirection(c.height, xOf(tile), yOf(tile)));
    return { x, y: this.drivingHeight("road", tile, x, z), z, turn, tilt };
  }

  private addBuilding(
    c: City,
    b: Building,
    out: Instances,
    icons: { x: number; y: number; z: number; kind: IconKind }[],
    burning: boolean,
  ): void {
    const type = kindOf(b);
    const { size } = type;
    const x = b.x + size / 2;
    const z = b.y + size / 2;
    const waterfall = type.siting === "waterfall";
    const shore = type.siting === "shore";
    const base = shore ? SEA_LEVEL : waterfall ? lowest(c.height, b.x, b.y) + 0.5 : highest(c.height, b.x, b.y);
    const y = base * STEP;
    const quarter = waterfall ? -b.turn : shore ? 2 - b.turn : b.turn;
    // A plant that nobody uses stays dark, so that its lamp shows whether it is connected.
    const idle = type.powerOut > 0 && this.power?.at(tileAt(b.x, b.y))?.idle === true;
    const scheme = schemes[type.zone ? type.zone - 1 : 3];
    const capacity = type.people || type.jobs || 1;
    const instance: Instance = {
      x,
      y,
      z,
      turn: (quarter * Math.PI) / 2,
      tint: scheme[Math.floor(b.variant / 13) % scheme.length],
      seed: (b.variant % 97) / 97,
      powered: b.powered && !idle ? 1 : 0,
      // Burning buildings are sooty.
      abandoned: b.phase === Phase.abandoned ? 1 : burning ? 0.6 : 0,
      occupancy: type.zone || type.group === "arcology" ? 0.25 + 0.75 * (b.occupancy / capacity) : 0.8,
    };
    const sloped = size === 1 && !waterfall && !isFlat(c.height, b.x, b.y);
    const plinth = sloped ? y - lowest(c.height, b.x, b.y) * STEP : 0;
    if (plinth) out.add("plinth", { ...instance, turn: 0 });
    const site = b.phase === Phase.construction;
    const key = site ? `site:${size}` : modelKey(b);
    // What the player places had no site, and is there almost at once.
    const grown = b.ready > b.built;
    const now = this.shared.uTime.value;
    const last = this.born.get(b);
    let born = last?.ready === b.ready ? last.at : Infinity;
    if (site) born = Infinity;
    // The first one starts at once. Others that finish with it follow, never in step.
    else if (born === Infinity)
      born = now + (grown ? (0.25 * this.risers.filter((r) => r.born >= now).length) % 0.41 : 0);
    this.born.set(b, { at: born, ready: b.ready });
    const time = grown ? 0.95 + 0.2 * size : 0.5;
    const rises = !site && now < born + time;
    const tops: Riser["tops"] = [];
    const reach = type.key === "wind" ? 2.22 : modelFor(key).height + 0.02;
    const riser = { key, instance, size, grown, plinth, born: site ? -Infinity : born, time, reach, tops };
    this.standing.set(b, riser);
    if (rises) this.risers.push(riser);
    else out.add(key, instance);
    if (type.key === "wind" && !site) {
      const rotor = { x, y: y + 1.59, z, speed: 1.4 + instance.seed };
      this.turbines.push(rotor);
      tops.push({ it: rotor, height: 1.59, least: -9 });
    }
    if (burning) {
      // The simulation can ignite any corner of a building. Mark its roof just once.
      const roof = modelFor(key).roof;
      const cos = Math.cos(instance.turn),
        sin = Math.sin(instance.turn);
      const at = { x: x + roof.x * cos + roof.z * sin, z: z - roof.x * sin + roof.z * cos };
      const radius = Math.min(roof.radius, 0.32 * Math.sqrt(size));
      const fire = { ...at, y: y + roof.y - 0.05, radius, tall: roof.y > 1 };
      this.fires.push(fire);
      const badge = { ...at, y: y + roof.y + 0.98, kind: "fire" } as const;
      icons.push(badge);
      tops.push({ it: fire, height: roof.y - 0.05, least: 0 }, { it: badge, height: roof.y + 0.98, least: 0.98 });
      return;
    }
    // Smoke and warnings wait for the roof.
    if (site || rises) return;
    const lit = b.phase === Phase.active && b.powered;
    if (type.key === "coal") {
      for (const dx of [-1.1, -0.4, 0.3]) this.chimney(x, y + 2.65, z, dx, -1.5, instance.turn, "smoke", 1.7);
      this.chimney(x, y + 1.5, z, 1.25, -1.05, instance.turn, "steam", 1.6);
    } else if (type.key === "nuclear") {
      this.chimney(x, y + 2.1, z, -1.05, -1, instance.turn, "steam", 2);
      this.chimney(x, y + 2.1, z, 0.65, -1.15, instance.turn, "steam", 2);
    } else if (type.zone === 3 && type.dense && lit && b.occupancy > 0) {
      const s = size / 2;
      const v = shapeOf(type.key, b.variant);
      if (size === 1) this.chimney(x, y + 0.85, z, 0.36, -0.3, instance.turn, "smoke", 0.7);
      else if (v === 0) this.chimney(x, y + 1.15 * s, z, 0.78 * s, -0.7 * s, instance.turn, "smoke", 1.1);
      else this.chimney(x, y + 0.03 + 1.3 * s, z, 0.62 * s, -0.72 * s, instance.turn, "steam", 0.6);
    }
    if (b.phase !== Phase.active) return;
    const top = y + Math.min(2.4, modelFor(modelKey(b)).height) + 0.25;
    if (idle || (!b.powered && type.powerOut === 0 && (type.powerUse > 0 || type.zone || type.group === "arcology")))
      icons.push({ x, y: top, z, kind: "power" });
    else if (!b.watered && type.dense) icons.push({ x, y: top, z, kind: "water" });
  }

  private chimney(
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    turn: number,
    kind: "smoke" | "steam",
    size: number,
  ): void {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    // No two neighbours smoke quite alike.
    const vary = 0.82 + 0.36 * ((x * 0.37 + z * 0.61) % 1);
    this.chimneys.push({ x: x + dx * cos + dz * sin, y, z: z - dx * sin + dz * cos, kind, size: size * vary });
  }

  /** Bridges, highways, ramps, portals and power lines on one tile. */
  private addStructure(c: City, t: number, out: Instances): void {
    const s = c.surface[t];
    const tx = xOf(t);
    const ty = yOf(t);
    const x = tx + 0.5;
    const z = ty + 0.5;
    const plain = { turn: 0, tint: WHITE, seed: 0, powered: 0, abandoned: 0, occupancy: 0 };
    const ground = surfaceHeight(c.height, x, z) * STEP;
    const slope = slopeDirection(c.height, tx, ty);
    const tilt = slopeTilt(slope);
    if (s & BRIDGE) {
      const y = this.deck[t];
      const ew = (s & AXIS_EW) !== 0;
      const turn = ew ? 0 : Math.PI / 2;
      const foot = lowest(c.height, tx, ty) * STEP - 0.1;
      if (s & HIGHWAY) this.works.add(this.highwayModel(t), { ...plain, x, y, z });
      else this.works.add(`deck:${(s & RAIL ? 1 : 0) | (bridgeEnds(c, t) << 1)}`, { ...plain, x, y, z, turn });
      const top = s & HIGHWAY ? y + 0.24 : y - 0.08;
      if ((ew ? tx : ty) % 2 === 0)
        this.works.add("pier", { ...plain, x, y: foot, z, turn, tall: Math.max(0.05, top - foot) });
    } else if (s & HIGHWAY && !(s & TUNNEL)) {
      this.works.add(this.highwayModel(t), { ...plain, x, y: ground, z, tilt });
      if ((tx + ty) % 2 === 0 && !(s & (ROAD | RAIL)))
        this.works.add("pier", { ...plain, x, y: ground - 0.1, z, tall: 0.34 });
    }
    if (s & TUNNEL && slope) {
      // The portal model has the hill to the north.
      const d = Math.log2(slope);
      out.add("portal", {
        ...plain,
        x: x + DX[d] * 0.2,
        y: lowest(c.height, tx, ty) * STEP,
        z: z + DY[d] * 0.2,
        turn: (-d * Math.PI) / 2,
      });
    }
    const up = this.maps.ramp[t] - 1;
    if (up >= 0) {
      const turn = [Math.PI / 2, 0, -Math.PI / 2, Math.PI][up];
      this.works.add("slip", { ...plain, x, y: ground, z, turn, tilt, powered: this.power?.lit(t) ? 1 : 0 });
    }
    if (s & LINE) {
      if (this.spanOver(c, t)) return;
      const links = plainLinks(c.surface, t, LINE);
      const ew = links & (E | W);
      const corner = ew && links & (N | S);
      const y = this.lineFoot(c, t);
      const key = s & NETWORKS ? "bracket" : "pylon";
      const junction = corner || (s & NETWORKS && this.linksOf(t) & ~links);
      out.add(`${key}:${junction ? 1 : 0}`, { ...plain, x, y, z, turn: ew ? 0 : Math.PI / 2 });
      for (const d of [1, 2]) {
        let n = NEXT[t * 4 + d];
        if (n < 0 || !(c.surface[n] & LINE)) continue;
        const stretch = this.spanOver(c, n) ? 2 : 1;
        if (stretch === 2) n = NEXT[n * 4 + d];
        const rise = (this.lineFoot(c, n) - y) / stretch;
        out.add("wire", {
          ...plain,
          stretch,
          x,
          y: y + 0.71,
          z,
          turn: d === 1 ? 0 : -Math.PI / 2,
          tilt: d === 1 ? [rise, 0] : [0, rise],
        });
      }
    }
  }

  /** Skip alternate supports on straight streets. Keep a pole at bends, branches and changes of level. */
  private spanOver(c: City, t: number): boolean {
    if (!(c.surface[t] & ROAD) || c.surface[t] & (BRIDGE | HIGHWAY) || (xOf(t) + yOf(t)) % 2 === 0) return false;
    const links = plainLinks(c.surface, t, LINE);
    if (links !== (N | S) && links !== (E | W)) return false;
    const axis = links & E ? 1 : 0;
    const height = this.lineFoot(c, t);
    return this.lineFoot(c, NEXT[t * 4 + axis]) === height && this.lineFoot(c, NEXT[t * 4 + axis + 2]) === height;
  }

  private lineFoot(c: City, t: number): number {
    const x = xOf(t),
      z = yOf(t);
    if (c.surface[t] & (BRIDGE | HIGHWAY))
      return this.drivingHeight(c.surface[t] & HIGHWAY ? "highway" : "road", t, x + 0.5, z + 0.5);
    return isWet(c.height, x, z) ? WATER_Y : surfaceHeight(c.height, x + 0.5, z + 0.5) * STEP;
  }

  /** Model of a highway tile with its connections and the sides where ramps arrive. */
  private highwayModel(t: number): string {
    let ramps = 0;
    for (let d = 0; d < 4; d++) {
      const n = NEXT[t * 4 + d];
      if (n >= 0 && this.maps.ramp[n] - 1 === (d + 2) % 4) ramps |= 1 << d;
    }
    return `highway:${(this.maps.highway[t] & 15) | (ramps << 4)}`;
  }

  private linksOf(t: number): number {
    return (this.maps.road[t] | this.maps.rail[t] | this.maps.highway[t]) & 15;
  }

  private drivingHeight(net: Net, tile: number, x: number, y: number): number {
    const c = this.city;
    if (!c) return 0;
    if (net === "subway") return surfaceHeight(c.height, x, y) * STEP + 0.02;
    const deck = this.deck[tile];
    const base = Number.isNaN(deck) ? surfaceHeight(c.height, x, y) * STEP : deck;
    if (net === "highway") return base + DECK;
    if (Number.isNaN(deck)) return base;
    const along = c.surface[tile] & AXIS_EW ? x - xOf(tile) - 0.5 : yOf(tile) + 0.5 - y;
    return base - deckSag(along, bridgeEnds(c, tile));
  }

  /** Draws one frame. `hour` is the cosmetic time of day, `running` animates the city. `shower` is cosmetic too. */
  render(dt: number, hour: number, running: boolean, shower = DRY): void {
    const c = this.city;
    if (!c) return;
    const u = this.shared;
    u.uTime.value += dt;
    if (running) u.uWind.value += dt;
    const ease = 1 - Math.exp(-dt * 9);
    this.flat.towards(this.overlay !== "none" ? 1 : 0, dt);
    const under = this.under.towards(this.underground ? 1 : 0, dt);
    const plan = this.plan.towards(this.overlay !== "none" || this.underground ? 1 : 0, dt);
    this.change.towards(1, dt);
    this.camera.update(dt, c.height);
    u.uPixel.value = 1 / this.camera.zoom;
    u.uRain.value = shower.rain * (1 - plan);
    u.uWet.value = shower.wet * (1 - plan);
    const before = u.uSinceNoon.value;
    this.light.update(hour, shower.rain, this.camera, this.width, this.height);
    // Single windows switch only while no building lights up or goes dark. Both at once would make a lamp blink.
    // The hours are the calm ones of evening() in the building shader, less six seconds at either end.
    const now = u.uSinceNoon.value;
    const settled = now === before || (now > 8 && now < 9.2) || (now > 15.8 && now < 16.9);
    if (running && settled) u.uStir.value += dt;
    const mist = mistAt(hour) * (1 - 0.7 * shower.rain);
    // A little thinner where the whole map is in view.
    u.uMist.value = mist * (1 - plan) * (0.75 + 0.25 * Math.min(1, this.camera.zoom / 25));
    if (u.uMist.value > 0 && this.newLand) {
      paintMist(u.tMist.value, c.height, c.stream);
      this.newLand = false;
    }
    // Clouds stay through dusk, while the sun is still strong. In the morning they show when the mist goes.
    this.clouds += (1 - nightAt(hour) ** 3 - this.clouds) * ease;
    u.uClouds.value = Math.max(shower.rain, this.clouds * Math.max(0, 1 - 2.2 * mist)) * (1 - plan);
    const surface = under < GONE;
    this.buildings.group.visible = surface;
    this.works.group.visible = surface;
    this.streams.mesh.visible = surface;
    this.flood.mesh.visible = surface;
    this.moving.group.visible = surface;
    // For the underground view the pressed city sinks in. Decks go with their traffic, high bridges at the very end.
    const sunk = under ** 8;
    this.buildings.group.position.y = -1.5 * sunk;
    for (const { group } of [this.works, this.moving]) group.position.y = -0.5 * under ** 3 - 6 * sunk ** 2;
    this.below.group.visible = under > 0.5;
    this.below.group.position.y = under - 1;
    // What no overlay shows sinks in as far as the pressed ones are high.
    this.trees.group.visible = plan < GONE;
    this.trees.group.position.y = -0.3 * plan - 0.5 * sunk;
    this.particles.points.visible = plan < 1;
    const details = this.camera.zoom > 24 && plan < GONE;
    for (const pool of [this.buildings, this.fresh, this.works]) pool.showProps(details, 0.2 * plan);
    this.trees.showProps(this.camera.zoom > 34);

    this.raise(c, dt);
    this.moving.begin();
    this.pieces.update(u.uTime.value, dt, this.particles, this.moving);
    this.animate(c, running ? dt : 0);
    this.ships.update(c, dt, running, this.particles);
    this.burn(dt);
    this.fireLight.update(dt, this.fires);
    this.crewLight.update(dt, this.camera.azimuth, this.camera.zoom * this.renderer.getPixelRatio());
    this.lampGlow.update(this.camera, this.width, this.height, this.renderer.getPixelRatio());
    this.camera.camera.getWorldDirection(this.away);
    this.particles.update(dt, running ? dt : 0, this.camera.zoom * this.renderer.getPixelRatio(), this.away);
    this.icons.update(this.camera.zoom, this.renderer.getPixelRatio());
    this.sight.update(this.camera.camera, this.light.shadowCamera, this.camera.zoom);
    this.buildings.look(this.sight);
    this.trees.look(this.sight);
    this.lighten();
    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera.camera);
  }

  /** Takes the lighter programs while nothing burns, rains or hangs in the air and no crew is out. */
  private lighten(): void {
    const { uFire, uCrew, uRain, uWet, uMist } = this.shared;
    const calm = [uFire, uCrew, uRain, uWet, uMist].every((u) => u.value === 0);
    if (calm === this.calm) return;
    const materials = new Set<Material>();
    this.scene.traverse((o) => {
      if (o instanceof Mesh && o.material instanceof MeshLambertMaterial) materials.add(o.material);
    });
    // At first both get ready, or the first shower or fire would make the game stutter.
    for (const now of this.calm === null ? [!calm, calm] : [calm]) {
      for (const m of materials) setCalm(m, now);
      if (this.calm === null) this.renderer.compile(this.scene, this.camera.camera);
    }
    this.calm = calm;
  }

  private animate(c: City, dt: number): void {
    const out = this.moving;
    const plain = { turn: 0, tint: WHITE, seed: 0, powered: 1, abandoned: 0, occupancy: 1 };
    this.below.begin();
    this.vehicles.advance(dt, out, this.below);
    this.below.end();
    this.spin += dt;
    const scale = 1 - this.shared.uUnderground.value;
    for (const { x, y, z, speed } of this.turbines)
      out.add("rotor", { ...plain, x, y: y - 1.59 * (1 - scale), z: z + 0.12, scale, roll: this.spin * speed });
    this.addPlane(c, out, scale);
    this.tornado.group.visible = false;
    this.shared.uTornado.value.set(-1, -1);
    const g = this.ghost && inMap(Math.floor(this.ghost.x), Math.floor(this.ghost.y)) ? this.ghost : null;
    const own = g && buildingAt(c, tileAt(Math.floor(g.x), Math.floor(g.y)));
    // No preview on top of the same building. It would hide the one that was just placed.
    const placed = own && kindOf(own).key === g.key && centreOf(own).x === g.x && centreOf(own).y === g.y;
    if (g && !placed) {
      out.add(`${g.key}:0`, {
        ...plain,
        x: g.x,
        y: Math.max(SEA_LEVEL, surfaceHeight(c.height, g.x, g.y)) * STEP + 0.03,
        z: g.y,
        tint: g.ok ? WHITE : [1, 0.4, 0.35],
        abandoned: g.ok ? 0 : 1,
      });
    }
    for (const a of c.emergency?.actors ?? []) {
      if (a.kind === "fireCrew" || a.kind === "policeCrew") {
        const post = this.crewPost(c, a);
        out.add(a.kind, { ...plain, ...post, seed: this.crewLight.turnOf(post, this.camera.azimuth) });
        continue;
      }
      // Emergency ticks are only seven frames per second. Ease between positions while running.
      const ease = this.roaming === a && dt > 0 ? 1 - Math.exp(-dt * 16) : 1;
      this.roaming = a;
      this.actorX += (a.x - this.actorX) * ease;
      this.actorZ += (a.y - this.actorZ) * ease;
      const x = this.actorX;
      const z = this.actorZ;
      const y = Math.max(WATER_Y, surfaceHeight(c.height, x, z) * STEP);
      if (a.kind === "tornado") {
        if (this.particles.points.visible) {
          this.tornado.group.visible = true;
          this.tornado.group.position.set(x, y, z);
          this.shared.uTornado.value.set(x, z);
          const wet = y === WATER_Y || c.stream[tileAt(Math.floor(x), Math.floor(z))];
          this.tornado.spray.value += ((wet ? 1 : 0) - this.tornado.spray.value) * ease;
        }
        continue;
      }
      this.addCrab(c, out, { ...plain, x, y, z, turn: Math.atan2(a.dx, a.dy) });
    }
    out.end();
    if (dt === 0) return;
    const p = this.particles;
    const budget = Math.min(1, 160 / Math.max(1, this.chimneys.length));
    // A steady beat per chimney keeps a plume in one piece.
    const beat = 4.4 * budget;
    this.chimneys.forEach((k, i) => {
      const phase = this.spin * beat + i * 0.618;
      if (Math.floor(phase) > Math.floor(phase - dt * beat)) p.emit(k.kind, k.x, k.y, k.z, k.size);
    });
  }

  private addCrab(c: City, out: Instances, at: Instance): void {
    const stride = this.spin * 7;
    const body = { ...at, y: at.y + 0.055 * Math.abs(Math.sin(stride)) };
    out.add("monster", body);
    for (const side of [0, 1]) {
      const sign = side ? 1 : -1;
      out.add(`crabClaw:${side}`, { ...body, roll: 0.11 * Math.sin(this.spin * 4) });
      // The middle leg swings with the opposite pair to keep three feet planted.
      for (let leg = -1; leg <= 1; leg++) {
        const phase = stride + (leg + side) * Math.PI;
        const angle = leg * 0.75 + 0.14 + 0.15 * Math.cos(phase);
        const turn = at.turn + side * Math.PI + sign * angle;
        const dx = Math.cos(turn);
        const dz = -Math.sin(turn);
        const ground = surfaceHeight(c.height, at.x + dx * 1.76, at.z + dz * 1.76) * STEP;
        const rise = (Math.max(ground, WATER_Y) - at.y) / 1.76;
        out.add("crabLeg", { ...at, turn, tilt: [dx * rise, dz * rise], roll: 0.14 * Math.max(0, Math.sin(phase)) });
      }
    }
  }

  /** Flames and smoke. They also burn while the game is paused, so that a paused fire can be found. */
  private burn(dt: number): void {
    // Keep a steady emission rate even if a frame spans several flames.
    const rate = dt * Math.min(28, 620 / Math.max(1, this.fires.length));
    for (const site of this.fires) {
      for (let i = Math.random(); i < rate; i++) {
        const x = site.x + (Math.random() * 2 - 1) * site.radius;
        const z = site.z + (Math.random() * 2 - 1) * site.radius;
        this.particles.emit("flame", x, site.y, z, 1.7 + Math.random() * 0.8);
        if (Math.random() < 0.22) this.particles.emit("soot", x, site.y + 0.47, z, 3.5);
      }
    }
  }

  /** One plane circles while the city has an airport. */
  private addPlane(c: City, out: Instances, scale: number): void {
    const airport = c.buildings.find((b) => b && kindOf(b).key === "airport" && b.powered);
    if (!airport) return;
    const a = this.spin * 0.12;
    const x = airport.x + 3 + Math.cos(a) * 22;
    const z = airport.y + 3 + Math.sin(a) * 17;
    out.add("plane", {
      scale,
      x,
      y: 9 + Math.sin(a * 2) * 1.2,
      z,
      turn: Math.atan2(Math.sin(a) * 22, -Math.cos(a) * 17),
      tint: WHITE,
      seed: 0,
      powered: 1,
      abandoned: 0,
      occupancy: 1,
    });
  }

  /** For roads, trees and the like. Falling buildings raise their own. */
  dust(x: number, y: number): void {
    const c = this.city;
    const under = (b: Building) => Math.min(x - b.x, y - b.y) >= 0 && Math.max(x - b.x, y - b.y) < kindOf(b).size;
    if (!c || [...this.standing.keys()].some(under)) return;
    const h = surfaceHeight(c.height, x + 0.5, y + 0.5) * STEP;
    for (let i = 0; i < 10; i++) this.particles.emit("dust", x + Math.random(), h + 0.05, y + Math.random(), 1.6);
  }

  stats(): { calls: number; triangles: number } {
    const { calls, triangles } = this.renderer.info.render;
    return { calls, triangles };
  }
}

function modelKey(b: Building): string {
  const type = kindOf(b);
  // Ports without their ships, which move.
  return `${type.key}:${type.zone ? shapeOf(type.key, b.variant) : type.siting === "shore" ? 2 : b.variant % 2}`;
}

function slopeTilt(slope: number): [number, number] {
  if (slope === E) return [STEP, 0];
  if (slope === W) return [-STEP, 0];
  if (slope === S) return [0, STEP];
  if (slope === N) return [0, -STEP];
  return [0, 0];
}

/** Which ends of a bridge tile lie on a bank: 1 in the west or south, 2 in the east or north. */
function bridgeEnds(c: City, tile: number): number {
  const [low, high] = c.surface[tile] & AXIS_EW ? [3, 1] : [2, 0];
  const onBank = (d: number) => c.surface[NEXT[tile * 4 + d]] !== c.surface[tile];
  return (onBank(low) ? 1 : 0) | (onBank(high) ? 2 : 0);
}

/** Level of the bank that a bridge starts from. */
function bridgeHeight(c: City, tile: number): number {
  const ew = (c.surface[tile] & AXIS_EW) !== 0;
  let t = tile;
  for (let i = 0; i < SIZE; i++) {
    const n = NEXT[t * 4 + (ew ? 3 : 0)];
    if (n < 0) break;
    // The shared edge belongs to the bank.
    if (c.surface[n] !== c.surface[tile])
      return c.height[ew ? vertexAt(xOf(n) + 1, yOf(n)) : vertexAt(xOf(n), yOf(n) + 1)];
    t = n;
  }
  return highest(c.height, xOf(tile), yOf(tile));
}
