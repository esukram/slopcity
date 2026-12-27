import { CATALOGUE, typeIndex, zonedKey } from "./catalogue.ts";
import {
  activeBuildings,
  type Building,
  buildingAt,
  type City,
  capacityOf,
  footprint,
  HIGHWAY,
  isDense,
  kindOf,
  NETWORKS,
  Phase,
  placeBuilding,
  RAIL,
  ROAD,
  removeBuilding,
  zoneKind,
} from "./city.ts";
import type { Emit } from "./events.ts";
import { clamp, inMap, SIZE, TILES, tileAt, vertexAt, xOf, yOf } from "./grid.ts";
import { has } from "./ordinances.ts";
import { random, randomInt } from "./rng.ts";
import { isFlat } from "./terrain.ts";
import { CAPACITY, nearestRoad, upkeepOf } from "./traffic.ts";

/** Share of the population that works in shops and in industry. */
const SHARE_C = 0.2;
const SHARE_I = 0.25;
/** At 0.5 every new resident would create a job for the next one and growth would never stop. */
const MAX_SHARES = 0.48;
const JOBS_PER_LINK = 50;

const share = (b: number): number => b / 255;

/** Counts people, jobs and averages. */
export function census(c: City): void {
  const s = c.stats;
  s.people = 0;
  s.jobsC = 0;
  s.jobsI = 0;
  s.trade = 0;
  let pollution = 0;
  let crime = 0;
  let value = 0;
  let weight = 0;
  for (const b of activeBuildings(c)) {
    const type = kindOf(b);
    if (type.group === "arcology") {
      s.people += b.occupancy;
      s.jobsC += Math.floor((type.jobs * b.occupancy) / type.people);
    } else if (type.zone === 1) s.people += b.occupancy;
    else if (type.zone === 2) s.jobsC += b.occupancy;
    else if (type.zone === 3) s.jobsI += b.occupancy;
    if (type.trade && b.powered && nearestRoad(c, b.x, b.y, type.size))
      s.trade += (type.trade * c.policy.funding.transit) / 100;
    if (type.zone || type.group === "arcology") {
      const t = tileAt(b.x, b.y);
      pollution += share(c.pollution[t]);
      crime += share(c.crime[t]);
      value += share(c.landValue[t]);
      weight++;
    }
  }
  s.pollution = weight ? pollution / weight : 0;
  s.crime = weight ? crime / weight : 0;
  s.landValue = weight ? value / weight : 0;
  s.links = countLinks(c);
  let used = 0;
  let load = 0;
  for (let t = 0; t < TILES; t++) {
    if (c.loadRoad[t] < 1) continue;
    used++;
    load += Math.min(1, c.loadRoad[t] / (CAPACITY[0] * upkeepOf(c)));
  }
  s.traffic = used ? load / used : 0;
}

/** Connections to neighbours: each side of the map counts once per kind of network. */
function countLinks(c: City): number {
  let mask = 0;
  for (let i = 0; i < SIZE; i++) {
    const edge = [tileAt(i, 0), tileAt(SIZE - 1, i), tileAt(i, SIZE - 1), tileAt(0, i)];
    edge.forEach((t, side) => {
      const s = c.surface[t];
      [ROAD, RAIL, HIGHWAY].forEach((bit, n) => {
        if (s & bit) mask |= 1 << (side * 3 + n);
      });
    });
  }
  let links = 0;
  for (; mask; mask &= mask - 1) links++;
  return links;
}

export const jobsOutside = (c: City): number => c.externalJobs + c.stats.links * JOBS_PER_LINK + c.stats.trade;

/** Open room for people, shop jobs and industrial jobs. Negative when there are too many. */
export function gaps(c: City): [number, number, number] {
  const { people: P, jobsC, jobsI } = c.stats;
  let shareC = SHARE_C + 0.02 * Math.max(0, c.education - 0.2) + (has(c, "ads") ? 0.005 : 0);
  let shareI = SHARE_I + (c.stats.trade > 0 ? 0.008 : 0) - (has(c, "cleanair") ? 0.005 : 0);
  const total = shareC + shareI;
  if (total > MAX_SHARES) {
    shareC *= MAX_SHARES / total;
    shareI *= MAX_SHARES / total;
  }
  return [2 * (jobsC + jobsI + jobsOutside(c)) - P, shareC * P - jobsC, shareI * P + 50 - jobsI];
}

