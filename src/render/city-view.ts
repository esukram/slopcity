import { Color, PCFShadowMap, Scene, WebGLRenderer } from "three";
import { modelFor, shapeOf } from "../models/catalogue.ts";
import { SCHEMES } from "../models/palette.ts";
import {
  type Actor,
  activeBuildings,
  BRIDGE,
  type Building,
  buildingAt,
  type City,
  centreOf,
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
import { highest, isFlat, isWet, lowest, slopeDirection, surfaceHeight } from "../sim/terrain.ts";
import { nearestRoad } from "../sim/traffic.ts";
import { createBuildingMaterial } from "./building-material.ts";
import { CityCamera } from "./camera.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { Daylight } from "./daylight.ts";
import { Ground } from "./ground.ts";
import { type Instance, Instances } from "./instances.ts";
import { type OverlayKey, paintOverlay } from "./overlays.ts";
import { type IconKind, Icons, Particles } from "./particles.ts";
import { Streams } from "./streams.ts";
import { bytesOf, createTileTextures, GroundFlag, IN_USE, PRESENT } from "./tile-textures.ts";
import { createUniforms } from "./uniforms.ts";
import { type Net, type NetworkMaps, Vehicles } from "./vehicles.ts";
import { Flood, Water } from "./water.ts";

const WHITE = [1, 1, 1] as const;
/** Height of the highway deck above the ground. */
const DECK = 0.3;
const schemes = Object.values(SCHEMES).map((s) =>
  s.map((hex) => {
    const c = new Color(hex);
    return [c.r, c.g, c.b] as const;
  }),
);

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
  private readonly tiles = createTileTextures();
  private readonly ground: Ground;
  private readonly water: Water;
  private readonly streams: Streams;
  private readonly flood: Flood;
  private readonly light: Daylight;
  private readonly buildings: Instances;
  private readonly trees: Instances;
  private readonly moving: Instances;
  private readonly below: Instances;
  private readonly particles: Particles;
  private readonly icons: Icons;
  private readonly vehicles = new Vehicles();
  private readonly maps: NetworkMaps;
  private readonly deck = new Float32Array(TILES);
  private city: City | null = null;
  private chimneys: { x: number; y: number; z: number; kind: "smoke" | "steam"; size: number }[] = [];
  private turbines: { x: number; y: number; z: number; speed: number }[] = [];
  private fires: number[] = [];
  private marks: Marks = { tiles: [], refused: [] };
  private overlay: OverlayKey = "none";
  private underground = false;
  private width = 1;
  private height = 1;
  private spin = 0;
  /** Building shown at the pointer while placing it. */
  ghost: { key: string; x: number; y: number; size: number; ok: boolean } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    const material = createBuildingMaterial(this.shared);
    this.ground = new Ground(this.shared, this.tiles);
    this.water = new Water(this.shared, this.tiles.height);
    this.streams = new Streams(this.shared);
    this.flood = new Flood(this.shared, this.tiles);
    this.light = new Daylight(this.shared);
    this.buildings = new Instances(material, modelFor);
    this.trees = new Instances(material, modelFor);
    this.moving = new Instances(material, modelFor);
    this.below = new Instances(material, modelFor);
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
      this.trees.group,
      this.moving.group,
      this.below.group,
      this.particles.points,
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
    this.vehicles.update(this.maps);
    this.sync(true);
    this.camera.centreOn(SIZE / 2, SIZE / 2);
    this.camera.target.y = surfaceHeight(city.height, SIZE / 2, SIZE / 2) * STEP;
  }

  setMarks(marks: Marks): void {
    this.marks = marks;
    this.syncGround();
  }

  setMode(overlay: OverlayKey, underground: boolean): void {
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
    this.streams.update(c.height, c.stream);
    this.syncNetworks(c);
    this.syncGround();
    this.syncBuildings(c);
    if (withTrees) this.syncTrees(c);
    this.maps.loadRoad = c.loadRoad;
    this.maps.loadRail = c.loadRail;
    this.maps.loadHighway = c.loadHighway;
    this.maps.loadSubway = c.loadSubway;
    this.vehicles.update(this.maps);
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
      this.deck[t] = s & BRIDGE ? bridgeHeight(c, t) * STEP : Number.NaN;
    }
  }

  private syncGround(): void {
    const c = this.city;
    if (!c) return;
    const net = bytesOf(this.tiles.net);
    const info = bytesOf(this.tiles.ground);
    for (let t = 0; t < TILES; t++) {
      const bridge = (c.surface[t] & BRIDGE) !== 0;
      net[t * 4] = bridge ? 0 : this.maps.road[t];
      net[t * 4 + 1] = bridge ? 0 : this.maps.rail[t];
      net[t * 4 + 3] = this.maps.highway[t];
      let flags = 0;
      if (c.rubble[t]) flags |= GroundFlag.rubble;
      if (c.building[t]) flags |= GroundFlag.built;
      if (c.power[t] !== 1 && this.maps.road[t]) flags |= GroundFlag.lamps;
      if (c.water[t] !== 2) flags |= GroundFlag.pipeDry;
      if (c.flooded[t]) flags |= GroundFlag.flooded;
      info[t * 4] = c.zone[t];
      info[t * 4 + 1] = flags;
      info[t * 4 + 2] = c.under[t] & PIPE ? plainLinks(c.under, t, PIPE) | PRESENT : 0;
      info[t * 4 + 3] = this.maps.subway[t] ? this.maps.subway[t] | (c.loadSubway[t] > 0.05 ? IN_USE : 0) : 0;
    }
    for (const t of this.marks.tiles) info[t * 4 + 1] |= GroundFlag.highlight;
    for (const t of this.marks.refused) info[t * 4 + 1] |= GroundFlag.refused;
    paintOverlay(c, this.overlay, bytesOf(this.tiles.overlay));
    this.tiles.net.needsUpdate = true;
    this.tiles.ground.needsUpdate = true;
    this.tiles.overlay.needsUpdate = true;
  }

  private syncBuildings(c: City): void {
    const out = this.buildings;
    out.begin();
    this.chimneys = [];
    this.turbines = [];
    const icons: { x: number; y: number; z: number; kind: IconKind }[] = [];
    for (const b of activeBuildings(c)) this.addBuilding(c, b, out, icons);
    for (let t = 0; t < TILES; t++) {
      if (c.surface[t]) this.addStructure(c, t, out);
      if (c.zone[t] && !c.building[t] && c.power[t] !== 2 && c.founded && (xOf(t) + yOf(t)) % 2 === 0) {
        icons.push({
          x: xOf(t) + 0.5,
          y: surfaceHeight(c.height, xOf(t) + 0.5, yOf(t) + 0.5) * STEP + 0.25,
          z: yOf(t) + 0.5,
          kind: "power",
        });
      }
    }
    this.fires = [];
    for (let t = 0; t < TILES; t++) if (c.burning[t]) this.fires.push(t);
    this.flood.update(c.flooded, c.height);
    out.end();
    for (const { x, y, lift } of this.fireSites(c))
      icons.push({ x, y: surfaceHeight(c.height, x, y) * STEP + lift, z: y, kind: "fire" });
    for (const a of c.emergency?.actors ?? []) {
      if (a.kind !== "fireCrew" && a.kind !== "policeCrew") continue;
      const { x, y } = this.crewPost(c, a);
      icons.push({ x, y: surfaceHeight(c.height, x, y) * STEP + 0.75, z: y, kind: "crew" });
    }
    this.icons.set(icons);
  }

  /** Crews park on the nearest road, where the player can see them. */
  private crewPost(c: City, a: Actor): { x: number; y: number } {
    const road = nearestRoad(c, Math.floor(a.x), Math.floor(a.y), 1);
    return road ? { x: xOf(road.tile) + 0.5, y: yOf(road.tile) + 0.5 } : { x: a.x, y: a.y };
  }

  /** One place per burning building, and every other tile of a burning wood. */
  private fireSites(c: City): { x: number; y: number; lift: number }[] {
    const seen = new Set<number>();
    const sites: { x: number; y: number; lift: number }[] = [];
    for (const t of this.fires) {
      const b = buildingAt(c, t);
      if (!b) {
        if ((xOf(t) + yOf(t)) % 2 === 0 || this.fires.length < 3)
          sites.push({ x: xOf(t) + 0.5, y: yOf(t) + 0.5, lift: 0.9 });
      } else if (!seen.has(b.id)) {
        seen.add(b.id);
        sites.push({ ...centreOf(b), lift: Math.min(2.4, modelFor(modelKey(b)).height) + 0.4 });
      }
    }
    return sites;
  }

  private addBuilding(
    c: City,
    b: Building,
    out: Instances,
    icons: { x: number; y: number; z: number; kind: IconKind }[],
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
    const scheme = schemes[type.zone ? type.zone - 1 : 3];
    const capacity = type.people || type.jobs || 1;
    const instance: Instance = {
      x,
      y,
      z,
      turn: (quarter * Math.PI) / 2,
      tint: scheme[Math.floor(b.variant / 13) % scheme.length],
      seed: (b.variant % 97) / 97,
      powered: b.powered ? 1 : 0,
      // Burning buildings are sooty.
      abandoned: b.phase === Phase.abandoned ? 1 : c.burning[tileAt(b.x, b.y)] ? 0.6 : 0,
      occupancy: type.zone || type.group === "arcology" ? 0.25 + 0.75 * (b.occupancy / capacity) : 0.8,
    };
    if (size === 1 && !waterfall && !isFlat(c.height, b.x, b.y)) out.add("plinth", { ...instance, turn: 0 });
    if (b.phase === Phase.construction) {
      out.add(`site:${size}`, instance);
      return;
    }
    out.add(modelKey(b), instance);
    if (type.key === "wind") this.turbines.push({ x, y: y + 1.59, z, speed: 1.4 + instance.seed });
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
      else this.chimney(x, y + 1.35 * s, z, 0.62 * s, -0.72 * s, instance.turn, "steam", 0.6);
    }
    if (b.phase !== Phase.active) return;
    const top = y + Math.min(2.4, modelFor(modelKey(b)).height) + 0.25;
    if (!b.powered && type.powerOut === 0 && (type.powerUse > 0 || type.zone || type.group === "arcology"))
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
    this.chimneys.push({ x: x + dx * cos + dz * sin, y, z: z - dx * sin + dz * cos, kind, size });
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
      const ew = (this.linksOf(t) & (E | W)) !== 0;
      const turn = ew ? 0 : Math.PI / 2;
      const foot = lowest(c.height, tx, ty) * STEP - 0.1;
      if (s & HIGHWAY) out.add(this.highwayModel(t), { ...plain, x, y, z });
      else out.add(`deck:${s & RAIL ? 1 : 0}`, { ...plain, x, y, z, turn });
      const top = s & HIGHWAY ? y + 0.24 : y - 0.08;
      if ((ew ? tx : ty) % 2 === 0)
        out.add("pier", { ...plain, x, y: foot, z, turn, tall: Math.max(0.05, top - foot) });
    } else if (s & HIGHWAY && !(s & TUNNEL)) {
      out.add(this.highwayModel(t), { ...plain, x, y: ground, z, tilt });
      if ((tx + ty) % 2 === 0 && !(s & (ROAD | RAIL))) out.add("pier", { ...plain, x, y: ground - 0.1, z, tall: 0.34 });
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
    if (up >= 0)
      out.add("slip", { ...plain, x, y: ground, z, turn: [Math.PI / 2, 0, -Math.PI / 2, Math.PI][up], tilt });
    if (s & LINE) {
      const crossing = (s & NETWORKS) !== 0;
      const wet = isWet(c.height, tx, ty);
      const lift = s & HIGHWAY ? 0.36 : 0;
      const foot = wet ? WATER_Y : ground;
      if (!crossing) out.add("pylon", { ...plain, x, y: foot, z });
      for (const d of [1, 2]) {
        const n = NEXT[t * 4 + d];
        if (n < 0 || !(c.surface[n] & LINE)) continue;
        const nx = xOf(n) + 0.5;
        const nz = yOf(n) + 0.5;
        const nextFoot = isWet(c.height, xOf(n), yOf(n)) ? WATER_Y : surfaceHeight(c.height, nx, nz) * STEP;
        const nextLift = c.surface[n] & HIGHWAY ? 0.36 : 0;
        const rise = nextFoot + nextLift - foot - lift;
        out.add("wire", {
          ...plain,
          x,
          y: foot + lift + 0.71,
          z,
          turn: d === 1 ? 0 : -Math.PI / 2,
          tilt: d === 1 ? [rise, 0] : [0, rise],
        });
      }
    }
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
    return base + (net === "highway" ? DECK : 0);
  }

  private syncTrees(c: City): void {
    this.trees.begin();
    for (let t = 0; t < TILES; t++) {
      const x0 = xOf(t);
      const y0 = yOf(t);
      for (let i = 0; i < c.trees[t]; i++) {
        const x = x0 + 0.18 + 0.64 * hash2(t, i, 1);
        const z = y0 + 0.18 + 0.64 * hash2(t, i, 2);
        const pine = c.height[vertexAt(x0, y0)] > 13 || hash2(t, i, 3) > 0.72;
        const shade = 0.82 + 0.36 * hash2(t, i, 5);
        this.trees.add(`tree:${pine ? 2 : hash2(t, i, 4) > 0.5 ? 1 : 0}`, {
          x,
          y: surfaceHeight(c.height, x, z) * STEP,
          z,
          turn: hash2(t, i, 6) * 6,
          scale: 0.75 + 0.6 * hash2(t, i, 7),
          tint: [shade, shade, shade],
          seed: 0,
          powered: 0,
          abandoned: 0,
          occupancy: 0,
        });
      }
    }
    for (const stone of this.streams.stones) {
      this.trees.add("rock", {
        x: stone.x,
        y: surfaceHeight(c.height, stone.x, stone.z) * STEP,
        z: stone.z,
        turn: stone.turn,
        scale: stone.size,
        tint: WHITE,
        seed: 0,
        powered: 0,
        abandoned: 0,
        occupancy: 0,
      });
    }
    this.trees.end();
  }

  /** Draws one frame. `hour` is the cosmetic time of day, `running` animates the city. */
  render(dt: number, hour: number, running: boolean): void {
    const c = this.city;
    if (!c) return;
    const u = this.shared;
    u.uTime.value += dt;
    const ease = 1 - Math.exp(-dt * 9);
    u.uUnderground.value += ((this.underground ? 1 : 0) - u.uUnderground.value) * ease;
    u.uFlatten.value += ((this.overlay !== "none" ? 1 : 0) - u.uFlatten.value) * ease;
    this.camera.update(dt, c.height);
    u.uPixel.value = 1 / this.camera.zoom;
    this.light.update(this.overlay !== "none" || this.underground ? 12 : hour, this.camera, this.width, this.height);
    const surface = u.uUnderground.value < 0.5;
    this.buildings.group.visible = surface;
    this.streams.mesh.visible = surface;
    this.flood.mesh.visible = surface;
    this.trees.group.visible = surface && u.uFlatten.value < 0.5;
    this.moving.group.visible = surface;
    this.below.group.visible = !surface;
    this.particles.points.visible = surface && u.uFlatten.value < 0.5;
    this.buildings.showProps(this.camera.zoom > 24 && u.uFlatten.value < 0.5);

    this.animate(c, running ? dt : 0);
    this.burn(c, dt);
    this.particles.update(dt, this.camera.zoom * this.renderer.getPixelRatio());
    this.icons.update(this.camera.zoom, this.renderer.getPixelRatio());
    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera.camera);
  }

  private animate(c: City, dt: number): void {
    const out = this.moving;
    const plain = { turn: 0, tint: WHITE, seed: 0, powered: 1, abandoned: 0, occupancy: 1 };
    out.begin();
    this.below.begin();
    this.vehicles.advance(dt, out, this.below);
    this.below.end();
    this.spin += dt;
    for (const w of this.turbines)
      out.add("rotor", { ...plain, x: w.x, y: w.y, z: w.z + 0.12, seed: 0, turn: 0, roll: this.spin * w.speed });
    this.addPlane(c, out);
    if (this.ghost && inMap(Math.floor(this.ghost.x), Math.floor(this.ghost.y))) {
      const g = this.ghost;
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
        const at = this.crewPost(c, a);
        const y = surfaceHeight(c.height, at.x, at.y) * STEP;
        out.add(a.kind, { ...plain, x: at.x, y, z: at.y, turn: 0.6, scale: 1.5 });
        continue;
      }
      const y = surfaceHeight(c.height, a.x, a.y) * STEP;
      const turn = a.kind === "tornado" ? this.spin * 7 : a.kind === "monster" ? Math.atan2(a.dx, a.dy) : 0.6;
      const bob = a.kind === "monster" ? Math.abs(Math.sin(this.spin * 5)) * 0.12 : 0;
      out.add(a.kind, { ...plain, x: a.x, y: y + bob, z: a.y, turn });
      if (a.kind === "tornado" && Math.random() < 0.6)
        this.particles.emit("dust", a.x + (Math.random() - 0.5) * 1.2, y + 0.1, a.y + (Math.random() - 0.5) * 1.2, 2);
    }
    out.end();
    if (dt === 0) return;
    const p = this.particles;
    const budget = Math.min(1, 40 / Math.max(1, this.chimneys.length));
    for (const k of this.chimneys) if (Math.random() < dt * 2.6 * budget) p.emit(k.kind, k.x, k.y, k.z, k.size);
  }

  /** Flames and smoke. They also burn while the game is paused, so that a paused fire can be found. */
  private burn(c: City, dt: number): void {
    // The pool of particles is limited; large fires get fewer flames per tile.
    const rate = dt * 16 * Math.min(1, 45 / Math.max(1, this.fires.length));
    for (const t of this.fires) {
      if (Math.random() > rate) continue;
      const b = buildingAt(c, t);
      const x = xOf(t) + Math.random();
      const z = yOf(t) + Math.random();
      const top = b ? Math.min(1.6, modelFor(modelKey(b)).height) : 0.5;
      const y = highest(c.height, xOf(t), yOf(t)) * STEP + 0.1 + Math.random() * top;
      this.particles.emit("flame", x, y, z, 1.7);
      if (Math.random() < 0.3) this.particles.emit("smoke", x, y + 0.4, z, 3.4);
    }
  }

  /** One plane circles while the city has an airport. */
  private addPlane(c: City, out: Instances): void {
    const airport = c.buildings.find((b) => b && kindOf(b).key === "airport" && b.powered);
    if (!airport) return;
    const a = this.spin * 0.12;
    const x = airport.x + 3 + Math.cos(a) * 22;
    const z = airport.y + 3 + Math.sin(a) * 17;
    out.add("plane", {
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

  dust(x: number, y: number): void {
    const c = this.city;
    if (!c) return;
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
  return `${type.key}:${type.zone ? shapeOf(type.key, b.variant) : b.variant % 2}`;
}

function slopeTilt(slope: number): [number, number] {
  if (slope === E) return [STEP, 0];
  if (slope === W) return [-STEP, 0];
  if (slope === S) return [0, STEP];
  if (slope === N) return [0, -STEP];
  return [0, 0];
}

/** Deck height of a bridge: the level of the bank it starts from. */
function bridgeHeight(c: City, tile: number): number {
  const net = c.surface[tile] & NETWORKS;
  const mask = surfaceLinks(c, tile, net);
  const d = mask & W ? 3 : mask & N ? 0 : mask & E ? 1 : 2;
  let t = tile;
  for (let i = 0; i < SIZE; i++) {
    const n = NEXT[t * 4 + d];
    if (n < 0) break;
    if (!(c.surface[n] & BRIDGE)) {
      // The shared edge belongs to the bank.
      const x = xOf(n);
      const y = yOf(n);
      return d === 3 ? c.height[vertexAt(x + 1, y)] : d === 0 ? c.height[vertexAt(x, y + 1)] : c.height[vertexAt(x, y)];
    }
    t = n;
  }
  return highest(c.height, xOf(tile), yOf(tile));
}
