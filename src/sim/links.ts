import { AXIS_EW, BRIDGE, type City, HIGHWAY, LINE, NETWORKS, PIPE, RAIL, RAMP, ROAD, SUBWAY, TUNNEL } from "./city.ts";
import { DX, DY, E, inMap, N, NEXT, S, SIZE, tileAt, W, xOf, yOf } from "./grid.ts";
import { isFlat, slopeDirection } from "./terrain.ts";

const NS = N | S;
const EW = E | W;

/** Directions in which a road, rail or highway on this tile can continue. */
export function openArms(c: City, tile: number, net: number): number {
  const s = c.surface[tile];
  if (s & BRIDGE) return s & AXIS_EW ? EW : NS;
  const x = xOf(tile);
  const y = yOf(tile);
  const slope = slopeDirection(c.height, x, y);
  // A portal only opens towards the low side; the other side continues underground.
  if (s & TUNNEL) return slope === N ? S : slope === S ? N : slope === E ? W : E;
  const others = s & NETWORKS & ~net;
  if (others) {
    const lowerRunsEw = (s & AXIS_EW) !== 0;
    const isLower = net < others;
    return isLower === lowerRunsEw ? EW : NS;
  }
  if (isFlat(c.height, x, y)) return NS | EW;
  return slope & NS ? NS : slope & EW ? EW : 0;
}

/** Connection mask of a surface network on a tile. Both sides must be open. */
export function surfaceLinks(c: City, tile: number, net: number): number {
  const arms = openArms(c, tile, net);
  let mask = 0;
  for (let d = 0; d < 4; d++) {
    if (!(arms & (1 << d))) continue;
    const x = xOf(tile) + DX[d];
    const y = yOf(tile) + DY[d];
    if (!inMap(x, y)) continue;
    const next = tileAt(x, y);
    if (c.surface[next] & net && openArms(c, next, net) & (1 << ((d + 2) % 4))) mask |= 1 << d;
  }
  return mask;
}

/** Direction from a ramp to its highway, or -1. */
export function rampDirection(c: City, tile: number): number {
  if (!(c.surface[tile] & RAMP)) return -1;
  for (let d = 0; d < 4; d++) {
    const n = NEXT[tile * 4 + d];
    if (n >= 0 && c.surface[n] & HIGHWAY) return d;
  }
  return -1;
}

/**
 * Number of places where cars can enter or leave the highway a tile belongs to. Two ramps on the same
 * highway tile are one place; reaching the map edge counts as a place too.
 */
export function highwayAccess(c: City, tile: number): number {
  const seen = new Set([tile]);
  const queue = [tile];
  let places = 0;
  for (const t of queue) {
    const x = xOf(t);
    const y = yOf(t);
    let access = x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1;
    const links = surfaceLinks(c, t, HIGHWAY);
    for (let d = 0; d < 4; d++) {
      const n = NEXT[t * 4 + d];
      if (n < 0) continue;
      if (c.surface[n] & RAMP) access = true;
      if (links & (1 << d) && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
    for (const u of c.tunnels) {
      const other = u.a === t ? u.b : u.b === t ? u.a : -1;
      if (other < 0 || u.net !== HIGHWAY || seen.has(other)) continue;
      seen.add(other);
      queue.push(other);
    }
    if (access) places++;
  }
  return places;
}

/** Connection mask for pipes, subway tunnels and power lines, which ignore slopes. */
export function plainLinks(layer: Uint8Array, tile: number, bit: number): number {
  let mask = 0;
  for (let d = 0; d < 4; d++) {
    const x = xOf(tile) + DX[d];
    const y = yOf(tile) + DY[d];
    if (inMap(x, y) && layer[tileAt(x, y)] & bit) mask |= 1 << d;
  }
  return mask;
}

export const MODES = [ROAD, RAIL, HIGHWAY] as const;
export { HIGHWAY, LINE, PIPE, RAIL, ROAD, SUBWAY };
