import { type Department, typeIndex, typeOf } from "./catalogue.ts";
import {
  AXIS_EW,
  BRIDGE,
  type Building,
  buildingAt,
  type City,
  type DisasterKind,
  footprint,
  footprintOf,
  HIGHWAY,
  kindOf,
  LINE,
  NETWORKS,
  Phase,
  PIPE,
  placeBuilding,
  RAIL,
  RAMP,
  ROAD,
  removeBuilding,
  SUBWAY,
  TUNNEL,
  type Tunnel,
  yearOf,
} from "./city.ts";
import { crewArea, dispatchCrew, startDisaster } from "./disasters.ts";
import type { Emit } from "./events.ts";
import {
  DX,
  DY,
  E,
  inMap,
  N,
  type Rect,
  rectOf,
  S,
  SEA_LEVEL,
  SIZE,
  tileAt,
  tilesIn,
  VSIZE,
  vertexAt,
  W,
  xOf,
  yOf,
} from "./grid.ts";
import { facing } from "./growth.ts";
import { openArms, surfaceLinks } from "./links.ts";
import { ORDINANCES } from "./ordinances.ts";
import { updateSupply } from "./step.ts";
import { graded, highest, isFlat, isWet, levelled, lowered, lowest, raised, slopeDirection } from "./terrain.ts";
import { nearestRoad } from "./traffic.ts";

