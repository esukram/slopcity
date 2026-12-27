import {
  activeBuildings,
  type Building,
  type City,
  footprintOf,
  HIGHWAY,
  kindOf,
  Phase,
  RAIL,
  RAMP,
  ROAD,
  SUBWAY,
  TripProblem,
} from "./city.ts";
import { DX, DY, inMap, SIZE, TILES, tileAt, xOf, yOf } from "./grid.ts";
import { plainLinks, surfaceLinks } from "./links.ts";

/**
 * Monthly trip assignment on a graph of (tile, mode) nodes. Each purpose is assigned in portions.
 * Congestion comes from this month's earlier portions, never from last month, so traffic cannot
 * swing back and forth between months.
 */

const MODES = 4;
const NODES = TILES * MODES;
enum Mode {
  road = 0,
  rail = 1,
  highway = 2,
  subway = 3,
}
const nodeAt = (tile: number, mode: Mode): number => tile + mode * TILES;

/** Costs are integers in tenths of a unit. */
const BASE = [10, 6, 5, 4] as const;
export const CAPACITY = [100, 300, 400, 300] as const;
/** Badly funded roads and rails carry down to 40% of their capacity. */
export const upkeepOf = (c: City): number => 0.4 + (0.6 * c.policy.funding.streets) / 100;
const LIMIT = 400;
const RAMP_COST = 10;
const STATION_COST = 20;
const WALK_COST = 5;
const ACCESS = 3;
const PORTIONS = 4;
const MAX_ROUNDS = 40;
const NEGLIGIBLE = 1e-6;

interface End {
  /** Pairs of node and access cost. */
  nodes: number[];
  /** Trips still to place, or room left. */
  amount: number;
}
interface Origin extends End {
  b: Building;
  total: number;
  done: number;
  /** Share of trips that use a car on roads. */
  cars: number;
  reached: boolean;
}

export interface Purpose {
  origins: Origin[];
  targets: End[];
}

export interface TripResult {
  generated: number;
  accepted: number;
  external: number;
  failed: number;
}

/** Static network for one run. */
export interface Graph {
  links: Uint8Array;
  /** Tunnels, ramps and stations: pairs of node and cost. */
  extra: Map<number, number[]>;
  /** Boarding node of the nearest station per tile, or -1. */
  stop: Int32Array;
  /** Walking distance to that station. */
  stopDistance: Uint8Array;
  busShare: Float32Array;
  present: number[];
  /** Working stations and the track nodes they serve. */
  stations: { b: Building; tracks: number[] }[];
  /** Share of the full capacity that the state of the networks allows. */
  upkeep: number;
}

