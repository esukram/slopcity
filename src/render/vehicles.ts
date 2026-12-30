import { Color } from "three";
import { OUTER_LANE, rampProfile, TURN_LENGTH } from "../models/structures.ts";
import { DX, DY, inMap, NEXT, SIZE, TILES, tileAt, xOf, yOf } from "../sim/grid.ts";
import type { Instances } from "./instances.ts";
import type { SharedUniforms } from "./uniforms.ts";
import { VehicleLights } from "./vehicle-lights.ts";

/** Connections and heights of all networks, shared by the static scene and the vehicles. */
export interface NetworkMaps {
  road: Uint8Array;
  rail: Uint8Array;
  highway: Uint8Array;
  /** Direction from a ramp tile to its highway plus 1, 0 for other tiles. */
  ramp: Uint8Array;
  loadRoad: Float32Array;
  loadRail: Float32Array;
  loadHighway: Float32Array;
  subway: Uint8Array;
  loadSubway: Float32Array;
  /** World height of the driving surface at a point. */
  surface(net: Net, tile: number, x: number, y: number): number;
}
export type Net = "road" | "rail" | "highway" | "subway";
const NETS: readonly Net[] = ["road", "rail", "highway", "subway"];
const onTracks = (net: Net): boolean => net === "rail" || net === "subway";

export interface Vehicle {
  net: Net;
  model: string;
  tint: readonly [number, number, number];
  tile: number;
  from: number;
  to: number;
  /** Progress through the tile, 0..1. */
  t: number;
  speed: number;
  seed: number;
  inner: boolean;
  /** 1 on the way up a ramp, -1 on the way down. */
  climb: -1 | 0 | 1;
}

const PAINT = [0xd3493b, 0x3f7fbe, 0xf3eee2, 0x3b424d, 0xf0bd45, 0x8fa3ad, 0x5c8a6c].map((h) => {
  const c = new Color(h);
  return [c.r, c.g, c.b] as const;
});

const LIMITS: Record<Net, number> = { road: 700, highway: 260, rail: 40, subway: 40 };
const EXTRA_PER_NET = 4;
const LANE: Record<Net, number> = { road: 0.115, highway: OUTER_LANE, rail: 0, subway: 0 };

/** Cars, trucks and trains that follow the simulated load. They show traffic but do not affect it. */
export class Vehicles {
  readonly lights: VehicleLights;
  private fleet: Vehicle[] = [];
  private maps: NetworkMaps | null = null;
  private wanted: Record<Net, number> = { road: 0, rail: 0, highway: 0, subway: 0 };
  /** Tiles repeated in proportion to their load, for spawning. */
  private readonly spawn: Record<Net, number[]> = { road: [], rail: [], highway: [], subway: [] };

  constructor(shared: SharedUniforms) {
    this.lights = new VehicleLights(shared, LIMITS.road + LIMITS.highway + 2 * EXTRA_PER_NET);
  }

  update(maps: NetworkMaps): void {
    this.maps = maps;
    for (const net of NETS) {
      const load = this.loadOf(maps, net);
      const mask = maps[net];
      const spots: number[] = [];
      let total = 0;
      for (let t = 0; t < TILES; t++) {
        if ((mask[t] & 15) === 0 || load[t] < 0.4) continue;
        total += Math.min(load[t], 140);
        for (let n = Math.ceil(Math.min(load[t], 140) / 14); n > 0; n--) spots.push(t);
      }
      this.spawn[net] = spots;
      // A line in use always shows at least one train.
      this.wanted[net] = Math.min(
        LIMITS[net],
        onTracks(net) && total > 0 ? Math.max(1, Math.round(total / 160)) : Math.round(total / 11),
      );
    }
    this.fleet = this.fleet.filter((v) => maps[v.net][v.tile] & 15);
  }

  private loadOf(m: NetworkMaps, net: Net): Float32Array {
    return { road: m.loadRoad, rail: m.loadRail, highway: m.loadHighway, subway: m.loadSubway }[net];
  }

  /** Moves everything. Subway trains go to `below`, which is only shown in the underground view. */
  advance(dt: number, out: Instances, below: Instances): void {
    const maps = this.maps;
    if (!maps) return;
    const count: Record<Net, number> = { road: 0, rail: 0, highway: 0, subway: 0 };
    this.fleet = this.fleet.filter((v) => {
      const load = this.loadOf(maps, v.net)[v.tile];
      // Jams slow everything down.
      const crowd = v.net === "road" ? Math.min(1, load / 130) : 0;
      v.t += dt * v.speed * (1 - 0.75 * crowd * crowd);
      if (v.t >= 1 && !this.enterNext(maps, v)) return false;
      count[v.net]++;
      return count[v.net] <= this.wanted[v.net] + EXTRA_PER_NET;
    });
    for (const net of NETS) {
      for (let i = 0; i < 6 && count[net] < this.wanted[net]; i++, count[net]++) this.add(net, maps);
    }
    this.lights.begin(count.road + count.highway > 0);
    for (const v of this.fleet) this.draw(v, maps, v.net === "subway" ? below : out);
  }