export function updateDemand(c: City): void {
  const workers = Math.max(200, 0.5 * c.stats.people);
  const gap = gaps(c);
  const factor = [2, 4, 4];
  for (let z = 0; z < 3; z++) {
    const goal =
      clamp((factor[z] * gap[z]) / workers, -1, 1) -
      0.12 * (c.policy.tax[z] - 7) -
      (z === 0 && has(c, "parking") ? 0.04 : 0);
    c.demand[z] += 0.15 * (goal - c.demand[z]);
  }
}

/** Local quality -1..1 for a zone kind. Neutral ground is a little above zero. */
export function quality(c: City, tile: number, kind: number, trips: number): number {
  const value = share(c.landValue[tile]);
  const dirt = share(c.pollution[tile]);
  const crime = share(c.crime[tile]);
  const travel = (trips - 1) * 0.5;
  if (kind === 1) {
    const care =
      0.12 * share(c.coverHealth[tile]) + 0.12 * share(c.coverEducation[tile]) + 0.1 * share(c.coverLeisure[tile]);
    return clamp(0.15 + (value - 0.35) * 1.1 - dirt * 1.3 - crime * 0.8 + care + travel, -1, 1);
  }
  if (kind === 2) {
    const passing = Math.min(0.15, busiest(c, tile) / 600);
    return clamp(0.12 + (value - 0.35) * 0.9 - dirt * 0.5 - crime * 0.7 + passing + travel, -1, 1);
  }
  return clamp(0.25 - (value - 0.35) * 0.5 - crime * 0.35 + travel, -1, 1);
}

function busiest(c: City, tile: number): number {
  const road = nearestRoad(c, xOf(tile), yOf(tile), 1);
  return road ? c.loadRoad[road.tile] : 0;
}

export const scoreOf = (c: City, b: Building): number => {
  const type = kindOf(b);
  const kind = type.zone ?? 1;
  return 0.6 * c.demand[kind - 1] + 0.4 * quality(c, tileAt(b.x, b.y), kind, b.settled >= 3 ? b.trips : 1);
};

const isHome = (b: Building) => kindOf(b).zone === 1 || kindOf(b).group === "arcology";
const servesKind = (b: Building, kind: number) => (kind === 1 ? isHome(b) : kindOf(b).zone === kind);

/** People and firms move into finished buildings, limited by the open gap. */
export function moveIn(c: City, kind: number): void {
  const z = kind - 1;
  const quota = 0.25 * Math.max(0, gaps(c)[z]) * clamp(c.demand[z] / 0.4, 0, 1);
  let left = quota + c.carry[z];
  const open: { b: Building; rank: number }[] = [];
  for (const b of activeBuildings(c)) {
    if (b.phase !== Phase.active || !b.powered || !servesKind(b, kind) || b.occupancy >= capacityOf(kindOf(b)))
      continue;
    if (kindOf(b).dense && !b.watered) continue;
    const s = scoreOf(c, b);
    if (s > 0) open.push({ b, rank: s + random(c.rng) * 0.35 });
  }
  open.sort((p, q) => q.rank - p.rank || p.b.id - q.b.id);
  for (const { b } of open) {
    const capacity = capacityOf(kindOf(b));
    const n = Math.min(Math.floor(left), capacity - b.occupancy, Math.max(6, Math.ceil(capacity * 0.4)));
    if (n <= 0) break;
    b.occupancy += n;
    left -= n;
  }
  c.carry[z] = Math.min(left, quota);
}

/** Room in finished and unfinished buildings of a kind. */
function vacancy(c: City, kind: number): number {
  let n = 0;
  for (const b of activeBuildings(c))
    if (b.phase !== Phase.abandoned && servesKind(b, kind)) n += capacityOf(kindOf(b)) - b.occupancy;
  return n;
}

const BUILD_DAYS = [0, 18, 45, 80];

