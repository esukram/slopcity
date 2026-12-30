import { type Building, type City, kindOf } from "../sim/city.ts";
import { clamp, inMap, tileAt } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import { surfaceHeight } from "../sim/terrain.ts";
import { BOAT, FREIGHTER, fits, type Hull, openWater, type Pose, wayFrom } from "./seaways.ts";

/** Most ships under way at once, and most of one port. */
export const MOST = 12;
const MOST_OF_ONE = 2;
/** Height of the sand below which a ship floats. The water stands at 7.7. */
const DEEP = 7.65;
/** Speed of a freighter, a motor boat and a sailing boat, in tiles per second. */
export const CRUISE = [0.5, 0.85, 0.6];
const ASTERN = 0.28;

export interface Ship {
  hull: Hull;
  home: Building;
  /** Its place in `CRUISE`. */
  kind: number;
  seed: number;
  berth: Pose;
  /** Tiles of its port that it may use. None if it never sails. */
  own: number[];
  pose: Pose;
  /** The way it is on, where that changes between ahead and astern, and how far it has come, counted in poses. */
  way: Pose[] | null;
  cusp: number;
  /** Whether it goes ahead before that. */
  ahead: boolean;
  /** The way it will take as soon as the others are out of it. */
  plan: Pose[] | null;
  at: number;
  speed: number;
  /** Seconds until the next voyage. */
  wait: number;
  /** 0 to 1, while it appears or vanishes. */
  shown: number;
  /** Something is in its way or its port is gone, so it halts and vanishes. */
  lost: boolean;
}

/** A ship has mass. Its pose is the mean of those around it on its way, so it eases into curves, starts and stops. */
const reachOf = ({ hull }: Ship): number => Math.round(3 * hull.length * hull.fine);

export function poseOf(s: Ship): Pose {
  const [way, reach, sum] = [s.way!, reachOf(s), [0, 0, 0, 0]];
  for (let k = -reach; k <= reach; k++) {
    const i = Math.floor(s.at) + k;
    const [a, b] = [way[clamp(i, 0, way.length - 1)], way[clamp(i + 1, 0, way.length - 1)]];
    for (let n = 0; n < 4; n++) sum[n] += a[n] + (b[n] - a[n]) * (s.at - Math.floor(s.at));
  }
  const far = Math.hypot(sum[2], sum[3]);
  return [sum[0] / (2 * reach + 1), sum[1] / (2 * reach + 1), sum[2] / far, sum[3] / far];
}

export const isAstern = (s: Ship): boolean => s.at < s.cusp !== s.ahead;

/** Slow near every stop. A freighter takes long to gather speed. */
function paceOf(s: Ship): number {
  const left = Math.min(s.at + reachOf(s), Math.abs(s.at - s.cusp) + reachOf(s), s.way!.length + reachOf(s) - s.at);
  const most = isAstern(s) ? ASTERN : CRUISE[s.kind];
  return Math.min(most, Math.sqrt(((s.kind ? 0.05 : 0.008) * Math.max(0, left)) / s.hull.fine) + 0.04);
}

/** Where its wake begins. */
export const startOf = (s: Ship): number => (s.at > s.cusp ? s.cusp : -reachOf(s));

const goesAhead = ([x, z]: Pose, [ex, ez, dx, dz]: Pose): boolean => (ex - x) * dx + (ez - z) * dz > 0;
/** Whether a ship is on the map and not beyond its edge. */
const isHere = ({ pose }: Ship): boolean => inMap(Math.floor(pose[0]), Math.floor(pose[1]));

/** The water with the tiles that a ship may use at its own port. */
function openFor(s: Ship, water: Uint8Array): Uint8Array {
  const open = water.slice();
  for (const t of s.own) open[t] ||= 1;
  return open;
}

/** Ships and boats that come and go. Decoration only: the city never knows, and nothing is saved. */
export class Fleet {
  ships: Ship[] = [];
  private water: Uint8Array = new Uint8Array();
  private revision = -1;
  private trips = 0;
  /** The one search for a way that is going on. */
  private search: { ship: Ship; steps: ReturnType<typeof wayFrom> } | null = null;

  clear(): void {
    this.ships = [];
    this.search = null;
    this.revision = -1;
  }

  /** New ports get ships, and those under way look whether their course is still free. */
  sync(c: City): void {
    if (c.revision === this.revision) return;
    const shown = this.revision < 0 ? 1 : 0;
    this.revision = c.revision;
    const known = new Set(this.ships.map((s) => s.home));
    for (const b of c.buildings) if (b && kindOf(b).siting === "shore" && !known.has(b)) this.moor(c, b, shown);
    if (this.ships.length === 0) return;
    const before = this.water;
    this.water = openWater(c);
    if (this.water.every((room, t) => room === before[t])) return;
    this.search = null;
    for (const s of this.ships) {
      s.plan = null;
      if (!s.way) continue;
      // Only what is new can close a way.
      const [old, now] = [before, this.water].map((water) => openFor(s, water));
      const isClosed = (p: Pose, i: number) =>
        i > s.at && i % 4 === 0 && fits(old, s.hull, ...p) && !fits(now, s.hull, ...p);
      s.lost ||= s.way.some(isClosed);
    }
  }

