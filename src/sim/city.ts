import { type BuildingType, CATALOGUE, type Department } from "./catalogue.ts";
import type { Land } from "./generator.ts";
import { TILES, tileAt } from "./grid.ts";
import type { Rng } from "./rng.ts";

/** Bits of the `surface` layer. */
export const ROAD = 1;
export const RAIL = 2;
export const HIGHWAY = 4;
/** A road tile that connects to adjacent highway tiles. */
export const RAMP = 8;
export const LINE = 16;
export const BRIDGE = 32;
/** Bridge: it runs east-west. Crossing: the lower of the two network bits runs east-west. */
export const AXIS_EW = 64;
export const TUNNEL = 128;
export const NETWORKS = ROAD | RAIL | HIGHWAY;

/** Bits of the `under` layer. */
export const PIPE = 1;
export const SUBWAY = 2;

/** Zones: 0 none, 1..3 light R/C/I, 4..6 dense R/C/I. */
export const zoneKind = (zone: number): number => (zone === 0 ? 0 : ((zone - 1) % 3) + 1);
export const isDense = (zone: number): boolean => zone > 3;

export const DAYS_PER_MONTH = 25;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * 12;

export enum Phase {
  construction = 0,
  active = 1,
  abandoned = 2,
}

/** Why trips from a building failed, for the query card. */
export enum TripProblem {
  none = 0,
  noRoad = 1,
  tooFar = 2,
  full = 3,
  /** There is no shop or job in the whole city yet. */
  noGoal = 4,
}

export interface Building {
  id: number;
  type: number;
  x: number;
  y: number;
  variant: number;
  turn: number;
  /** Day it was started. */
  built: number;
  phase: Phase;
  /** Day construction ends. */
  ready: number;
  /** People or jobs currently in use. */
  occupancy: number;
  /** Consecutive bad months. */
  bad: number;
  /** Months since the first occupant arrived. */
  settled: number;
  powered: boolean;
  watered: boolean;
  /** Days a consumer has been cut off although there would be room for it. */
  waitPower: number;
  waitWater: number;
  /** Share of successful trips last month. */
  trips: number;
  problem: TripProblem;
  /** Stations: trips per month that start or end here, smoothed. */
  riders: number;
}

export interface Tunnel {
  net: number;
  a: number;
  b: number;
}

export interface Bond {
  principal: number;
  /** Percent per year. */
  rate: number;
  year: number;
}

export type LedgerKey = "taxR" | "taxC" | "taxI" | "ordinances" | "bonds" | "streets" | Department;
export type Ledger = Record<LedgerKey, number>;
export const emptyLedger = (): Ledger => ({
  taxR: 0,
  taxC: 0,
  taxI: 0,
  ordinances: 0,
  bonds: 0,
  streets: 0,
  police: 0,
  fire: 0,
  health: 0,
  education: 0,
  leisure: 0,
  transit: 0,
  utilities: 0,
});

export type DisasterKind = "fire" | "flood" | "tornado" | "earthquake" | "riot" | "monster";

/** A moving thing in an emergency: tornado, monster, or a dispatched crew. */
export interface Actor {
  kind: "tornado" | "monster" | "fireCrew" | "policeCrew";
  x: number;
  y: number;
  dx: number;
  dy: number;
  life: number;
}

export interface Emergency {
  kind: DisasterKind;
  tick: number;
  x: number;
  y: number;
  actors: Actor[];
  lost: number;
}

export interface Sign {
  x: number;
  y: number;
  text: string;
}

export interface Yearly {
  year: number;
  people: number;
  jobsC: number;
  jobsI: number;
  funds: number;
  pollution: number;
  crime: number;
  landValue: number;
  traffic: number;
  education: number;
  health: number;
}

export type Difficulty = "easy" | "medium" | "hard";

export interface Policy {
  /** Percent for R, C and I. */
  tax: [number, number, number];
  /** Percent per department. */
  funding: Record<Department | "streets", number>;
  ordinances: string[];
}