function startBuilding(c: City, key: string, x: number, y: number, emit: Emit): Building {
  emit({ type: "started", x, y });
  const type = typeIndex(key);
  const { size } = CATALOGUE[type];
  const road = nearestRoad(c, x, y, size);
  return placeBuilding(c, type, x, y, {
    phase: Phase.construction,
    ready: c.day + BUILD_DAYS[size] + randomInt(c.rng, 14 * size),
    variant: randomInt(c.rng, 4096),
    turn: road ? facing(x, y, size, road.tile) : randomInt(c.rng, 4),
  });
}

/** Quarter turns that point the front of a building (south in the model) at a tile. */
export function facing(x: number, y: number, size: number, tile: number): number {
  const dx = xOf(tile) + 0.5 - (x + size / 2);
  const dy = yOf(tile) + 0.5 - (y + size / 2);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
  return dy > 0 ? 0 : 2;
}

const hasWater = (c: City, t: number): boolean => {
  if (c.water[t] === 2) return true;
  const x = xOf(t);
  const y = yOf(t);
  return (
    (x > 0 && c.water[t - 1] === 2) ||
    (x < SIZE - 1 && c.water[t + 1] === 2) ||
    (y > 0 && c.water[t - SIZE] === 2) ||
    (y < SIZE - 1 && c.water[t + SIZE] === 2)
  );
};

/** Lots that could be built on now, best first. */
function openLots(c: City, kind: number): { tile: number; score: number }[] {
  const lots: { tile: number; score: number }[] = [];
  const pull = 0.6 * c.demand[kind - 1];
  for (let t = 0; t < TILES; t++) {
    if (zoneKind(c.zone[t]) !== kind || c.power[t] !== 2 || c.surface[t] & NETWORKS) continue;
    const b = buildingAt(c, t);
    if (b && (b.phase !== Phase.abandoned || tileAt(b.x, b.y) !== t)) continue;
    if (isDense(c.zone[t]) && !hasWater(c, t)) continue;
    const score = pull + 0.4 * quality(c, t, kind, 1);
    if (score <= 0.1) continue;
    if (!nearestRoad(c, xOf(t), yOf(t), 1)) continue;
    lots.push({ tile: t, score: score + random(c.rng) * 0.25 });
  }
  return lots.sort((p, q) => q.score - p.score || p.tile - q.tile);
}

/** Starts new buildings while there is more demand than empty room. Runs several times a month. */
export function construct(c: City, kind: number, emit: Emit): void {
  if (c.demand[kind - 1] <= 0) return;
  const gap = gaps(c)[kind - 1];
  let room = vacancy(c, kind);
  if (room >= gap) return;
  let starts = Math.ceil(gap / 45) + 1;
  for (const { tile, score } of openLots(c, kind)) {
    if (room >= gap || starts <= 0) break;
    const old = buildingAt(c, tile);
    if (old) {
      if (old.phase !== Phase.abandoned) continue;
      old.phase = Phase.construction;
      old.ready = c.day + 12 + randomInt(c.rng, 14);
      old.bad = 0;
      old.settled = 0;
      room += capacityOf(kindOf(old));
      starts--;
      continue;
    }
    if (c.building[tile] || c.stream[tile]) continue;
    const dense = isDense(c.zone[tile]);
    const size = dense ? largestBlock(c, tile, score) : 1;
    const [x, y] = size > 1 ? blockAt(c, tile, size, 0)! : [xOf(tile), yOf(tile)];
    room += capacityOf(kindOf(startBuilding(c, zonedKey(kind, dense, size), x, y, emit)));
    starts--;
  }
}

function largestBlock(c: City, tile: number, score: number): number {
  const roll = random(c.rng);
  if (c.stats.people > 2500 && score > 0.38 && roll < 0.45 && blockAt(c, tile, 3, 0)) return 3;
  if (c.stats.people > 700 && score > 0.25 && roll < 0.7 && blockAt(c, tile, 2, 0)) return 2;
  return 1;
}

/**
 * Finds a flat block of one zone that contains the tile. Buildings smaller than `absorb` tiles may
 * be replaced if they lie wholly inside.
 */
function blockAt(c: City, tile: number, size: number, absorb: number): [number, number] | null {
  const tx = xOf(tile);
  const ty = yOf(tile);
  for (let y = ty - size + 1; y <= ty; y++) {
    for (let x = tx - size + 1; x <= tx; x++) {
      if (inMap(x, y) && inMap(x + size - 1, y + size - 1) && blockFits(c, tile, x, y, size, absorb)) return [x, y];
    }
  }
  return null;
}