export function buildGraph(c: City): Graph {
  const links = new Uint8Array(NODES);
  const present: number[] = [];
  for (let t = 0; t < TILES; t++) {
    const s = c.surface[t];
    if (s & ROAD) links[nodeAt(t, Mode.road)] = surfaceLinks(c, t, ROAD);
    if (s & RAIL) links[nodeAt(t, Mode.rail)] = surfaceLinks(c, t, RAIL);
    if (s & HIGHWAY) links[nodeAt(t, Mode.highway)] = surfaceLinks(c, t, HIGHWAY);
    if (c.under[t] & SUBWAY) links[nodeAt(t, Mode.subway)] = plainLinks(c.under, t, SUBWAY);
    if (s & ROAD) present.push(nodeAt(t, Mode.road));
    if (s & RAIL) present.push(nodeAt(t, Mode.rail));
    if (s & HIGHWAY) present.push(nodeAt(t, Mode.highway));
    if (c.under[t] & SUBWAY) present.push(nodeAt(t, Mode.subway));
  }

  const extra = new Map<number, number[]>();
  const stations: Graph["stations"] = [];
  const join = (a: number, b: number, cost: number) => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const list = extra.get(from);
      if (list) list.push(to, cost);
      else extra.set(from, [to, cost]);
    }
  };
  for (const tunnel of c.tunnels) {
    const mode = tunnel.net === ROAD ? Mode.road : tunnel.net === RAIL ? Mode.rail : Mode.highway;
    const length = Math.abs(xOf(tunnel.a) - xOf(tunnel.b)) + Math.abs(yOf(tunnel.a) - yOf(tunnel.b));
    join(nodeAt(tunnel.a, mode), nodeAt(tunnel.b, mode), length * BASE[mode]);
  }
  for (let t = 0; t < TILES; t++) {
    if (!(c.surface[t] & RAMP)) continue;
    for (const n of adjacent(t))
      if (c.surface[n] & HIGHWAY) join(nodeAt(t, Mode.road), nodeAt(n, Mode.highway), RAMP_COST);
  }

  const stop = new Int32Array(TILES).fill(-1);
  const stopDistance = new Uint8Array(TILES).fill(255);
  const busShare = new Float32Array(TILES);
  for (const b of activeBuildings(c)) {
    const type = kindOf(b);
    if (type.group !== "transit" || b.phase !== Phase.active || !b.powered) continue;
    if (type.key === "bus") {
      coverBus(busShare, b, c.policy.funding.transit / 100);
      continue;
    }
    const around = [...new Set([...footprintOf(b)].flatMap(adjacent))]
      .filter((t) => c.building[t] !== b.id)
      .sort((a, z) => a - z);
    const tracks =
      type.key === "metro"
        ? [nodeAt(tileAt(b.x, b.y), Mode.subway)]
        : around.filter((t) => c.surface[t] & RAIL).map((t) => nodeAt(t, Mode.rail));
    if (tracks.length === 0) continue;
    stations.push({ b, tracks });
    for (const t of around) if (c.surface[t] & ROAD) join(nodeAt(t, Mode.road), tracks[0], STATION_COST);
    for (let i = 1; i < tracks.length; i++) join(tracks[0], tracks[i], 1);
    for (let y = Math.max(0, b.y - ACCESS); y < Math.min(SIZE, b.y + type.size + ACCESS); y++) {
      for (let x = Math.max(0, b.x - ACCESS); x < Math.min(SIZE, b.x + type.size + ACCESS); x++) {
        const d = Math.max(b.x - x, 0, x - b.x - type.size + 1) + Math.max(b.y - y, 0, y - b.y - type.size + 1);
        const t = tileAt(x, y);
        // Equal distances go to the lower index, so the order of construction does not matter.
        if (d > ACCESS || d > stopDistance[t] || (d === stopDistance[t] && tracks[0] >= stop[t])) continue;
        stopDistance[t] = d;
        stop[t] = tracks[0];
      }
    }
  }
  return { links, extra, stop, stopDistance, busShare, present, stations, upkeep: upkeepOf(c) };
}

const adjacent = (t: number): number[] => {
  const out: number[] = [];
  for (let d = 0; d < 4; d++) {
    const x = xOf(t) + DX[d];
    const y = yOf(t) + DY[d];
    if (inMap(x, y)) out.push(tileAt(x, y));
  }
  return out;
};

const BUS_REACH = 12;
function coverBus(share: Float32Array, b: Building, funding: number): void {
  for (let y = Math.max(0, b.y - BUS_REACH); y < Math.min(SIZE, b.y + BUS_REACH + 2); y++) {
    for (let x = Math.max(0, b.x - BUS_REACH); x < Math.min(SIZE, b.x + BUS_REACH + 2); x++)
      share[tileAt(x, y)] = 0.4 * funding;
  }
}