  private add(net: Net, maps: NetworkMaps): void {
    const spots = this.spawn[net];
    if (spots.length === 0) return;
    const tile = spots[Math.floor(Math.random() * spots.length)];
    const to = pickArm(maps[net][tile], -1, () => 1);
    if (to < 0) return;
    const roll = Math.random();
    this.fleet.push({
      net,
      model: onTracks(net) ? "carriage" : roll < 0.8 ? "car" : roll < 0.95 ? "truck" : "coach",
      tint: PAINT[Math.floor(Math.random() * PAINT.length)],
      tile,
      from: (to + 2) % 4,
      to,
      t: Math.random(),
      speed: net === "highway" ? 2.6 : onTracks(net) ? 1.7 : 1.1 + Math.random() * 0.4,
      seed: Math.random(),
      inner: net === "highway" && Math.random() < 0.5,
      climb: 0,
    });
  }

  /** Moves a vehicle to the next tile. Returns false when it leaves the map or has nowhere to go. */
  private enterNext(maps: NetworkMaps, v: Vehicle): boolean {
    const next = NEXT[v.tile * 4 + v.to];
    if (next < 0) return false;
    const back = (v.to + 2) % 4;
    const remaining = (v.t - 1) / v.speed;
    const joining = v.climb === 1;
    const leaving = v.net === "highway" && maps.ramp[next] - 1 === back;
    if (joining) v.net = "highway";
    if (leaving) v.net = "road";
    v.climb = leaving ? -1 : 0;
    const mask = maps[v.net][next] & 15;
    if (mask === 0) return false;
    const right = (v.to + 1) % 4;
    let to: number;
    if (joining || leaving) {
      // Join the near carriageway or continue straight at a highway end.
      to = joining && mask & (1 << right) ? right : v.to;
      if (!(mask & (1 << to))) return false;
      if (leaving) v.speed = 1.3;
    } else {
      const load = this.loadOf(maps, v.net);
      to = pickArm(mask, back, (d) => 1 + load[Math.max(0, NEXT[next * 4 + d])]);
      if (to < 0 || (to === back && isBorder(next))) return false;
      if (v.net === "road" && maps.ramp[next] - 1 === v.to) {
        const highway = NEXT[next * 4 + v.to];
        const onward = (1 << right) | (1 << v.to);
        if (maps.highway[highway] & onward && Math.random() < this.rampShare(maps, next, highway)) {
          to = v.to;
          v.climb = 1;
        }
      } else if (v.net === "highway" && !v.inner) {
        const ahead = NEXT[next * 4 + v.to];
        const exit = to === back && ahead >= 0 && maps.ramp[ahead] - 1 === back ? v.to : right;
        const ramp = NEXT[next * 4 + exit];
        if (
          ramp >= 0 &&
          maps.ramp[ramp] - 1 === (exit + 2) % 4 &&
          maps.road[ramp] & (1 << exit) &&
          Math.random() < this.rampShare(maps, ramp, next)
        )
          to = exit;
      }
    }
    if (v.net === "highway") {
      // The short outside arc takes only a fraction of a tile even at ramp speed.
      v.speed = to === right && !v.inner ? 1.2 / TURN_LENGTH : 2.6;
    }
    v.tile = next;
    v.from = back;
    v.to = to;
    v.t = remaining * v.speed;
    return true;
  }

  /** How many vehicles change between road and highway, judged by the load of both. */
  private rampShare(maps: NetworkMaps, road: number, highway: number): number {
    const fast = maps.loadHighway[highway];
    return fast < 0.4 ? 0 : Math.min(0.7, Math.max(0.2, fast / (fast + maps.loadRoad[road])));
  }

