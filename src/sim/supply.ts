import {
  activeBuildings,
  type Building,
  buildingAt,
  type City,
  footprintOf,
  kindOf,
  LINE,
  Phase,
  PIPE,
} from "./city.ts";
import { inMap, NEXT, rectOf, TILES, tileAt, tilesIn, xOf, yOf } from "./grid.ts";
import { has } from "./ordinances.ts";
import { isWet } from "./terrain.ts";

export type Utility = "power" | "water";

export interface SupplyReport {
  supply: number;
  demand: number;
  /** Number of grids near or beyond their limit. Spare output on one grid does not help another. */
  tight: number;
  /** Connected consumers that get nothing. */
  cutOff: Building[];
  /** Buildings that need this utility and have no connection to a producer. */
  offGrid: Building[];
}

/** Power plants and consumers that share one connected network. */
export interface PowerGrid {
  supply: number;
  /** What the consumers ask for, including those that are cut off. */
  demand: number;
  plants: Building[];
  /** At least one consumer is cut off. */
  short: boolean;
  /** It reaches neither a consumer nor a zone where one could move in. */
  idle: boolean;
}

export interface PowerSurvey {
  grids: PowerGrid[];
  /** Whether a street lamp on this tile has power. */
  lit(tile: number): boolean;
  /** The grid that a tile belongs to. */
  at(tile: number): PowerGrid | undefined;
}

/** Share of its output from which a grid is close to its limit. */
export const TIGHT = 0.85;
/** Days after which a consumer returns even though the grid is nearly full. */
const PATIENCE = 30;
/** Sums of many small demands are not exact. */
const TOLERANCE = 1e-6;
const DAYS_TO_CONNECT = 10;
const LAMP_REACH = 3;
const PRIORITY: Partial<Record<string, number>> = { pump: 0, police: 1, fire: 1, hospital: 1 };

export function powerDemand(c: City, b: Building): number {
  if (b.phase !== Phase.active) return 0;
  const type = kindOf(b);
  const perHead = type.zone === 1 || type.group === "arcology" ? 0.02 : 0.04;
  const use = type.powerUse + (type.zone || type.group === "arcology" ? b.occupancy * perHead + 0.05 : 0);
  return type.powerOut > 0 ? 0 : use * (has(c, "saving") ? 0.88 : 1);
}

export function waterDemand(b: Building): number {
  if (b.phase !== Phase.active || kindOf(b).group === "water") return 0;
  return 0.05 + b.occupancy * (kindOf(b).zone === 1 ? 0.01 : 0.015);
}

export function powerOutput(c: City, b: Building): number {
  if (b.phase !== Phase.active) return 0;
  // Badly funded plants lose up to 40% of their output.
  return kindOf(b).powerOut * (0.6 + (0.4 * c.policy.funding.utilities) / 100);
}

/** Pumps need electricity and live from the water next to them. */
export function waterOutput(c: City, b: Building): number {
  const type = kindOf(b);
  if (type.waterOut === 0 || b.phase !== Phase.active) return 0;
  if (type.key !== "pump") return type.waterOut;
  if (!b.powered) return 0;
  let shore = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = b.x + dx;
      const y = b.y + dy;
      if (inMap(x, y) && (c.stream[tileAt(x, y)] || isWet(c.height, x, y))) shore++;
    }
  }
  return type.waterOut + Math.min(5, shore) * 20;
}

const component = new Int32Array(TILES);
const distance = new Int32Array(TILES);
const queue = new Int32Array(TILES);

/** Labels in `component` every network that has a producer, and adds up what the producers yield. */
function labelGrids(c: City, utility: Utility): { producers: Building[]; supply: number[] } {
  const isPower = utility === "power";
  const conducts = isPower
    ? (t: number) => (c.surface[t] & LINE) !== 0 || c.building[t] !== 0 || c.zone[t] !== 0
    : (t: number) => (c.under[t] & PIPE) !== 0 || c.building[t] !== 0;
  const output = (b: Building) => (isPower ? powerOutput(c, b) : waterOutput(c, b));
  component.fill(0);
  const producers = [...activeBuildings(c)].filter((b) => output(b) > 0);
  const supply = [0];
  for (const p of producers) {
    const start = tileAt(p.x, p.y);
    if (component[start] === 0) {
      supply.push(0);
      flood(start, supply.length - 1, conducts);
    }
    supply[component[start]] += output(p);
  }
  return { producers, supply };
}

/** The separate power grids as they are now. Reads the city and never changes it. */
export function surveyPower(c: City): PowerSurvey {
  const { producers, supply } = labelGrids(c, "power");
  const labels = component.slice();
  const grids = supply.map((s): PowerGrid => ({ supply: s, demand: 0, plants: [], short: false, idle: true }));
  for (const p of producers) grids[labels[tileAt(p.x, p.y)]].plants.push(p);
  for (const b of activeBuildings(c)) {
    const need = powerDemand(c, b);
    if (need === 0) continue;
    const grid = grids[labels[tileAt(b.x, b.y)]];
    grid.demand += need;
    grid.idle = false;
    if (!b.powered) grid.short = true;
  }
  for (let t = 0; t < TILES; t++) if (c.zone[t]) grids[labels[t]].idle = false;
  // Label 0 collects everything without a connection to a plant.
  const live = grids.some((g, i) => i > 0 && !g.idle);
  return {
    grids: grids.slice(1),
    lit: (t) => live && (hasLight(c, t) ?? true),
    at: (t) => (labels[t] ? grids[labels[t]] : undefined),
  };
}

/**
 * Roads carry no electricity, so a street lamp shares the fate of the nearest zone, consumer or power line, up to
 * `LAMP_REACH` tiles away. Undefined if there is none.
 */