/** Nearest road tile within reach of a footprint and its distance, or null. */
export function nearestRoad(c: City, x: number, y: number, size: number): { tile: number; distance: number } | null {
  let best = -1;
  let bestDistance = ACCESS + 1;
  for (let ty = Math.max(0, y - ACCESS); ty < Math.min(SIZE, y + size + ACCESS); ty++) {
    for (let tx = Math.max(0, x - ACCESS); tx < Math.min(SIZE, x + size + ACCESS); tx++) {
      if (!(c.surface[ty * SIZE + tx] & ROAD)) continue;
      const d = Math.max(x - tx, 0, tx - x - size + 1) + Math.max(y - ty, 0, ty - y - size + 1);
      if (d < bestDistance) {
        bestDistance = d;
        best = tileAt(tx, ty);
      }
    }
  }
  return best < 0 ? null : { tile: best, distance: bestDistance };
}

function accessOf(c: City, g: Graph, b: Building): number[] {
  const nodes: number[] = [];
  const size = kindOf(b).size;
  const road = nearestRoad(c, b.x, b.y, size);
  if (road) nodes.push(nodeAt(road.tile, Mode.road), WALK_COST * road.distance);
  let near = -1;
  for (const t of footprintOf(b)) {
    if (g.stop[t] < 0) continue;
    const closer = near < 0 || g.stopDistance[t] < g.stopDistance[near];
    if (closer || (g.stopDistance[t] === g.stopDistance[near] && g.stop[t] < g.stop[near])) near = t;
  }
  if (near >= 0) nodes.push(g.stop[near], STATION_COST);
  return nodes;
}

export function origin(c: City, g: Graph, b: Building, trips: number): Origin {
  return {
    b,
    nodes: accessOf(c, g, b),
    amount: 0,
    total: trips,
    done: 0,
    cars: 1 - g.busShare[tileAt(b.x, b.y)],
    reached: false,
  };
}

export function target(c: City, g: Graph, b: Building, room: number): End {
  return { nodes: accessOf(c, g, b), amount: room };
}

/** Where roads, rails and highways leave the map: one target per side and kind, sharing the given room. */
export function exits(g: Graph, room: number): End[] {
  const found = new Map<number, End>();
  for (const node of g.present) {
    const tile = node % TILES;
    const mode = Math.floor(node / TILES);
    if (mode === Mode.subway) continue;
    const x = xOf(tile);
    const y = yOf(tile);
    const side = y === 0 ? 0 : x === SIZE - 1 ? 1 : y === SIZE - 1 ? 2 : x === 0 ? 3 : -1;
    if (side < 0) continue;
    const key = side * MODES + mode;
    const end = found.get(key);
    if (end) end.nodes.push(node, 0);
    else found.set(key, { nodes: [node, 0], amount: 0 });
  }
  const ends = [...found.values()];
  for (const end of ends) end.amount = room / ends.length;
  return ends;
}

const cost = new Int32Array(NODES);
const dist = new Int32Array(NODES);
const flow = new Float64Array(NODES);
const cars = new Float64Array(NODES);
const success = new Float64Array(NODES);
/** Passengers getting on or off at each track node this month. */
const riders = new Float64Array(NODES);
const isTrack = (node: number): boolean => {
  const mode = Math.floor(node / TILES);
  return mode === Mode.rail || mode === Mode.subway;
};
const FAR = 1 << 28;

/**
 * Assigns all trips of one purpose and adds accepted trips to `load`. Origins keep how many trips
 * succeeded in `done`.
 */
export function assign(g: Graph, purpose: Purpose, load: Float64Array): void {
  const own = new Float64Array(NODES);
  const base = load.slice();
  for (let portion = 0; portion < PORTIONS; portion++) {
    for (const o of purpose.origins) o.amount += o.total / PORTIONS;
    for (const node of g.present) {
      const mode = Math.floor(node / TILES);
      const expected = base[node] + (portion === 0 ? 0 : (own[node] * PORTIONS) / portion);
      const r = Math.min(1.5, expected / (CAPACITY[mode] * g.upkeep));
      cost[node] = Math.round(BASE[mode] * (1 + 3 * r * r));
    }
    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (attachTargets(purpose.targets) === 0) break;
      search(g);
      if (!sendRound(g, purpose, own)) break;
    }
  }
  for (const node of g.present) load[node] = base[node] + own[node];
}

