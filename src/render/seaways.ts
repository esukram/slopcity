import type { City } from "../sim/city.ts";
import { clamp, inMap, SEA_LEVEL, SIZE, TILES, tileAt, xOf, yOf } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import { highest } from "../sim/terrain.ts";

/**
 * `fine` is the number of lattice points per tile and `range` the longest way out. A round trip is at most `trip` long,
 * with a way back of at least `least`. All lengths are in steps of the lattice.
 */
export const FREIGHTER = { length: 2.5, width: 0.5, fine: 1, range: 90, trip: 84, least: 7, leaves: true };
export const BOAT = { length: 0.29, width: 0.12, fine: 2, range: 40, trip: 76, least: 11, leaves: false };
export type Hull = typeof FREIGHTER;
/** Where a ship is and where its bow points. */
export type Pose = readonly [x: number, z: number, dx: number, dz: number];
type Point = readonly [number, number];

/** Eight headings, east first, then clockwise on the map. Four further is the other way. */
const COURSES = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const; // biome-ignore format: a table

/** One step straight on, or a wide curve into the next heading. The poses lie about a tenth of a step apart. */
const MOVES = COURSES.map(([dx, dz], h) =>
  [0, 1, 7].map((turn) => {
    const heading = (h + turn) % 8;
    const [a, b] = turn === 0 ? [0.5, 0.5] : h % 2 ? [1, 2] : [2, 1];
    const [cx, cz] = [a * dx, a * dz];
    const [x, z] = [cx + b * COURSES[heading][0], cz + b * COURSES[heading][1]];
    const count = turn ? 33 : Math.round(10 * Math.hypot(dx, dz));
    const [p, q] = [a * Math.hypot(dx, dz), b * Math.hypot(...COURSES[heading])];
    const poses = Array.from({ length: count }, (_, i): Pose => {
      // The two legs of a curve differ in length. This keeps the poses evenly spaced all the same.
      const u = (i + 1) / count;
      const t = turn ? (Math.sqrt(p * p + (q * q - p * p) * u) - p) / (q - p) : u;
      const [ux, uz] = [(1 - 2 * t) * cx + t * x, (1 - 2 * t) * cz + t * z];
      const far = Math.hypot(ux, uz);
      return [2 * t * (1 - t) * cx + t * t * x, 2 * t * (1 - t) * cz + t * t * z, ux / far, uz / far];
    });
    const checks = poses.filter((_, i) => (count - 1 - i) % 6 === 0);
    return { x, z, heading, poses, checks, cost: Math.hypot(x, z) + (turn ? 0.6 : 0) };
  }),
);

/** How many tiles every tile is away from land or anything built, up to 9. Only 0 is no open water. */
export function openWater(c: City): Uint8Array {
  const isOpen = (t: number) => highest(c.height, xOf(t), yOf(t)) < SEA_LEVEL && !c.surface[t] && !c.building[t];
  const water = Uint8Array.from({ length: TILES }, (_, t) => (isOpen(t) ? 9 : 0));
  for (const way of [1, -1])
    for (let i = 0; i < TILES; i++) {
      const t = way > 0 ? i : TILES - 1 - i;
      for (let k = 0; k < 4; k++) {
        const [x, y] = [xOf(t) - way * COURSES[k][0], yOf(t) - way * COURSES[k][1]];
        if (inMap(x, y)) water[t] = Math.min(water[t], water[tileAt(x, y)] + 1);
      }
    }
  return water;
}

/** Beyond the edge of the map the water goes on. */
const roomAt = (water: Uint8Array, x: number, z: number): number =>
  water[tileAt(clamp(Math.floor(x), 0, SIZE - 1), clamp(Math.floor(z), 0, SIZE - 1))];

/** Whether a hull and the water close around it are free. */
export function fits(
  water: Uint8Array,
  { length, width }: Hull,
  x: number,
  z: number,
  dx: number,
  dz: number,
): boolean {
  // No hull reaches over two tiles.
  if (roomAt(water, x, z) > 2) return true;
  for (let i = -3; i <= 3; i++)
    for (let j = -1; j <= 1; j++) {
      const [u, v] = [(i / 3) * (length / 2 + 0.1), j * (width / 2 + 0.1)];
      if (!roomAt(water, x + u * dx - v * dz, z + u * dz + v * dx)) return false;
    }
  return true;
}

/** Finds the cheapest ways from a place, in the states it `starts` with. A state is a point, a direction of travel
 * and, in bit 3, whether the ship goes astern. That is slow, and it can only change to going ahead. */
