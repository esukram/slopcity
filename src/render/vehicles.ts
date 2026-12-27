import { Color } from "three";
import { DX, DY, TILES, xOf, yOf } from "../sim/grid.ts";
import type { Instances } from "./instances.ts";

/** Connections and heights of all networks, shared by the static scene and the vehicles. */
export interface NetworkMaps {
  road: Uint8Array;
  rail: Uint8Array;
  highway: Uint8Array;
  loadRoad: Float32Array;
  loadRail: Float32Array;
  loadHighway: Float32Array;
  /** World height of the driving surface at a point. */
  surface(net: Net, tile: number, x: number, y: number): number;
}
export type Net = "road" | "rail" | "highway";

interface Vehicle {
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
}

const PAINT = [0xd3493b, 0x3f7fbe, 0xf3eee2, 0x3b424d, 0xf0bd45, 0x8fa3ad, 0x5c8a6c].map((h) => {
  const c = new Color(h);
  return [c.r, c.g, c.b] as const;
});

const LIMITS: Record<Net, number> = { road: 700, highway: 260, rail: 40 };
const LANE: Record<Net, number> = { road: 0.115, highway: 0.21, rail: 0 };

/** Cars, trucks and trains that follow the simulated load. They show traffic but do not affect it. */
export class Vehicles {
  private fleet: Vehicle[] = [];
  private maps: NetworkMaps | null = null;
  private wanted: Record<Net, number> = { road: 0, rail: 0, highway: 0 };
  /** Tiles repeated in proportion to their load, for spawning. */
  private readonly spawn: Record<Net, number[]> = { road: [], rail: [], highway: [] };

  update(maps: NetworkMaps): void {
    this.maps = maps;
    for (const net of ["road", "rail", "highway"] as const) {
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
      this.wanted[net] = Math.min(LIMITS[net], Math.round(total / (net === "rail" ? 160 : 11)));
    }
    this.fleet = this.fleet.filter((v) => maps[v.net][v.tile] & 15);
  }

  private loadOf(m: NetworkMaps, net: Net): Float32Array {
    return net === "road" ? m.loadRoad : net === "rail" ? m.loadRail : m.loadHighway;
  }

  advance(dt: number, out: Instances): void {
    const maps = this.maps;
    if (!maps) return;
    const count: Record<Net, number> = { road: 0, rail: 0, highway: 0 };
    this.fleet = this.fleet.filter((v) => {
      const load = this.loadOf(maps, v.net)[v.tile];
      // Jams slow everything down.
      const crowd = v.net === "road" ? Math.min(1, load / 130) : 0;
      v.t += dt * v.speed * (1 - 0.75 * crowd * crowd);
      if (v.t >= 1 && !this.enterNext(maps, v)) return false;
      count[v.net]++;
      return count[v.net] <= this.wanted[v.net] + 4;
    });
    for (const net of ["road", "rail", "highway"] as const) {
      for (let i = 0; i < 6 && count[net] < this.wanted[net]; i++, count[net]++) this.add(net, maps);
    }
    for (const v of this.fleet) this.draw(v, maps, out);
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
      model: net === "rail" ? "train" : roll < 0.8 ? "car" : roll < 0.95 ? "truck" : "coach",
      tint: PAINT[Math.floor(Math.random() * PAINT.length)],
      tile,
      from: (to + 2) % 4,
      to,
      t: Math.random(),
      speed: net === "highway" ? 2.6 : net === "rail" ? 1.7 : 1.1 + Math.random() * 0.4,
      seed: Math.random(),
    });
  }

  private enterNext(maps: NetworkMaps, v: Vehicle): boolean {
    const next = v.tile + DX[v.to] + DY[v.to] * 128;
    const mask = maps[v.net][next];
    if (next < 0 || next >= TILES || !(mask & 15)) return false;
    const back = (v.to + 2) % 4;
    const load = this.loadOf(maps, v.net);
    const to = pickArm(mask, back, (d) => 1 + load[next + DX[d] + DY[d] * 128]);
    if (to < 0) return false;
    v.tile = next;
    v.from = back;
    v.to = to;
    v.t -= 1;
    return true;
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
    const lane = LANE[v.net];
    const x = xOf(v.tile) + 0.5 + px - dy * lane;
    const z = yOf(v.tile) + 0.5 + py + dx * lane;
    const y = maps.surface(v.net, v.tile, x, z);
    const ahead = maps.surface(v.net, v.tile, x + dx * 0.08, z + dy * 0.08);
    const rise = (ahead - y) / 0.08;
    out.add(v.model, {
      x,
      y,
      z,
      turn: Math.atan2(-dy, dx),
      tilt: [dx * rise, dy * rise],
      tint: v.tint,
      seed: v.seed,
      powered: 1,
      abandoned: 0,
      occupancy: 1,
    });
  }
}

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