/** Entrances of targets with room, as a linked list per node. */
const firstSink = new Int32Array(NODES).fill(-1);
const sinks: { target: number; node: number; access: number; next: number }[] = [];
let sinkCount = 0;
/** Trips that reached each target in the current round, then the share that found room. */
let arrivals = new Float64Array(0);

function attachTargets(targets: readonly End[]): number {
  for (let i = 0; i < sinkCount; i++) firstSink[sinks[i].node] = -1;
  sinkCount = 0;
  if (arrivals.length < targets.length) arrivals = new Float64Array(targets.length * 2);
  arrivals.fill(0);
  targets.forEach((end, index) => {
    if (end.amount <= NEGLIGIBLE) return;
    for (let i = 0; i < end.nodes.length; i += 2) {
      const node = end.nodes[i];
      sinks[sinkCount] = { target: index, node, access: end.nodes[i + 1] + 1, next: firstSink[node] };
      firstSink[node] = sinkCount++;
    }
  });
  return sinkCount;
}

const buckets: number[][] = Array.from({ length: LIMIT + 1 }, () => []);
/** Nodes in order of distance after a search. */
const order = new Int32Array(NODES);
let reached = 0;

/** Dijkstra from all targets with room. */
function search(g: Graph): void {
  for (const node of g.present) dist[node] = FAR;
  for (const bucket of buckets) bucket.length = 0;
  reached = 0;
  for (let i = 0; i < sinkCount; i++) {
    const { node, access } = sinks[i];
    if (access >= dist[node]) continue;
    dist[node] = access;
    buckets[access].push(node);
  }
  const reach = (node: number, d: number) => {
    if (d >= dist[node] || d > LIMIT) return;
    dist[node] = d;
    buckets[d].push(node);
  };
  for (let d = 0; d <= LIMIT; d++) {
    const bucket = buckets[d];
    for (let i = 0; i < bucket.length; i++) {
      const v = bucket[i];
      if (dist[v] !== d) continue;
      order[reached++] = v;
      const tile = v % TILES;
      const shift = v - tile;
      const mask = g.links[v];
      // Moving from u to v costs what tile u costs.
      if (mask & 1) reach(tile - SIZE + shift, d + cost[tile - SIZE + shift]);
      if (mask & 2) reach(tile + 1 + shift, d + cost[tile + 1 + shift]);
      if (mask & 4) reach(tile + SIZE + shift, d + cost[tile + SIZE + shift]);
      if (mask & 8) reach(tile - 1 + shift, d + cost[tile - 1 + shift]);
      const extra = g.extra.get(v);
      if (extra) for (let k = 0; k < extra.length; k += 2) reach(extra[k], d + extra[k + 1] + cost[extra[k]]);
    }
  }
}

const STEP_OF = [-SIZE, 1, SIZE, -1] as const;

/** Next nodes on shortest paths from `u`. Costs are positive, so this never forms a cycle. */
function successors(g: Graph, u: number, out: number[]): void {
  out.length = 0;
  const rest = dist[u] - cost[u];
  const mask = g.links[u];
  for (let d = 0; d < 4; d++) if (mask & (1 << d) && dist[u + STEP_OF[d]] === rest) out.push(u + STEP_OF[d]);
  const extra = g.extra.get(u);
  if (extra) for (let k = 0; k < extra.length; k += 2) if (dist[extra[k]] === rest - extra[k + 1]) out.push(extra[k]);
}