const defaultPolicy = (): Policy => ({
  tax: [7, 7, 7],
  funding: {
    police: 100,
    fire: 100,
    health: 100,
    education: 100,
    leisure: 100,
    transit: 100,
    utilities: 100,
    streets: 100,
  },
  ordinances: [],
});

/** The whole game state. Everything here is saved; nothing outside is needed to continue. */
export interface City {
  name: string;
  /** Tells cities with the same name apart, for example in the list of saves. */
  origin: string;
  difficulty: Difficulty;
  founded: boolean;
  startYear: number;
  day: number;
  /** Counts every simulation step including emergency ticks. */
  steps: number;
  /** Increases with every change made by the player. */
  revision: number;
  rng: Rng;

  height: Uint8Array;
  trees: Uint8Array;
  stream: Uint8Array;
  zone: Uint8Array;
  surface: Uint8Array;
  under: Uint8Array;
  building: Uint16Array;
  /** 0 none, 1 rubble. */
  rubble: Uint8Array;
  /** Remaining burn time per tile. */
  burning: Uint8Array;
  /** Remaining flood time per tile. */
  flooded: Uint8Array;

  /** Supply status per tile: 0 not connected, 1 connected but short, 2 supplied. */
  power: Uint8Array;
  water: Uint8Array;

  /** Smoothed monthly trips per tile. */
  loadRoad: Float32Array;
  loadRail: Float32Array;
  loadHighway: Float32Array;
  loadSubway: Float32Array;

  /** Fields 0..255. */
  pollution: Uint8Array;
  crime: Uint8Array;
  landValue: Uint8Array;
  coverPolice: Uint8Array;
  coverFire: Uint8Array;
  coverHealth: Uint8Array;
  coverEducation: Uint8Array;
  coverLeisure: Uint8Array;

  /** Index is the id; slot 0 is unused. */
  buildings: (Building | null)[];
  tunnels: Tunnel[];
  signs: Sign[];

  funds: number;
  /** Settings in force this month. Effects and accounts both use these. */
  policy: Policy;
  /** What the player has set. It comes into force at the start of the next month. */
  planned: Policy;
  bonds: Bond[];
  autoBudget: boolean;
  ledger: Ledger;
  lastLedger: Ledger;

  /** Demand for R, C and I, about -1..1. */
  demand: [number, number, number];
  /** Unused part of the monthly move-in quota. */
  carry: [number, number, number];
  externalJobs: number;
  /** City averages 0..1 that change slowly. */
  education: number;
  health: number;
  /** Months in a row with negative funds. */
  broke: number;
  rewardsPlaced: string[];
  rewardsAnnounced: string[];
  emergency: Emergency | null;
  disasters: boolean;
  /** Conditions that were already reported; `tight` counts the power grids near their limit. */
  alerts: { dark: boolean; tight: number; dry: boolean };
  history: Yearly[];
  stats: Stats;
}

/** Totals from the last monthly census. */
export interface Stats {
  people: number;
  jobsC: number;
  jobsI: number;
  powerSupply: number;
  powerDemand: number;
  waterSupply: number;
  waterDemand: number;
  /** Mean congestion 0..1 of used roads. */
  traffic: number;
  pollution: number;
  crime: number;
  landValue: number;
  links: number;
  trade: number;
  /** Buildings that need electricity and have no connection to a power plant. */
  offGrid: number;
}

export interface CityOptions {
  name: string;
  /** Unique per city; the simulation cannot make one up without breaking determinism. */
  origin?: string;
  difficulty: Difficulty;
  startYear: number;
  seed: number;
}

const layer = () => new Uint8Array(TILES);