function hasLight(c: City, t: number): boolean | undefined {
  const x = xOf(t);
  const y = yOf(t);
  for (let r = 1; r <= LAMP_REACH; r++) {
    let dark = false;
    for (const n of tilesIn(rectOf(x - r, y - r, x + r, y + r))) {
      if (!c.zone[n] && !(c.surface[n] & LINE) && !needsPower(c, n)) continue;
      if (c.power[n] === 2) return true;
      dark = true;
    }
    if (dark) return false;
  }
  return undefined;
}

function needsPower(c: City, t: number): boolean {
  const b = buildingAt(c, t);
  return b !== null && kindOf(b).powerUse > 0;
}

/** Share of its output that a grid needs. Above 1 it is overloaded. */
export const loadOf = (g: PowerGrid): number => g.demand / g.supply;

/** The grid closest to its limit, or furthest beyond it. */
export function busiest(grids: readonly PowerGrid[]): PowerGrid | undefined {
  return grids.reduce<PowerGrid | undefined>((top, g) => (top && loadOf(top) >= loadOf(g) ? top : g), undefined);
}

/**
 * Distributes one utility. Producers and consumers that share a connected network form a grid.
 * Demand counts whether or not it is currently met, so the outcome does not flip-flop.
 */
export function distribute(c: City, utility: Utility): SupplyReport {
  const isPower = utility === "power";
  const status = isPower ? c.power : c.water;
  const output = (b: Building) => (isPower ? powerOutput(c, b) : waterOutput(c, b));
  const demand = (b: Building) => (isPower ? powerDemand(c, b) : waterDemand(b));

  status.fill(0);
  const { producers, supply } = labelGrids(c, utility);
  const load = supply.map(() => 0);

  // Measure the distance of every tile to its nearest producer.
  distance.fill(-1);
  let tail = 0;
  for (const p of producers) {
    for (const t of footprintOf(p)) {
      distance[t] = 0;
      queue[tail++] = t;
    }
  }
  for (let head = 0; head < tail; head++) {
    const t = queue[head];
    for (let d = t * 4; d < t * 4 + 4; d++) {
      const n = NEXT[d];
      if (n < 0 || distance[n] >= 0 || component[n] === 0) continue;
      distance[n] = distance[t] + 1;
      queue[tail++] = n;
    }
  }

  const consumers: { b: Building; grid: number; need: number; rank: number; far: number }[] = [];
  const offGrid: Building[] = [];
  let total = 0;
  for (const b of activeBuildings(c)) {
    const need = demand(b);
    const grid = component[tileAt(b.x, b.y)];
    total += need;
    if (grid === 0) {
      setSupplied(b, isPower, output(b) > 0);
      if (need > 0 && missesSupply(c, b, isPower)) offGrid.push(b);
      continue;
    }
    if (need === 0) {
      setSupplied(b, isPower, true);
      continue;
    }
    load[grid] += need;
    let far = 1e9;
    for (const t of footprintOf(b)) far = Math.min(far, distance[t]);
    consumers.push({ b, grid, need, rank: PRIORITY[kindOf(b).key] ?? 2, far });
  }

  const cutOff: Building[] = [];
  const short = load.map((l, i) => l > supply[i] * 0.95 + TOLERANCE);
  const sorted = short.some((s, i) => s && i > 0)
    ? consumers.sort((a, b) => a.rank - b.rank || a.far - b.far || a.b.id - b.b.id)
    : consumers;
  const used = supply.map(() => 0);
  for (const { b, grid, need } of sorted) {
    used[grid] += need;
    const wait = isPower ? b.waitPower : b.waitWater;
    const on = isPower ? b.powered : b.watered;
    const fits = used[grid] <= supply[grid] + TOLERANCE;
    const stays = on ? fits : used[grid] <= supply[grid] * 0.95 + TOLERANCE || (fits && wait >= PATIENCE);
    setSupplied(b, isPower, stays);
    const waited = fits && !stays ? wait + 1 : 0;
    if (isPower) b.waitPower = waited;
    else b.waitWater = waited;
    if (!stays) cutOff.push(b);
  }

  for (let t = 0; t < TILES; t++) {
    const grid = component[t];
    if (grid) status[t] = load[grid] <= supply[grid] + TOLERANCE ? 2 : 1;
  }
  for (const { b } of consumers) {
    const on = isPower ? b.powered : b.watered;
    for (const t of footprintOf(b)) status[t] = on ? 2 : 1;
  }
  const tight = load.filter((l, i) => l > supply[i] * TIGHT).length;
  return { supply: supply.reduce((a, b) => a + b, 0), demand: total, tight, cutOff, offGrid };
}

/** A missing connection matters for occupied buildings, and for services after some days to lay the line. */
function missesSupply(c: City, b: Building, isPower: boolean): boolean {
  const type = kindOf(b);
  if (!isPower) return type.dense === true && b.occupancy > 0;
  return b.occupancy > 0 || (!type.zone && c.day > b.built + DAYS_TO_CONNECT);
}

function setSupplied(b: Building, isPower: boolean, on: boolean): void {
  if (isPower) b.powered = on;
  else b.watered = on;
}

function flood(start: number, label: number, conducts: (t: number) => boolean): void {
  let tail = 0;
  queue[tail++] = start;
  component[start] = label;
  for (let head = 0; head < tail; head++) {
    const t = queue[head];
    for (let d = t * 4; d < t * 4 + 4; d++) {
      const n = NEXT[d];
      if (n < 0 || component[n] !== 0 || !conducts(n)) continue;
      component[n] = label;
      queue[tail++] = n;
    }
  }
}