export type NetKey = "road" | "rail" | "highway" | "line" | "pipe" | "subway";
interface Drag {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export type Command =
  | ({ type: "raise" | "lower" | "level" | "trees" | "stream" | "bulldoze" | "dig" } & Drag)
  | ({ type: "zone"; zone: number } & Drag)
  | ({ type: "line"; net: NetKey } & Drag)
  | { type: "ramp"; x: number; y: number }
  | { type: "tunnel"; net: "road" | "rail" | "highway"; x: number; y: number }
  | { type: "place"; key: string; x: number; y: number }
  | { type: "sign"; x: number; y: number; text: string }
  | { type: "tax"; zone: 0 | 1 | 2; rate: number }
  | { type: "fund"; department: Department | "streets"; percent: number }
  | { type: "ordinance"; key: string; on: boolean }
  | { type: "borrow" }
  | { type: "repay"; index: number }
  | { type: "dispatch"; crew: "fireCrew" | "policeCrew"; x: number; y: number }
  | { type: "disaster"; kind: DisasterKind }
  | { type: "settings"; autoBudget?: boolean; disasters?: boolean; name?: string }
  | { type: "found" };

/** Complete result of a command. Preview draws it; `apply` works it out again and commits it. */
export interface Plan {
  ok: boolean;
  reason?: string;
  cost: number;
  /** Every tile the command changes. */
  tiles: number[];
  /** Tiles that prevent it. */
  refused: number[];
  /** Heights after the command, if terrain moves. */
  heights?: Uint8Array;
  commit(emit: Emit): void;
}

export const COST = {
  vertex: 8,
  zoneLight: 5,
  zoneDense: 10,
  dezone: 1,
  tree: 3,
  stream: 40,
  bulldoze: 1,
  demolishTile: 5,
  bridgeFactor: 4,
  ramp: 25,
  tunnelTile: 150,
  neighbour: 1000,
  road: 10,
  rail: 15,
  highway: 60,
  line: 2,
  pipe: 3,
  subway: 60,
} as const;

const NET_BIT = { road: ROAD, rail: RAIL, highway: HIGHWAY } as const;
export const MAX_BONDS = 5;
export const BOND_SIZE = 10000;

const nothing = () => {};
const refuse = (reason: string, refused: number[] = [], tiles: number[] = [], cost = 0): Plan => ({
  ok: false,
  reason,
  cost,
  tiles,
  refused,
  commit: nothing,
});
const accept = (cost: number, tiles: number[], commit: (emit: Emit) => void, heights?: Uint8Array): Plan => ({
  ok: true,
  cost,
  tiles,
  refused: [],
  heights,
  commit,
});

/** Tiles strictly between the portals. */
export function tunnelInterior(t: Tunnel): number[] {
  const dx = Math.sign(xOf(t.b) - xOf(t.a));
  const dy = Math.sign(yOf(t.b) - yOf(t.a));
  const out: number[] = [];
  for (let x = xOf(t.a) + dx, y = yOf(t.a) + dy; tileAt(x, y) !== t.b; x += dx, y += dy) out.push(tileAt(x, y));
  return out;
}

interface TerrainCheck {
  touched: number[];
  refused: number[];
  cost: number;
}

/** Compares two height maps and decides whether everything standing on changed tiles stays legal. */
function checkTerrain(c: City, after: Uint8Array, own?: ReadonlySet<number>): TerrainCheck {
  const touched = new Set<number>();
  let steps = 0;
  for (let v = 0; v < after.length; v++) {
    if (after[v] === c.height[v]) continue;
    steps += Math.abs(after[v] - c.height[v]);
    const vx = v % VSIZE;
    const vy = (v - vx) / VSIZE;
    for (let y = vy - 1; y <= vy; y++) for (let x = vx - 1; x <= vx; x++) if (inMap(x, y)) touched.add(tileAt(x, y));
  }
  const refused = [...touched].filter((t) => !own?.has(t) && !staysLegal(c, after, t));
  if (touched.size > 0) {
    for (const tunnel of c.tunnels) {
      const base = lowest(c.height, xOf(tunnel.a), yOf(tunnel.a));
      for (const t of tunnelInterior(tunnel))
        if (touched.has(t) && lowest(after, xOf(t), yOf(t)) < base + 1) refused.push(t);
    }
  }
  return { touched: [...touched], refused, cost: steps * COST.vertex };
}

function staysLegal(c: City, after: Uint8Array, t: number): boolean {
  if (c.building[t]) return false;
  const s = c.surface[t];
  if (s === 0) return true;
  if (s & (BRIDGE | TUNNEL)) return false;
  const x = xOf(t);
  const y = yOf(t);
  if (isWet(after, x, y)) return false;
  const nets = s & NETWORKS;
  if (nets === 0 || isFlat(after, x, y)) return true;
  if (nets & (nets - 1)) return false;
  const slope = slopeDirection(after, x, y);
  if (slope === 0) return false;
  const across = slope & (N | S) ? E | W : N | S;
  return (surfaceLinks(c, t, nets) & across) === 0;
}

function commitTerrain(c: City, after: Uint8Array, touched: readonly number[]): void {
  c.height.set(after);
  for (const t of touched) {
    if (!isWet(after, xOf(t), yOf(t))) continue;
    c.zone[t] = 0;
    c.trees[t] = 0;
    c.rubble[t] = 0;
    c.stream[t] = 0;
  }
}

function planTerrain(c: City, after: Uint8Array): Plan {
  const check = checkTerrain(c, after);
  if (check.touched.length === 0) return refuse("Nothing to change here");
  if (check.refused.length > 0)
    return refuse("Something is built on this ground", check.refused, check.touched, check.cost);
  return accept(
    check.cost,
    check.touched,
    (emit) => {
      commitTerrain(c, after, check.touched);
      emit({ type: "terrain" });
    },
    after,
  );
}

/** Straight or L-shaped path; the longer leg comes first. */
export function pathOf(d: Drag): number[] {
  const path: number[] = [];
  let x = d.ax;
  let y = d.ay;
  path.push(tileAt(x, y));
  const alongX = Math.abs(d.bx - d.ax) >= Math.abs(d.by - d.ay);
  const legs = alongX ? ["x", "y"] : ["y", "x"];
  for (const leg of legs) {
    while (leg === "x" ? x !== d.bx : y !== d.by) {
      if (leg === "x") x += Math.sign(d.bx - x);
      else y += Math.sign(d.by - y);
      path.push(tileAt(x, y));
    }
  }
  return path;
}

function direction(from: number, to: number): number {
  const dx = xOf(to) - xOf(from);
  const dy = yOf(to) - yOf(from);
  return dx > 0 ? E : dx < 0 ? W : dy > 0 ? S : dy < 0 ? N : 0;
}

const isEw = (arms: number) => (arms & (E | W)) !== 0;

function neighbourFee(c: City, bit: number, tiles: readonly number[]): number {
  let fee = 0;
  const sides: ((t: number) => boolean)[] = [
    (t) => yOf(t) === 0,
    (t) => xOf(t) === SIZE - 1,
    (t) => yOf(t) === SIZE - 1,
    (t) => xOf(t) === 0,
  ];
  for (const onSide of sides) {
    if (!tiles.some(onSide)) continue;
    let linked = false;
    for (let i = 0; i < c.surface.length && !linked; i++) linked = (c.surface[i] & bit) !== 0 && onSide(i);
    if (!linked) fee += COST.neighbour;
  }
  return fee;
}

/** Roads, rails and highways: grading, crossings and bridges. */
function planNetwork(c: City, key: "road" | "rail" | "highway", drag: Drag): Plan {
  const net = NET_BIT[key];
  const path = pathOf(drag);
  const arms = path.map(
    (t, i) => (i > 0 ? direction(t, path[i - 1]) : 0) | (i < path.length - 1 ? direction(t, path[i + 1]) : 0),
  );
  const ew = arms.map((a, i) => (a ? isEw(a) : isEw(arms[i - 1] ?? E)));
  const bend = arms.map((a) => (a & (N | S)) !== 0 && (a & (E | W)) !== 0);
  const existing = path.map((t) => (c.surface[t] & net) !== 0);
  const isSpan = (i: number) =>
    !existing[i] && (c.stream[path[i]] !== 0 || isWet(c.height, xOf(path[i]), yOf(path[i])));
  const span = path.map((_, i) => isSpan(i));
  const refused: number[] = [];

  // Cut the ground where the run would otherwise be too crooked.
  const legal = (h: Uint8Array, i: number) => {
    const x = xOf(path[i]);
    const y = yOf(path[i]);
    if (isFlat(h, x, y)) return true;
    const slope = slopeDirection(h, x, y);
    return !bend[i] && slope !== 0 && isEw(slope) === ew[i];
  };
  const crooked = path.map((t, i) => ({ t, i })).filter(({ i }) => !span[i] && !existing[i] && !legal(c.height, i));
  let heights: Uint8Array | undefined;
  let ground: TerrainCheck = { touched: [], refused: [], cost: 0 };
  if (crooked.length > 0) {
    heights = graded(
      c.height,
      crooked.map(({ t, i }) => ({ x: xOf(t), y: yOf(t), ew: ew[i], flat: bend[i] })),
    );
    ground = checkTerrain(c, heights, new Set(path.filter((_, i) => !existing[i])));
    refused.push(...ground.refused);
  }
  const h = heights ?? c.height;

  const next = new Map<number, number>();
  let cost = ground.cost;
  let reason = refused.length > 0 ? "The cutting would undermine something" : "";
  const deny = (t: number, why: string) => {
    refused.push(t);
    reason ||= why;
  };

  for (let i = 0; i < path.length; i++) {
    const t = path[i];
    const x = xOf(t);
    const y = yOf(t);
    const s = c.surface[t];
    if (c.building[t]) {
      deny(t, "A building is in the way");
      continue;
    }
    if (existing[i]) {
      if ((openArms(c, t, net) & arms[i]) !== arms[i]) deny(t, "Junctions need flat ground");
      continue;
    }
    if (s & (BRIDGE | TUNNEL)) {
      deny(t, "There is a bridge or tunnel here");
      continue;
    }
    if (span[i]) {
      if (s) deny(t, "The bridge would hit something");
      if (bend[i]) deny(t, "Bridges must be straight");
      continue;
    }
    if (isWet(h, x, y)) {
      deny(t, "The ground is under water");
      continue;
    }
    if (!legal(h, i)) {
      deny(t, "Too steep");
      continue;
    }
    const others = s & NETWORKS;
    if (others) {
      const links = surfaceLinks(c, t, others & -others);
      const straight = others === (others & -others) && (links & (N | S) ? !(links & (E | W)) : true);
      if (!straight || bend[i] || !isFlat(h, x, y) || (links !== 0 && isEw(links) === ew[i])) {
        deny(t, "Crossings must be straight, level and at a right angle");
        continue;
      }
      const lowerRunsEw = net < others ? ew[i] : !ew[i];
      next.set(t, (s & ~RAMP) | net | (lowerRunsEw ? AXIS_EW : 0));
    } else next.set(t, s | net);
    cost += COST[key];
  }

  // Bridges: every run of water needs two dry ends at the same height.
  for (let i = 0; i < path.length; i++) {
    if (!span[i] || (i > 0 && span[i - 1])) continue;
    let j = i;
    while (j + 1 < path.length && span[j + 1]) j++;
    const run = path.slice(i, j + 1);
    if (i === 0 || j === path.length - 1) {
      for (const t of run) deny(t, "A bridge needs dry land at both ends");
      continue;
    }
    const deck = sharedEdge(h, path[i - 1], path[i]);
    const far = sharedEdge(h, path[j + 1], path[j]);
    if (deck < 0 || far < 0 || deck !== far) {
      for (const t of run) deny(t, "Both ends of a bridge must be level with each other");
      continue;
    }
    for (const t of run) {
      if (highest(h, xOf(t), yOf(t)) > deck) deny(t, "The bridge would run into the ground");
      next.set(t, net | BRIDGE | (ew[i] ? AXIS_EW : 0));
      cost += COST[key] * COST.bridgeFactor;
    }
  }

  const tiles = [...new Set([...path, ...ground.touched])];
  if (refused.length > 0) return refuse(reason, refused, tiles, cost);
  if (next.size === 0) return refuse("Already built", [], tiles);
  cost += neighbourFee(c, net, [...next.keys()]);
  return accept(
    cost,
    tiles,
    (emit) => {
      if (heights) {
        commitTerrain(c, heights, ground.touched);
        emit({ type: "terrain" });
      }
      for (const [t, s] of next) {
        c.surface[t] = s;
        c.zone[t] = 0;
        c.trees[t] = 0;
        c.rubble[t] = 0;
      }
      emit({ type: "built", what: key, x: drag.bx, y: drag.by });
    },
    heights,
  );
}

/** Height of the edge between two neighbouring tiles, or -1 if it is not level. */
function sharedEdge(h: Uint8Array, from: number, to: number): number {
  const d = direction(from, to);
  const x = xOf(from);
  const y = yOf(from);
  const [a, b] =
    d === E
      ? [vertexAt(x + 1, y), vertexAt(x + 1, y + 1)]
      : d === W
        ? [vertexAt(x, y), vertexAt(x, y + 1)]
        : d === S
          ? [vertexAt(x, y + 1), vertexAt(x + 1, y + 1)]
          : [vertexAt(x, y), vertexAt(x + 1, y)];
  return h[a] === h[b] ? h[a] : -1;
}

function planPowerLine(c: City, drag: Drag): Plan {
  const path = pathOf(drag);
  const wet = (t: number) => isWet(c.height, xOf(t), yOf(t));
  const refused = path.filter(
    (t) => c.surface[t] & (BRIDGE | TUNNEL) || (c.building[t] && t !== path[0] && t !== path.at(-1)),
  );
  if (refused.length > 0) return refuse("Something is in the way", refused, path);
  if (wet(path[0]) || wet(path[path.length - 1]))
    return refuse("Lines need dry land at both ends", path.filter(wet), path);
  const fresh = path.filter((t) => !c.building[t] && !(c.surface[t] & LINE));
  if (fresh.length === 0) return refuse("Already built", [], path);
  const cost = fresh.reduce((sum, t) => sum + COST.line * (wet(t) ? COST.bridgeFactor : 1), 0);
  return accept(cost, path, (emit) => {
    for (const t of fresh) {
      c.surface[t] |= LINE;
      c.trees[t] = 0;
      c.rubble[t] = 0;
    }
    emit({ type: "built", what: "line", x: drag.bx, y: drag.by });
  });
}

function planUnderground(c: City, key: "pipe" | "subway", drag: Drag): Plan {
  const bit = key === "pipe" ? PIPE : SUBWAY;
  const path = pathOf(drag);
  if (key === "subway") {
    const bored = new Set(c.tunnels.flatMap(tunnelInterior));
    const refused = path.filter((t) => bored.has(t));
    if (refused.length > 0) return refuse("A tunnel is in the way", refused, path);
  }
  const fresh = path.filter((t) => !(c.under[t] & bit));
  if (fresh.length === 0) return refuse("Already built", [], path);
  const cost = fresh.reduce((sum, t) => sum + COST[key] * (isWet(c.height, xOf(t), yOf(t)) ? 3 : 1), 0);
  return accept(cost, path, (emit) => {
    for (const t of fresh) c.under[t] |= bit;
    emit({ type: "built", what: key, x: drag.bx, y: drag.by });
  });
}

function planTunnel(c: City, key: "road" | "rail" | "highway", x: number, y: number): Plan {
  const start = tileAt(x, y);
  const slope = slopeDirection(c.height, x, y);
  const free = (t: number) => c.building[t] === 0 && c.surface[t] === 0 && c.stream[t] === 0;
  if (slope === 0 || !free(start) || isWet(c.height, x, y))
    return refuse("Start on a free, straight slope", [start], [start]);
  const d = Math.log2(slope);
  const back = 1 << ((d + 2) % 4);
  const base = lowest(c.height, x, y);
  const tiles = [start];
  for (let i = 1; i <= 40; i++) {
    const tx = x + DX[d] * i;
    const ty = y + DY[d] * i;
    if (!inMap(tx, ty)) break;
    const t = tileAt(tx, ty);
    tiles.push(t);
    const low = lowest(c.height, tx, ty);
    if (low > base) continue;
    if (low < base || slopeDirection(c.height, tx, ty) !== back || i < 2) break;
    if (!free(t)) return refuse("The far side is not free", [t], tiles);
    const tunnel: Tunnel = { net: NET_BIT[key], a: start, b: t };
    const bored = new Set(c.tunnels.flatMap(tunnelInterior));
    const blocked = tunnelInterior(tunnel).filter((u) => c.under[u] & SUBWAY || bored.has(u));
    if (blocked.length > 0) return refuse("Another tunnel is in the way", blocked, tiles);
    return accept(COST.tunnelTile * tiles.length, tiles, (emit) => {
      for (const portal of [start, t]) {
        c.surface[portal] = NET_BIT[key] | TUNNEL;
        c.zone[portal] = 0;
        c.trees[portal] = 0;
        c.rubble[portal] = 0;
      }
      c.tunnels.push(tunnel);
      emit({ type: "built", what: "tunnel", x, y });
    });
  }
  return refuse("No matching slope on the other side", [], tiles);
}

function planZone(c: City, zone: number, rect: Rect): Plan {
  const all = [...tilesIn(rect)];
  const tiles = all.filter(
    (t) =>
      c.zone[t] !== zone &&
      !c.building[t] &&
      !(c.surface[t] & NETWORKS) &&
      !c.stream[t] &&
      !isWet(c.height, xOf(t), yOf(t)),
  );
  if (tiles.length === 0) return refuse(zone ? "No free land to zone here" : "No empty zones here", [], all);
  const price = zone === 0 ? COST.dezone : zone > 3 ? COST.zoneDense : COST.zoneLight;
  return accept(tiles.length * price, tiles, (emit) => {
    for (const t of tiles) c.zone[t] = zone;
    emit({ type: "built", what: "zone", x: rect.x1, y: rect.y1 });
  });
}

/** All tiles of the bridge that a tile belongs to. */
function bridgeTiles(c: City, tile: number): number[] {
  const d = c.surface[tile] & AXIS_EW ? 1 : 2;
  const out = [tile];
  for (const sign of [1, -1]) {
    for (let i = 1; ; i++) {
      const x = xOf(tile) + DX[d] * i * sign;
      const y = yOf(tile) + DY[d] * i * sign;
      if (!inMap(x, y) || !(c.surface[tileAt(x, y)] & BRIDGE)) break;
      out.push(tileAt(x, y));
    }
  }
  return out;
}

function planBulldoze(c: City, rect: Rect): Plan {
  const area = [...tilesIn(rect)];
  const doomed = new Set<Building>();
  const surface = new Set<number>();
  const plain: number[] = [];
  for (const t of area) {
    const b = buildingAt(c, t);
    if (b) doomed.add(b);
    if (c.surface[t] & BRIDGE) for (const u of bridgeTiles(c, t)) surface.add(u);
    else if (c.surface[t]) surface.add(t);
    if (c.trees[t] || c.rubble[t]) plain.push(t);
  }
  const portals = c.tunnels.filter((t) => surface.has(t.a) || surface.has(t.b));
  for (const t of portals) surface.add(t.a).add(t.b);
  if (doomed.size + surface.size + plain.length === 0) return refuse("Nothing to clear here", [], area);
  let cost = (surface.size + plain.length) * COST.bulldoze;
  const tiles = new Set([...surface, ...plain]);
  for (const b of doomed) {
    cost += kindOf(b).size ** 2 * COST.demolishTile;
    for (const t of footprintOf(b)) tiles.add(t);
  }
  return accept(cost, [...tiles], (emit) => {
    for (const b of doomed) {
      const type = kindOf(b);
      if (type.unlock) c.rewardsPlaced = c.rewardsPlaced.filter((k) => k !== type.key);
      removeBuilding(c, b, false);
    }
    for (const t of surface) c.surface[t] = 0;
    for (const t of plain) {
      c.trees[t] = 0;
      c.rubble[t] = 0;
    }
    c.tunnels = c.tunnels.filter((t) => !portals.includes(t));
    c.signs = c.signs.filter((s) => s.x < rect.x0 || s.x > rect.x1 || s.y < rect.y0 || s.y > rect.y1);
    emit({ type: "demolished", x: rect.x1, y: rect.y1, tiles: tiles.size });
  });
}

/** Why a building type cannot be chosen at all right now, or null. */
export function unavailable(c: City, key: string): string | null {
  const type = typeOf(key);
  if (yearOf(c) < type.from) return `Available from ${type.from}`;
  if (type.unlock !== undefined) {
    if (c.rewardsPlaced.includes(key)) return "Already built";
    if (!c.rewardsAnnounced.includes(key)) return `Needs ${type.unlock.toLocaleString("en")} people`;
  }
  return null;
}

function planPlace(c: City, key: string, x: number, y: number): Plan {
  const type = typeOf(key);
  const locked = unavailable(c, key);
  if (locked) return refuse(locked);
  if (type.zone) return refuse("Zones grow on their own");
  if (!inMap(x, y) || !inMap(x + type.size - 1, y + type.size - 1)) return refuse("Outside the map");
  const tiles = [...footprint(x, y, type.size)];
  const occupied = tiles.filter((t) => c.building[t] || c.surface[t] || (c.stream[t] && type.siting !== "waterfall"));
  if (occupied.length > 0) return refuse("The site is not free", occupied, tiles, type.cost);

  let turn = 0;
  let heights: Uint8Array | undefined;
  let ground: TerrainCheck = { touched: [], refused: [], cost: 0 };
  if (type.siting === "waterfall") {
    const slope = slopeDirection(c.height, x, y);
    if (!c.stream[tiles[0]] || slope === 0)
      return refuse("Needs a waterfall: a stream on a straight slope", tiles, tiles, type.cost);
    turn = Math.log2(slope);
  } else if (type.siting === "shore") {
    turn = shoreTurn(c, x, y, type.size);
    if (turn < 0) return refuse("Needs a level shore on one side and water on the other", tiles, tiles, type.cost);
  } else {
    let sum = 0;
    for (const t of tiles) sum += lowest(c.height, xOf(t), yOf(t));
    const target = Math.max(SEA_LEVEL, Math.round(sum / tiles.length));
    if (tiles.some((t) => isWet(c.height, xOf(t), yOf(t)))) {
      return refuse(
        "The site is under water",
        tiles.filter((t) => isWet(c.height, xOf(t), yOf(t))),
        tiles,
        type.cost,
      );
    }
    heights = levelled(c.height, { x0: x, y0: y, x1: x + type.size - 1, y1: y + type.size - 1 }, target);
    ground = checkTerrain(c, heights, new Set(tiles));
    if (ground.touched.length === 0) heights = undefined;
    if (ground.refused.length > 0)
      return refuse("Levelling the site would undermine something", ground.refused, tiles, type.cost + ground.cost);
  }
  if (key === "metro" && !(c.under[tiles[0]] & SUBWAY))
    return refuse("Place it on a subway tunnel", tiles, tiles, type.cost);

  return accept(
    type.cost + ground.cost,
    [...new Set([...tiles, ...ground.touched])],
    (emit) => {
      if (heights) {
        commitTerrain(c, heights, ground.touched);
        emit({ type: "terrain" });
      }
      for (const t of tiles) c.zone[t] = 0;
      if (type.siting === "level") turn = frontTurn(c, x, y, type.size);
      placeBuilding(c, typeIndex(key), x, y, { turn, variant: c.revision % 4, phase: Phase.active });
      if (type.unlock !== undefined) c.rewardsPlaced.push(key);
      emit({ type: "built", what: key, x, y });
    },
    heights,
  );
}

/** Turns the front of a building to the nearest road. */
function frontTurn(c: City, x: number, y: number, size: number): number {
  const road = nearestRoad(c, x, y, size);
  return road ? facing(x, y, size, road.tile) : 0;
}

/** Side of the footprint that faces land (0..3), if the opposite side has water. */
function shoreTurn(c: City, x: number, y: number, size: number): number {
  const at = (side: number, i: number, depth: number): [number, number] =>
    side === 0
      ? [x + i, y + depth]
      : side === 1
        ? [x + size - 1 - depth, y + i]
        : side === 2
          ? [x + i, y + size - 1 - depth]
          : [x + depth, y + i];
  for (let side = 0; side < 4; side++) {
    let ok = true;
    let wet = 0;
    for (let i = 0; i < size && ok; i++) {
      const [lx, ly] = at(side, i, 0);
      ok = isFlat(c.height, lx, ly) && lowest(c.height, lx, ly) === SEA_LEVEL;
      for (let depth = 1; depth < size && ok; depth++) {
        const [tx, ty] = at(side, i, depth);
        ok = highest(c.height, tx, ty) <= SEA_LEVEL;
      }
      const [wx, wy] = at(side, i, size - 1);
      if (isWet(c.height, wx, wy)) wet++;
    }
    if (ok && wet > 0) return side;
  }
  return -1;
}

function planStream(c: City, drag: Drag): Plan {
  const path = pathOf(drag);
  const refused = path.filter((t) => c.building[t] || c.surface[t]);
  if (refused.length > 0) return refuse("Something is built here", refused, path);
  const fresh = path.filter((t) => !c.stream[t] && !isWet(c.height, xOf(t), yOf(t)));
  if (fresh.length === 0) return refuse("There is water already", [], path);
  return accept(fresh.length * COST.stream, path, (emit) => {
    for (const t of fresh) {
      c.stream[t] = 1;
      c.zone[t] = 0;
      c.trees[t] = 0;
      c.rubble[t] = 0;
    }
    emit({ type: "built", what: "stream", x: drag.bx, y: drag.by });
  });
}

function planTrees(c: City, rect: Rect): Plan {
  const all = [...tilesIn(rect)];
  const tiles = all.filter(
    (t) => !c.building[t] && !c.surface[t] && !c.stream[t] && c.trees[t] < 3 && !isWet(c.height, xOf(t), yOf(t)),
  );
  if (tiles.length === 0) return refuse("No room for trees", [], all);
  return accept(tiles.length * COST.tree, tiles, (emit) => {
    for (const t of tiles) c.trees[t]++;
    emit({ type: "built", what: "trees", x: rect.x1, y: rect.y1 });
  });
}

function planDig(c: City, rect: Rect): Plan {
  const tiles = [...tilesIn(rect)].filter((t) => c.under[t]);
  if (tiles.length === 0) return refuse("Nothing underground here", [], [...tilesIn(rect)]);
  const refused = tiles.filter(
    (t) => c.under[t] & SUBWAY && buildingAt(c, t) && kindOf(buildingAt(c, t)!).key === "metro",
  );
  if (refused.length > 0) return refuse("Remove the subway station first", refused, tiles);
  return accept(tiles.length * COST.bulldoze, tiles, (emit) => {
    for (const t of tiles) c.under[t] = 0;
    emit({ type: "demolished", x: rect.x1, y: rect.y1, tiles: tiles.length });
  });
}

function planRamp(c: City, x: number, y: number): Plan {
  const t = tileAt(x, y);
  const nextToHighway = [0, 1, 2, 3].some(
    (d) => inMap(x + DX[d], y + DY[d]) && c.surface[tileAt(x + DX[d], y + DY[d])] & HIGHWAY,
  );
  if ((c.surface[t] & (NETWORKS | BRIDGE | TUNNEL)) !== ROAD) return refuse("Ramps go on a plain road tile", [t], [t]);
  if (c.surface[t] & RAMP) return refuse("Already built", [], [t]);
  if (!nextToHighway) return refuse("Ramps go next to a highway", [t], [t]);
  return accept(COST.ramp, [t], (emit) => {
    c.surface[t] |= RAMP;
    emit({ type: "built", what: "ramp", x, y });
  });
}

/** Commands that only change numbers. */
function planSetting(change: () => void): Plan {
  return accept(0, [], change);
}

function planUnpriced(c: City, cmd: Command): Plan {
  switch (cmd.type) {
    case "raise":
      return planTerrain(c, raised(c.height, rectOf(cmd.ax, cmd.ay, cmd.bx, cmd.by)));
    case "lower":
      return planTerrain(c, lowered(c.height, rectOf(cmd.ax, cmd.ay, cmd.bx, cmd.by)));
    case "level": {
      const target = lowest(c.height, cmd.ax, cmd.ay);
      return planTerrain(c, levelled(c.height, rectOf(cmd.ax, cmd.ay, cmd.bx, cmd.by), target));
    }
    case "trees":
      return planTrees(c, rectOf(cmd.ax, cmd.ay, cmd.bx, cmd.by));
    case "stream":
      return planStream(c, cmd);
    case "zone":
      return planZone(c, cmd.zone, rectOf(cmd.ax, cmd.ay, cmd.bx, cmd.by));
    case "bulldoze":
      return planBulldoze(c, rectOf(cmd.ax, cmd.ay, cmd.bx, cmd.by));
    case "dig":
      return planDig(c, rectOf(cmd.ax, cmd.ay, cmd.bx, cmd.by));
    case "line":
      if (cmd.net === "line") return planPowerLine(c, cmd);
      if (cmd.net === "pipe" || cmd.net === "subway") return planUnderground(c, cmd.net, cmd);
      return planNetwork(c, cmd.net, cmd);
    case "ramp":
      return planRamp(c, cmd.x, cmd.y);
    case "tunnel":
      return planTunnel(c, cmd.net, cmd.x, cmd.y);
    case "place":
      return planPlace(c, cmd.key, cmd.x, cmd.y);
    case "sign":
      return planSetting(() => {
        c.signs = c.signs.filter((s) => s.x !== cmd.x || s.y !== cmd.y);
        const text = cmd.text.trim().slice(0, 40);
        if (text) c.signs.push({ x: cmd.x, y: cmd.y, text });
      });
    case "tax":
      return planSetting(() => {
        c.planned.tax[cmd.zone] = Math.min(20, Math.max(0, Math.round(cmd.rate)));
      });
    case "fund":
      return planSetting(() => {
        c.planned.funding[cmd.department] = Math.min(100, Math.max(0, Math.round(cmd.percent)));
      });
    case "ordinance":
      if (!ORDINANCES.some((o) => o.key === cmd.key)) return refuse("Unknown ordinance");
      return planSetting(() => {
        c.planned.ordinances = c.planned.ordinances.filter((k) => k !== cmd.key);
        if (cmd.on) c.planned.ordinances.push(cmd.key);
      });
    case "borrow":
      if (c.bonds.length >= MAX_BONDS) return refuse("The bank says no");
      return planSetting(() => {
        c.bonds.push({ principal: BOND_SIZE, rate: 6 + c.bonds.length, year: yearOf(c) });
        c.funds += BOND_SIZE;
      });
    case "repay": {
      const bond = c.bonds[cmd.index];
      if (!bond) return refuse("No such bond");
      return accept(bond.principal, [], () => {
        c.bonds.splice(cmd.index, 1);
      });
    }
    case "dispatch":
      if (!c.emergency) return refuse("There is no emergency");
      return accept(0, crewArea(cmd.x, cmd.y), () => dispatchCrew(c, cmd.crew, cmd.x, cmd.y));
    case "disaster":
      if (c.emergency) return refuse("One disaster at a time");
      return accept(0, [], (emit) => startDisaster(c, cmd.kind, emit));
    case "settings":
      return planSetting(() => {
        if (cmd.autoBudget !== undefined) c.autoBudget = cmd.autoBudget;
        if (cmd.disasters !== undefined) c.disasters = cmd.disasters;
        if (cmd.name) c.name = cmd.name.slice(0, 32);
      });
    case "found":
      if (c.founded) return refuse("The city exists already");
      return planSetting(() => {
        c.founded = true;
      });
  }
}

const SCULPTING: readonly Command["type"][] = [
  "raise",
  "lower",
  "level",
  "trees",
  "stream",
  "bulldoze",
  "found",
  "settings",
  "sign",
];

/** Works out everything a command would do, without changing the city. */
export function plan(c: City, cmd: Command): Plan {
  if (!c.founded && !SCULPTING.includes(cmd.type)) return refuse("Found the city first");
  const p = planUnpriced(c, cmd);
  if (!c.founded) p.cost = 0;
  // Demolition stays possible in debt: it is how a city gets rid of upkeep.
  const demolition = cmd.type === "bulldoze" || cmd.type === "dig" || (cmd.type === "zone" && cmd.zone === 0);
  if (p.ok && !demolition && p.cost > 0 && p.cost > c.funds)
    return { ...p, ok: false, reason: "Not enough money", commit: nothing };
  return p;
}

/** Runs a command. It is always planned again: a day may have passed since the preview. */
export function apply(c: City, cmd: Command, emit: Emit): Plan {
  const p = plan(c, cmd);
  if (!p.ok) return p;
  p.commit(emit);
  c.funds -= p.cost;
  c.revision++;
  // Power and water answer at once, also while the game is paused.
  if (c.founded && p.tiles.length > 0) updateSupply(c, emit);
  // Settings made before time starts apply from the first day.
  if (c.day === 0) c.policy = structuredClone(c.planned);
  return p;
}
