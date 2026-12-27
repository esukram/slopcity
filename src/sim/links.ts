import { AXIS_EW, BRIDGE, type City, HIGHWAY, LINE, NETWORKS, PIPE, RAIL, ROAD, SUBWAY, TUNNEL } from "./city.ts";
import { DX, DY, E, inMap, N, S, tileAt, W, xOf, yOf } from "./grid.ts";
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
