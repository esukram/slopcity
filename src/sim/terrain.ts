import { clamp, E, inMap, MAX_HEIGHT, N, type Rect, S, SEA_LEVEL, SIZE, tileAt, VSIZE, vertexAt, W } from "./grid.ts";

/**
 * Terrain heights live on vertices. Two rules hold at all times:
 *  1. the four corners of a tile differ by at most 1;
 *  2. no saddles (two opposite corners up, the others down).
 * That leaves flat tiles and 12 slopes.
 */

/** Corner heights in the order NW, NE, SE, SW. */
export type Corners = [number, number, number, number];

export function corners(h: Uint8Array, x: number, y: number): Corners {
  const v = y * VSIZE + x;
  return [h[v], h[v + 1], h[v + VSIZE + 1], h[v + VSIZE]];
}

export function lowest(h: Uint8Array, x: number, y: number): number {
  const v = y * VSIZE + x;
  return Math.min(h[v], h[v + 1], h[v + VSIZE], h[v + VSIZE + 1]);
}

export function highest(h: Uint8Array, x: number, y: number): number {
  const v = y * VSIZE + x;
  return Math.max(h[v], h[v + 1], h[v + VSIZE], h[v + VSIZE + 1]);
}

export const isFlat = (h: Uint8Array, x: number, y: number): boolean => lowest(h, x, y) === highest(h, x, y);

/** A tile is wet when its lowest corner is below sea level. */
export const isWet = (h: Uint8Array, x: number, y: number): boolean => lowest(h, x, y) < SEA_LEVEL;

/** Direction bit a straight slope rises towards, or 0 for flat tiles and corner slopes. */
export function slopeDirection(h: Uint8Array, x: number, y: number): number {
  const [nw, ne, se, sw] = corners(h, x, y);
  if (nw === ne && se === sw && nw !== sw) return nw > sw ? N : S;
  if (nw === sw && ne === se && nw !== ne) return ne > nw ? E : W;
  return 0;
}

/**
 * True when the tile is split along the NW-SE diagonal. The split joins the two corners of equal
 * height, so a single-corner slope looks the same in every rotation.
 */
export function splitsNwSe(c: Corners): boolean {
  return c[0] === c[2] && c[1] !== c[3];
}

/** Height of the rendered surface at a point inside the map, in height steps. */
export function surfaceHeight(h: Uint8Array, px: number, py: number): number {
  const x = clamp(Math.floor(px), 0, SIZE - 1);
  const y = clamp(Math.floor(py), 0, SIZE - 1);
  const u = px - x;
  const v = py - y;
  const c = corners(h, x, y);
  const [nw, ne, se, sw] = c;
  if (splitsNwSe(c)) {
    return u >= v ? nw + (ne - nw) * u + (se - ne) * v : nw + (sw - nw) * v + (se - sw) * u;
  }
  return u + v <= 1 ? nw + (ne - nw) * u + (sw - nw) * v : se + (sw - se) * (1 - u) + (ne - se) * (1 - v);
}

type Direction = "raise" | "lower";

/**
 * Restores both rules after vertices changed, moving other vertices only in the given direction.
 * Every change is monotone and bounded, so this terminates. `queue` holds tiles to check.
 */
function settle(h: Uint8Array, queue: number[], direction: Direction): void {
  const up = direction === "raise";
  while (queue.length > 0) {
    const tile = queue.pop()!;
    const x = tile % SIZE;
    const y = (tile - x) / SIZE;
    const vs = [vertexAt(x, y), vertexAt(x + 1, y), vertexAt(x + 1, y + 1), vertexAt(x, y + 1)];
    const extreme = up
      ? Math.max(h[vs[0]], h[vs[1]], h[vs[2]], h[vs[3]])
      : Math.min(h[vs[0]], h[vs[1]], h[vs[2]], h[vs[3]]);
    const limit = up ? extreme - 1 : extreme + 1;
    const next = vs.map((v) => (up ? Math.max(h[v], limit) : Math.min(h[v], limit)));
    if (next[0] === next[2] && next[1] === next[3] && next[0] !== next[1]) next.fill(extreme);
    for (let i = 0; i < 4; i++) {
      if (h[vs[i]] === next[i]) continue;
      h[vs[i]] = next[i];
      pushTilesAround(queue, vs[i]);
    }
  }
}

function pushTilesAround(queue: number[], vertex: number): void {
  const vx = vertex % VSIZE;
  const vy = (vertex - vx) / VSIZE;
  for (let y = vy - 1; y <= vy; y++) for (let x = vx - 1; x <= vx; x++) if (inMap(x, y)) queue.push(tileAt(x, y));
}