/** Sends all waiting trips once. Returns false when nothing could be placed. */
function sendRound(g: Graph, p: Purpose, own: Float64Array): boolean {
  for (const node of g.present) {
    flow[node] = 0;
    cars[node] = 0;
    success[node] = 0;
  }
  const starts: { o: Origin; node: number }[] = [];
  for (const o of p.origins) {
    if (o.amount <= NEGLIGIBLE) continue;
    let node = -1;
    let best = LIMIT + 1;
    for (let i = 0; i < o.nodes.length; i += 2) {
      const d = dist[o.nodes[i]] + o.nodes[i + 1];
      if (d < best) {
        best = d;
        node = o.nodes[i];
      }
    }
    if (node < 0) continue;
    o.reached = true;
    flow[node] += o.amount;
    cars[node] += o.amount * o.cars;
    starts.push({ o, node });
  }
  if (starts.length === 0) return false;

  // Far to near: push trips along every shortest path, split evenly.
  const next: number[] = [];
  for (let i = reached - 1; i >= 0; i--) {
    const u = order[i];
    if (flow[u] === 0) continue;
    successors(g, u, next);
    let ways = next.length;
    for (let k = firstSink[u]; k >= 0; k = sinks[k].next) if (sinks[k].access === dist[u]) ways++;
    const trips = flow[u] / ways;
    for (const v of next) {
      flow[v] += trips;
      cars[v] += cars[u] / ways;
    }
    for (let k = firstSink[u]; k >= 0; k = sinks[k].next)
      if (sinks[k].access === dist[u]) arrivals[sinks[k].target] += trips;
  }

  p.targets.forEach((end, i) => {
    if (arrivals[i] === 0) return;
    const share = Math.min(1, end.amount / arrivals[i]);
    end.amount -= arrivals[i] * share;
    arrivals[i] = share;
  });

  // Near to far: tell every node which share of its trips found room.
  for (let i = 0; i < reached; i++) {
    const u = order[i];
    if (flow[u] === 0) continue;
    successors(g, u, next);
    let sum = 0;
    let ways = next.length;
    for (const v of next) sum += success[v];
    for (let k = firstSink[u]; k >= 0; k = sinks[k].next) {
      if (sinks[k].access !== dist[u]) continue;
      sum += arrivals[sinks[k].target];
      ways++;
    }
    success[u] = sum / ways;
    const each = flow[u] / ways;
    const onTrack = isTrack(u);
    for (const v of next) if (onTrack !== isTrack(v)) riders[onTrack ? u : v] += each * success[v];
    if (onTrack)
      for (let k = firstSink[u]; k >= 0; k = sinks[k].next)
        if (sinks[k].access === dist[u]) riders[u] += each * arrivals[sinks[k].target];
    own[u] += cars[u] * success[u];
  }
  let placed = 0;
  for (const { o, node } of starts) {
    const ok = o.amount * success[node];
    if (isTrack(node)) riders[node] += ok;
    o.done += ok;
    o.amount -= ok;
    placed += ok;
  }
  return placed > NEGLIGIBLE;
}

/** Workers who leave the building; arcologies employ some of their own residents. */
function commuters(b: Building): number {
  const type = kindOf(b);
  const inside = type.group === "arcology" ? (type.jobs * b.occupancy) / type.people : 0;
  return Math.max(1, 0.5 * b.occupancy - inside);
}