  private draw(v: Vehicle, maps: NetworkMaps, out: Instances): void {
    // Quadratic curve from the entry edge over the centre to the exit edge.
    const ax = DX[v.from] * 0.5;
    const ay = DY[v.from] * 0.5;
    const bx = DX[v.to] * 0.5;
    const by = DY[v.to] * 0.5;
    const s = v.t;
    const px = (1 - s) * (1 - s) * ax + s * s * bx;
    const py = (1 - s) * (1 - s) * ay + s * s * by;
    let dx = -2 * (1 - s) * ax + 2 * s * bx;
    let dy = -2 * (1 - s) * ay + 2 * s * by;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    const lane = v.inner ? 0.14 : LANE[v.net];
    let x = xOf(v.tile) + 0.5 + px - dy * lane;
    let z = yOf(v.tile) + 0.5 + py + dx * lane;
    let height = 0;
    let grade = 0;
    if (v.climb) {
      // Both slip roads use the same uphill profile, mirrored about the road.
      const ramp = rampProfile(v.climb === 1 ? s : 1 - s);
      x -= dy * (ramp.lane - lane);
      z += dx * (ramp.lane - lane);
      const turn = v.climb * ramp.steer;
      const length = Math.hypot(1, turn);
      [dx, dy] = [(dx - dy * turn) / length, (dy + dx * turn) / length];
      height = ramp.height;
      grade = (v.climb * ramp.grade) / length;
    } else if (v.net === "highway" && v.to === (v.from + 3) % 4) {
      // A circle about the shared corner meets both lanes with the correct tangent.
      const angle = (s * Math.PI) / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      dx = -DX[v.from] * cos + DX[v.to] * sin;
      dy = -DY[v.from] * cos + DY[v.to] * sin;
      x = xOf(v.tile) + 0.5 + ax + bx + dy * (0.5 - lane);
      z = yOf(v.tile) + 0.5 + ay + by - dx * (0.5 - lane);
    }
    if (onTracks(v.net)) {
      this.drawTrain(v, maps, out, x, z, dx, dy);
      return;
    }
    const { y, rise } = this.rest(v, maps, x, z, dx, dy, v.model === "car" ? 0.075 : 0.135);
    height += y;
    grade += rise;
    this.lights.add(v, maps, x, height, z, dx, grade, dy);
    this.place(v, out, x, height, z, dx, dy, grade);
  }

  /** Two cars, so that a train bends over a bridge. */
  private drawTrain(v: Vehicle, maps: NetworkMaps, out: Instances, x: number, z: number, dx: number, dz: number): void {
    // Drawn larger below ground, where nothing else competes with them.
    const scale = v.net === "subway" ? 1.5 : 1;
    for (const at of [-0.26 * scale, 0.26 * scale]) {
      const px = x + dx * at;
      const pz = z + dz * at;
      const { y, rise } = this.rest(v, maps, px, pz, dx, dz, 0.24 * scale);
      this.place(v, out, px, y, pz, dx, dz, rise, scale);
    }
  }

  /** Height and grade of a body that rests on its nose and tail, so that neither cuts into a slope or a deck. */
  private rest(
    v: Vehicle,
    maps: NetworkMaps,
    x: number,
    z: number,
    dx: number,
    dz: number,
    half: number,
  ): { y: number; rise: number } {
    const road = (at: number) => {
      const px = x + dx * at;
      const pz = z + dz * at;
      const [tx, tz] = [Math.floor(px), Math.floor(pz)];
      return maps.surface(v.net, inMap(tx, tz) ? tileAt(tx, tz) : v.tile, px, pz);
    };
    const front = road(half);
    const rear = road(-half);
    // On a crest the road rises between them.
    return { y: Math.max((front + rear) / 2, road(0)), rise: (front - rear) / (2 * half) };
  }

  private place(
    v: Vehicle,
    out: Instances,
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    rise: number,
    scale = 1,
  ): void {
    out.add(v.model, {
      x,
      y,
      z,
      turn: Math.atan2(-dz, dx),
      tilt: [dx * rise, dz * rise],
      scale,
      tint: v.tint,
      seed: v.seed,
      powered: 1,
      abandoned: 0,
      occupancy: 1,
    });
  }
}

const isBorder = (t: number): boolean => xOf(t) === 0 || yOf(t) === 0 || xOf(t) === SIZE - 1 || yOf(t) === SIZE - 1;

/** Weighted choice among open arms; turning back only at dead ends. */
function pickArm(mask: number, back: number, weight: (d: number) => number): number {
  let total = 0;
  for (let d = 0; d < 4; d++) if (mask & (1 << d) && d !== back) total += weight(d);
  if (total === 0) return back >= 0 && mask & (1 << back) ? back : -1;
  let r = Math.random() * total;
  for (let d = 0; d < 4; d++) {
    if (!(mask & (1 << d)) || d === back) continue;
    r -= weight(d);
    if (r <= 0) return d;
  }
  return -1;
}