function* explore(water: Uint8Array, hull: Hull, from: Pose, starts: readonly number[]) {
  const { fine, leaves } = hull;
  const side = SIZE * fine;
  const cost = new Float64Array(side * side * 16).fill(Infinity);
  const last = new Int32Array(cost.length).fill(-1);
  const exits: number[] = [];
  const queue: number[][] = [];
  const [i0, j0] = [Math.floor(from[0] * fine), Math.floor(from[1] * fine)];
  const cellOf = (s: number): Point => [(s >> 4) % side, Math.floor((s >> 4) / side)];
  const placeOf = (s: number): Point =>
    cellOf(s).map((n, i) => from[i] + (n - (i ? j0 : i0)) / fine) as [number, number];
  const reach = (s: number, total: number, step: number) => {
    if (total >= cost[s]) return;
    cost[s] = total;
    last[s] = step;
    queue[Math.floor(total)] ??= [];
    queue[Math.floor(total)].push(s);
  };
  for (const h of starts) reach((j0 * side + i0) * 16 + h, h & 8 ? 4 : 0, -1);
  let { range } = hull;
  for (let d = 0; d < Math.min(range, queue.length); d++) {
    yield;
    for (const s of queue[d] ?? []) {
      // Nobody goes astern for long.
      if (Math.floor(cost[s]) !== d || (s & 8 && d > 60)) continue;
      if (s & 8) reach(s ^ 12, cost[s] + 6, s * 4 + 3);
      const [i, j] = cellOf(s);
      const [px, pz] = placeOf(s);
      const room = water[tileAt(Math.floor(i / fine), Math.floor(j / fine))];
      for (let k = 0; k < 3; k++) {
        const { x, z, heading, checks, cost: way } = MOVES[s & 7][k];
        const inside = i + x >= 0 && j + z >= 0 && i + x < side && j + z < side;
        if (!inside && (k || !leaves)) continue;
        // A boat leaves its pier, and comes back to it, straight ahead. Its neighbours lie beside it.
        const [ex, ez] = [px + x / fine - from[0], pz + z / fine - from[1]];
        const isAtPier = ex * from[2] + ez * from[3] > -0.4 && Math.hypot(ex, ez) < 3;
        if (!leaves && (isAtPier || (k && last[s] < 0))) continue;
        const next = ((j + z) * side + i + x) * 16 + (s & 8) + heading;
        // Ships like the middle of the water best.
        const total = cost[s] + way * (1 + 0.9 / room ** 2) * (s & 8 ? 2 : 1);
        if (inside && total >= cost[next]) continue;
        // Far from land there is nothing to check.
        const isFree = ([dx, dz, ux, uz]: Pose) => fits(water, hull, px + dx / fine, pz + dz / fine, ux, uz);
        if ((room < 6 / fine || !inside) && !checks.every(isFree)) continue;
        if (inside) reach(next, total, s * 4 + k);
        else {
          exits.push(s);
          if (!(s & 8)) range = Math.min(range, 1.3 * d + 5);
        }
      }
    }
  }
  /** All poses on the way to a state. */
  const trace = (s: number): Pose[] => {
    const [before, k] = [last[s] >> 2, last[s] & 3];
    const [x, z] = placeOf(last[s] < 0 ? s : before);
    const [dx, dz] = COURSES[s & 7];
    const far = (s & 8 ? -1 : 1) * Math.hypot(dx, dz);
    if (last[s] < 0) return [[x, z, dx / far, dz / far]];
    const way = MOVES[before & 7][k]?.poses.map((p): Pose => [x + p[0] / fine, z + p[1] / fine, p[2], p[3]]) ?? [];
    return [...trace(before), ...(s & 8 ? way.map(turned) : way)];
  };
  // Where a ship has only just changed to going ahead, it would go straight back.
  const goals = queue.flat().filter((s) => (last[s] & 3) !== 3);
  // Astern over the edge of the map only if there is no other way.
  const ahead = exits.filter((s) => !(s & 8));
  return { cost, goals, exits: ahead.length ? ahead : exits, cellOf, trace };
}

const turned = ([x, z, dx, dz]: Pose): Pose => [x, z, -dx, -dz];

/** The way from a berth over the edge of the map. If that is out of reach it is a round trip, or null without room.
 * The way `inward` is one over the edge, sailed backwards. The search comes in small steps, to be spread over frames. */
export function* wayFrom(water: Uint8Array, hull: Hull, berth: Pose, seed: number, inward = false) {
  const heading = Math.round((Math.atan2(berth[3], berth[2]) * 4) / Math.PI) & 7;
  const start = (states: number[]) => explore(water, hull, berth, states);
  const astern = (heading ^ 4) + 8;
  const out = yield* start(inward ? [heading, astern, heading ^ 4, heading + 8] : [heading, astern]);
  if (out.exits.length > 0) {
    const exit = out.exits[Math.floor(hash2(seed, 5, 3) * out.exits.length)];
    const way = out.trace(exit);
    const [x, z, dx, dz] = way[way.length - 1];
    // Far enough to sail out of sight at full speed.
    const step = exit & 8 ? -0.1 : 0.1;
    for (let i = 1; i <= 90; i++) way.push([x + i * step * dx, z + i * step * dz, dx, dz]);
    return inward ? way.reverse().map(turned) : way;
  }
  if (inward) return null;
  // Freighters dock with either side, boats as they were.
  const home = yield* start(hull.leaves ? [heading, heading ^ 4] : [heading ^ 4]);
  let [best, far] = [0, -1];
  for (const s of out.goals) {
    const all = home.cost[s ^ 4] + out.cost[s];
    if (s & 8 || home.cost[s ^ 4] < hull.least || all > hull.trip) continue;
    const [i, j] = out.cellOf(s);
    const score = home.cost[s ^ 4] * (0.6 + 0.4 * hash2(Math.floor(i / 5), Math.floor(j / 5), seed));
    if (score > best) [best, far] = [score, s];
  }
  if (far < 0) return null;
  const back = home.trace(far ^ 4).reverse();
  // Both halves have the pose at the far end.
  return [...out.trace(far), ...back.slice(1).map(turned)];
}