/** Runs the whole month: commuting, shopping and goods. */
export function runTraffic(c: City, jobsOutside: number): Record<"work" | "shop" | "goods", TripResult> {
  const g = buildGraph(c);
  const load = new Float64Array(NODES);
  riders.fill(0);
  const homes: Building[] = [];
  const shops: Building[] = [];
  const works: Building[] = [];
  const ports: Building[] = [];
  for (const b of activeBuildings(c)) {
    if (b.phase !== Phase.active) continue;
    const type = kindOf(b);
    if (type.group === "port") ports.push(b);
    if (b.occupancy <= 0) continue;
    if (type.zone === 1 || type.group === "arcology") homes.push(b);
    if (type.zone === 2) shops.push(b);
    if (type.zone === 3) works.push(b);
  }
  const jobs = [...shops, ...works];

  const neighbours = exits(g, jobsOutside / 10);
  const work: Purpose = {
    origins: homes.map((b) => origin(c, g, b, commuters(b) / 10)),
    targets: [...jobs.map((b) => target(c, g, b, b.occupancy / 10)), ...neighbours],
  };
  assign(g, work, load);
  // Commuters who reached the map edge have already used part of the jobs outside.
  const drivenOut = neighbours.reduce((n, end) => n - end.amount, neighbours.length > 0 ? jobsOutside / 10 : 0);
  const workResult = settle(work, jobsOutside / 10 - drivenOut);

  const shop: Purpose = {
    origins: homes.map((b) => origin(c, g, b, (0.2 * b.occupancy) / 10)),
    targets: shops.map((b) => target(c, g, b, (1.5 * b.occupancy) / 10)),
  };
  assign(g, shop, load);
  const shopResult = settle(shop, 0);

  homes.forEach((b, i) => {
    const w = work.origins[i];
    const s = shop.origins[i];
    b.trips = (w.done + s.done) / (w.total + s.total);
    b.problem =
      b.trips > 0.8 ? TripProblem.none : w.done / w.total < s.done / s.total ? problemOf(w, work) : problemOf(s, shop);
  });

  const goods: Purpose = {
    origins: works.map((b) => origin(c, g, b, b.occupancy / 10)),
    targets: [
      ...shops.map((b) => target(c, g, b, (1.5 * b.occupancy) / 10)),
      ...ports.map((b) => target(c, g, b, (kindOf(b).trade ?? 0) / 4)),
      ...exits(g, Number.POSITIVE_INFINITY),
    ],
  };
  assign(g, goods, load);
  // Whatever no shop or port takes is sold at the map edge.
  const goodsResult = settle(goods, Number.POSITIVE_INFINITY);
  for (const o of goods.origins) {
    o.b.trips = o.done / o.total;
    o.b.problem = o.b.trips > 0.8 ? TripProblem.none : problemOf(o, goods);
  }
  for (const b of shops) {
    b.trips = nearestRoad(c, b.x, b.y, kindOf(b).size) ? 1 : 0;
    b.problem = b.trips ? TripProblem.none : TripProblem.noRoad;
  }

  const counted = new Map(g.stations.map(({ b, tracks }) => [b.id, tracks.reduce((n, node) => n + riders[node], 0)]));
  for (const b of activeBuildings(c))
    if (kindOf(b).group === "transit") b.riders = 0.5 * b.riders + 0.5 * (counted.get(b.id) ?? 0);

  const layers = [c.loadRoad, c.loadRail, c.loadHighway, c.loadSubway];
  for (let mode = 0; mode < MODES; mode++) {
    for (let t = 0; t < TILES; t++) layers[mode][t] = 0.8 * layers[mode][t] + 0.2 * load[nodeAt(t, mode)];
  }
  return { work: workResult, shop: shopResult, goods: goodsResult };
}

/** Uses up external capacity for unserved trips and counts the result. */
export function settle(p: Purpose, external: number): TripResult {
  const r: TripResult = { generated: 0, accepted: 0, external: 0, failed: 0 };
  let waiting = 0;
  for (const o of p.origins) {
    r.generated += o.total;
    r.accepted += o.done;
    if (o.nodes.length > 0) waiting += o.total - o.done;
  }
  const share = waiting > 0 ? Math.min(1, external / waiting) : 0;
  for (const o of p.origins) {
    if (o.nodes.length > 0) {
      const out = (o.total - o.done) * share;
      o.done += out;
      r.external += out;
    }
    r.failed += o.total - o.done;
  }
  return r;
}

function problemOf(o: Origin, p: Purpose): TripProblem {
  if (o.nodes.length === 0) return TripProblem.noRoad;
  if (p.targets.length === 0) return TripProblem.noGoal;
  return o.reached ? TripProblem.full : TripProblem.tooFar;
}