function move(h: Uint8Array, vertices: Iterable<number>, direction: Direction, target: (v: number) => number): void {
  const queue: number[] = [];
  for (const v of vertices) {
    const next = clamp(target(v), 0, MAX_HEIGHT);
    if (next === h[v]) continue;
    h[v] = next;
    pushTilesAround(queue, v);
  }
  settle(h, queue, direction);
}

function* verticesOf(r: Rect): Generator<number> {
  for (let y = r.y0; y <= r.y1 + 1; y++) for (let x = r.x0; x <= r.x1 + 1; x++) yield vertexAt(x, y);
}

/** Raises the lowest corners of the area by one step. Repeating it lifts the area evenly. */
export function raised(h: Uint8Array, r: Rect): Uint8Array {
  const out = h.slice();
  let low = MAX_HEIGHT;
  for (const v of verticesOf(r)) low = Math.min(low, h[v]);
  move(out, verticesOf(r), "raise", (v) => Math.max(h[v], low + 1));
  return out;
}

export function lowered(h: Uint8Array, r: Rect): Uint8Array {
  const out = h.slice();
  let high = 0;
  for (const v of verticesOf(r)) high = Math.max(high, h[v]);
  move(out, verticesOf(r), "lower", (v) => Math.min(h[v], high - 1));
  return out;
}

/**
 * Levels the area to one height. Ground outside only moves as far as the rules demand.
 *
 * Land above the target settles downwards and land below it upwards, separately. Neither pass can
 * cross the target height, so the levelled area itself never moves. No tile has corners on both
 * sides of the target, so the two results add up to legal terrain.
 */
export function levelled(h: Uint8Array, r: Rect, target: number): Uint8Array {
  const above = h.map((v) => Math.max(v, target));
  const below = h.map((v) => Math.min(v, target));
  // Only tiles next to a moved vertex can break a rule.
  const downwards: number[] = [];
  const upwards: number[] = [];
  for (let y = 0; y < VSIZE; y++) {
    for (let x = 0; x < VSIZE; x++) {
      const d = Math.max(r.x0 - x, 0, x - r.x1 - 1, r.y0 - y, y - r.y1 - 1);
      const v = vertexAt(x, y);
      if (h[v] > target + d) {
        above[v] = target + d;
        pushTilesAround(downwards, v);
      } else if (h[v] < target - d) {
        below[v] = target - d;
        pushTilesAround(upwards, v);
      }
    }
  }
  settle(above, downwards, "lower");
  settle(below, upwards, "raise");
  return above.map((a, v) => a + below[v] - target);
}

function allTiles(): number[] {
  return Array.from({ length: SIZE * SIZE }, (_, t) => t);
}

/** Makes arbitrary heights legal by raising. Used by the generator. */
export function settleAll(h: Uint8Array): void {
  settle(h, allTiles(), "raise");
}

/** Returns the first tile that breaks a terrain rule, or -1. */
export function findBrokenTile(h: Uint8Array): number {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [a, b, c, d] = corners(h, x, y);
      const steep = Math.max(a, b, c, d) - Math.min(a, b, c, d) > 1;
      const saddle = a === c && b === d && a !== b;
      if (steep || saddle) return tileAt(x, y);
    }
  }
  return -1;
}

/**
 * Cuts a strip so that a road can run along it: across the road both corners get the lower height,
 * tiles in `flat` become level. Ground around it settles downwards.
 */
export function graded(
  h: Uint8Array,
  strip: readonly { x: number; y: number; ew: boolean; flat: boolean }[],
): Uint8Array {
  const out = h.slice();
  const queue: number[] = [];
  const setLower = (vs: number[]) => {
    const low = Math.min(...vs.map((v) => out[v]));
    for (const v of vs) {
      if (out[v] === low) continue;
      out[v] = low;
      pushTilesAround(queue, v);
    }
  };
  for (const { x, y, ew, flat } of strip) {
    const nw = vertexAt(x, y);
    const ne = nw + 1;
    const sw = nw + VSIZE;
    const se = sw + 1;
    if (flat) setLower([nw, ne, se, sw]);
    else if (ew) {
      setLower([nw, sw]);
      setLower([ne, se]);
    } else {
      setLower([nw, ne]);
      setLower([sw, se]);
    }
  }
  settle(out, queue, "lower");
  return out;
}