  /** Gives a port its ships. Those of a new one appear with it. */
  private moor(c: City, b: Building, shown: number): void {
    const half = kindOf(b).size / 2;
    // As in the model, the water is in the north before turning.
    const [cos, sin] = [[-1, 0], [0, 1], [1, 0], [0, -1]][b.turn]; // biome-ignore format: a table
    const place = (x: number, z: number) => [b.x + half + x * cos + z * sin, b.y + half - x * sin + z * cos] as const;
    const row = Array.from({ length: 2 * half }, (_, i) => i + 0.5 - half);
    /** Whether there is water over the sand from the quay side of a hull at `z` to the outer end of the port. */
    const isDeep = (x: number, z: number, reach = 0.5) =>
      [-1, -0.5, 0, 0.5, 1].every((u) =>
        [z + 0.2, -half].every((v) => surfaceHeight(c.height, ...place(x + u * reach, v)) < DEEP),
      );
    const add = (kind: number, x: number, z: number, dx: number, dz: number) => {
      const [hull, seed] = [kind ? BOAT : FREIGHTER, hash2(b.x + 9 * x, b.y + 99 * z, 7)];
      const berth: Pose = [...place(x, z), dx * cos + dz * sin, dz * cos - dx * sin];
      // A boat keeps to the tile of its berth.
      const deep =
        z > -0.8 ? [] : row.filter((u) => (kind ? Math.abs(u - x) < 0.5 && isDeep(x, z, 0.1) : isDeep(u, z)));
      const own = deep.map((u) => place(u, 0.5 - half)).map((p) => tileAt(Math.floor(p[0]), Math.floor(p[1])));
      const still = { pose: berth, way: null, cusp: 0, ahead: true, plan: null, at: 0, speed: 0, shown, lost: false };
      this.ships.push({ hull, home: b, kind, seed, berth, own, wait: 6 + (kind ? 90 : 8) * seed, ...still });
    };
    // In shallow water the freighter lies a little further out, still in reach of the cranes.
    if (half === 2) add(0, -0.3, [-1.5, -0.5, 0.5].every((x) => isDeep(x, -1.4)) ? -1.4 : -1.7, 1, 0);
    for (let i = 0; half < 2 && i < 18; i++) {
      const [x, z] = [Math.floor(i / 6) - 1 + (i % 2 ? 0.155 : -0.155), 0.43 * (Math.floor(i / 2) % 3) - 0.85];
      // Those that go out lie with the bow to the shore, as they will when they are back.
      add(hash2(b.x + i, b.y, 1) < 0.4 ? 1 : 2, x, z, 0, z < -0.8 || i % 4 === 1 ? 1 : -1);
    }
  }

  /** Moves everything on by `dt` seconds, 0 in a pause. Ships at a berth appear and vanish all the same, in `fade`. */
  advance(c: City, dt: number, fade = dt): void {
    const isGone = (s: Ship) => c.buildings[s.home.id] !== s.home;
    for (const s of this.ships) {
      s.lost ||= isGone(s) || (s.way !== null && !s.home.powered);
      const past = s.way ? dt : fade;
      s.shown = clamp(s.shown + (s.lost ? -past / 1.5 : past), 0, 1);
      if (s.lost && s.shown === 0) Object.assign(s, { lost: false, way: null, pose: s.berth, speed: 0, wait: 30 });
      if (s.way) {
        s.speed += ((s.lost ? 0 : paceOf(s)) - s.speed) * Math.min(1, 3 * dt);
        s.at += s.speed * dt * 10 * s.hull.fine;
        s.pose = poseOf(s);
        if (s.at < s.way.length + reachOf(s)) continue;
        const rest = (s.kind ? 60 : 22) * (1 + hash2(this.trips, s.kind, 1));
        Object.assign(s, { way: null, speed: 0, wait: isHere(s) ? rest : 0.4 * rest });
      }
      if (!s.home.powered) s.plan = null;
      s.wait -= dt;
      if (s.wait < 0 && s.plan) this.leave(s, s.plan);
    }
    if (dt > 0) this.look();
    this.ships = this.ships.filter((s) => s.shown > 0 || !isGone(s));
  }

  /** Looks for a way for one ship at a time and in small steps, so that no frame comes late. */
  private look(): void {
    if (!this.search) {
      const ship = this.ships.find((s) => s.wait < 0 && s.own.length && !s.way && !s.plan && !s.lost && s.home.powered);
      if (!ship) return;
      const from = isHere(ship) ? ship.pose : ship.berth;
      this.search = { ship, steps: wayFrom(openFor(ship, this.water), ship.hull, from, this.trips++, !isHere(ship)) };
    }
    const { ship, steps } = this.search;
    const { done, value } = steps.next();
    if (!done) return;
    this.search = null;
    ship.plan = value;
    // If the way in is closed, a ship is just there one day.
    if (!value) Object.assign(ship, { wait: 60, lost: !isHere(ship) });
  }

  /** Lets a ship go, unless its way comes near that of another one. Then it waits. */
  private leave(s: Ship, way: Pose[]): void {
    s.wait = 4;
    const out = this.ships.filter((o) => o.way);
    if (out.length >= MOST || out.filter((o) => o.home === s.home).length >= MOST_OF_ONE) return;
    // Boats also keep out of the way of a freighter that waits, or it might wait forever.
    const first = s.kind ? this.ships.filter((o) => !o.kind && o.plan) : [];
    const isNear = (o: Ship) => {
      const room = 0.5 * (s.hull.length + o.hull.length) + 0.5;
      const rest = (o.way ?? o.plan!).filter((_, i) => i % 5 === 0 && (!o.way || i > o.at - 5));
      return way.some((p, i) => i % 5 === 0 && rest.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < room));
    };
    if ([...out, ...first].some(isNear)) return;
    const ahead = goesAhead(way[0], way[1]);
    const change = way.findIndex((p, i) => i > 1 && p !== way[i - 1] && goesAhead(way[i - 1], p) !== ahead);
    const cusp = change < 0 ? Infinity : change - 1;
    const seed = isHere(s) ? s.seed : hash2(this.trips, 0, 4);
    Object.assign(s, { way, cusp, ahead, seed, plan: null, at: -reachOf(s) });
  }
}