export function createCity(o: CityOptions, land: Land): City {
  return {
    name: o.name,
    origin: o.origin ?? o.name,
    difficulty: o.difficulty,
    founded: false,
    startYear: o.startYear,
    day: 0,
    steps: 0,
    revision: 0,
    rng: { seed: (o.seed ^ 0x5bd1e995) >>> 0 },
    height: land.height.slice(),
    trees: land.trees.slice(),
    stream: land.stream.slice(),
    zone: layer(),
    surface: layer(),
    under: layer(),
    building: new Uint16Array(TILES),
    rubble: layer(),
    burning: layer(),
    flooded: layer(),
    power: layer(),
    water: layer(),
    loadRoad: new Float32Array(TILES),
    loadRail: new Float32Array(TILES),
    loadHighway: new Float32Array(TILES),
    loadSubway: new Float32Array(TILES),
    pollution: layer(),
    crime: layer(),
    landValue: new Uint8Array(TILES).fill(90),
    coverPolice: layer(),
    coverFire: layer(),
    coverHealth: layer(),
    coverEducation: layer(),
    coverLeisure: layer(),
    buildings: [null],
    tunnels: [],
    signs: [],
    funds: o.difficulty === "easy" ? 20000 : 10000,
    policy: defaultPolicy(),
    planned: defaultPolicy(),
    bonds: o.difficulty === "hard" ? [{ principal: 10000, rate: 6, year: o.startYear }] : [],
    autoBudget: false,
    ledger: emptyLedger(),
    lastLedger: emptyLedger(),
    demand: [1, 0.2, 1],
    carry: [0, 0, 0],
    externalJobs: 200,
    education: 0.2,
    health: 0.4,
    broke: 0,
    rewardsPlaced: [],
    rewardsAnnounced: [],
    emergency: null,
    disasters: true,
    alerts: { dark: false, tight: 0, dry: false },
    history: [],
    stats: {
      people: 0,
      jobsC: 0,
      jobsI: 0,
      powerSupply: 0,
      powerDemand: 0,
      waterSupply: 0,
      waterDemand: 0,
      traffic: 0,
      pollution: 0,
      crime: 0,
      landValue: 0,
      links: 0,
      trade: 0,
      offGrid: 0,
    },
  };
}

export const yearOf = (c: City): number => c.startYear + Math.floor(c.day / DAYS_PER_YEAR);
export const monthOf = (c: City): number => Math.floor(c.day / DAYS_PER_MONTH) % 12;
export const dayOfMonth = (c: City): number => c.day % DAYS_PER_MONTH;

export const kindOf = (b: Building): BuildingType => CATALOGUE[b.type];
export const capacityOf = (t: BuildingType): number => (t.zone === 1 || t.group === "arcology" ? t.people : t.jobs);

export function buildingAt(c: City, tile: number): Building | null {
  const id = c.building[tile];
  return id === 0 ? null : c.buildings[id];
}

export function* activeBuildings(c: City): Generator<Building> {
  for (const b of c.buildings) if (b) yield b;
}

export function* footprint(x: number, y: number, size: number): Generator<number> {
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) yield tileAt(x + dx, y + dy);
}

export const footprintOf = (b: Building): Generator<number> => footprint(b.x, b.y, kindOf(b).size);

export function placeBuilding(c: City, type: number, x: number, y: number, fields: Partial<Building> = {}): Building {
  let id = c.buildings.indexOf(null, 1);
  if (id < 0) id = c.buildings.length;
  const b: Building = {
    id,
    type,
    x,
    y,
    variant: 0,
    turn: 0,
    built: c.day,
    phase: Phase.active,
    ready: c.day,
    occupancy: 0,
    bad: 0,
    settled: 0,
    powered: false,
    watered: false,
    waitPower: 0,
    waitWater: 0,
    trips: 1,
    riders: 0,
    problem: TripProblem.none,
    ...fields,
  };
  c.buildings[id] = b;
  for (const t of footprint(x, y, CATALOGUE[type].size)) {
    c.building[t] = id;
    // Buildings pass electricity on, so a power line on the lot is no longer needed.
    c.surface[t] = 0;
    c.trees[t] = 0;
    c.rubble[t] = 0;
  }
  return b;
}

/** Removes a building, optionally leaving rubble. The zone below stays. */
export function removeBuilding(c: City, b: Building, rubble: boolean): void {
  for (const t of footprintOf(b)) {
    c.building[t] = 0;
    if (rubble) c.rubble[t] = 1;
  }
  c.buildings[b.id] = null;
}

export function centreOf(b: Building): { x: number; y: number } {
  const size = kindOf(b).size;
  return { x: b.x + size / 2, y: b.y + size / 2 };
}