function blockFits(c: City, tile: number, x: number, y: number, size: number, absorb: number): boolean {
  const level = c.height[vertexAt(x, y)];
  for (const t of footprint(x, y, size)) {
    if (c.zone[t] !== c.zone[tile] || c.surface[t] || c.stream[t]) return false;
    if (!isFlat(c.height, xOf(t), yOf(t)) || c.height[vertexAt(xOf(t), yOf(t))] !== level) return false;
    const b = buildingAt(c, t);
    if (!b) continue;
    const s = kindOf(b).size;
    if (s >= absorb || b.phase === Phase.construction) return false;
    if (b.x < x || b.y < y || b.x + s > x + size || b.y + s > y + size) return false;
  }
  return true;
}

/** Full dense buildings make way for larger ones. Residents stay during the works. */
export function upgrade(c: City, kind: number, emit: Emit): void {
  if (c.demand[kind - 1] <= 0.05) return;
  const gap = gaps(c)[kind - 1];
  let room = vacancy(c, kind);
  let starts = 1 + Math.floor(c.stats.people / 6000);
  for (const b of [...activeBuildings(c)]) {
    if (starts <= 0 || room >= gap) return;
    const type = kindOf(b);
    if (c.buildings[b.id] !== b || type.zone !== kind || !type.dense || type.size >= 3 || b.phase !== Phase.active)
      continue;
    if (b.occupancy < capacityOf(type) * 0.9 || random(c.rng) > 0.12) continue;
    const size = type.size + 1;
    if (scoreOf(c, b) < (size === 3 ? 0.3 : 0.2) || c.stats.people < (size === 3 ? 2500 : 700)) continue;
    const at = blockAt(c, tileAt(b.x, b.y), size, size);
    if (!at) continue;
    let residents = 0;
    const replaced = new Set([...footprint(at[0], at[1], size)].map((t) => buildingAt(c, t)));
    for (const old of replaced) {
      if (!old) continue;
      residents += old.occupancy;
      room -= capacityOf(kindOf(old)) - old.occupancy;
      removeBuilding(c, old, false);
    }
    const next = startBuilding(c, zonedKey(kind, true, size), at[0], at[1], emit);
    next.occupancy = Math.min(residents, capacityOf(kindOf(next)));
    room += capacityOf(kindOf(next)) - next.occupancy;
    starts--;
  }
}

export function finishConstruction(c: City, emit: Emit): void {
  for (const b of activeBuildings(c)) {
    if (b.phase !== Phase.construction || c.day < b.ready) continue;
    b.phase = Phase.active;
    emit({ type: "grown", key: kindOf(b).key, x: b.x, y: b.y });
  }
}

/** Buildings under bad conditions lose people after three months and are abandoned after six. */
export function decline(c: City, emit: Emit): void {
  for (const b of activeBuildings(c)) {
    const type = kindOf(b);
    if ((!type.zone && type.group !== "arcology") || b.phase !== Phase.active) continue;
    if (b.occupancy > 0) b.settled++;
    const stranded = b.settled >= 3 && b.trips < 0.5;
    const dark = !b.powered;
    const bad = dark || stranded || (type.dense === true && !b.watered) || scoreOf(c, b) < 0;
    if (!bad) {
      b.bad = 0;
      continue;
    }
    b.bad++;
    if (b.bad >= 3) b.occupancy = Math.max(0, b.occupancy - Math.max(1, Math.ceil(b.occupancy * 0.05)));
    if (type.zone && b.bad >= 6 && random(c.rng) < (dark || stranded ? 0.35 : 0.08)) {
      b.phase = Phase.abandoned;
      b.occupancy = 0;
      b.settled = 0;
      emit({ type: "abandoned", key: type.key, x: b.x, y: b.y });
    }
  }
}

/** Trees slowly spread into free land next to existing groves, and rubble is overgrown. */
export function regrow(c: City): void {
  for (let i = 0; i < 40; i++) {
    const t = randomInt(c.rng, TILES);
    const x = xOf(t);
    const y = yOf(t);
    if (c.trees[t] === 0 || c.trees[t] > 2) continue;
    if (inMap(x + 1, y)) c.trees[t]++;
  }
}
