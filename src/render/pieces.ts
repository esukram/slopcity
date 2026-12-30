import { Quaternion, Triangle, Vector3 } from "three";
import { modelFor } from "../models/catalogue.ts";
import { Facade } from "../models/kit.ts";
import { WATER_Y } from "./constants.ts";
import type { Instance, Instances } from "./instances.ts";
import type { Particles } from "./particles.ts";

/** Pieces in the whole city. */
export const MOST = 700;
const GRAVITY = 7;
/** How far a piece still has to turn when it breaks off, hits the ground, hits it again and comes to rest. */
const LEFT = [1, 0.26, 0.06, 0];
const UP = new Vector3(0, 1, 0);

/** Its whole way is settled when it breaks off. Slabs fall steeply, hardly bounce, raise dust and show windows. */
interface Piece {
  look: Instance;
  size: Vector3;
  isSlab: boolean;
  /** The places of `LEFT`, with their times in uTime and the height of the ground at the last one. */
  path: Vector3[];
  times: number[];
  level: number;
  /** Its outside faces outwards at first. It turns by `angle` around `axis` and ends up `flat` on the ground. */
  axis: Vector3;
  angle: number;
  flat: Quaternion;
  sinksAt: number;
}

const between = (a: number, b: number) => a + (b - a) * Math.random();
const turned = (p: Piece, left: number) => new Quaternion().setFromAxisAngle(p.axis, p.angle * left).multiply(p.flat);

/** How high the middle of a piece lies above ground that it touches. `normal` points away from the ground. */
function lift(p: Piece, left: number, normal = UP): number {
  const { x, y, z } = normal.clone().applyQuaternion(turned(p, left).invert());
  return (0.4 * (Math.abs(x) * p.size.x + Math.abs(z) * p.size.z) + 0.5 * Math.abs(y) * p.size.y) / normal.y;
}

/** Chunks that break off falling buildings, fly in arcs, tumble, bounce and sink into the rubble. */
export class Pieces {
  live: Piece[] = [];
  /** `floor` gives the height of what a piece can fall on: `WATER_Y` for water, where it sinks, NaN for a building. */
  constructor(private readonly floor: (x: number, z: number) => number) {}

  /** Tries any place but plants and the lot. Large and low ones do best, on the side to which it `tips`. */
  breakOff(now: number, key: string, b: Instance, heavy: boolean, tips: Vector3, place: (p: Vector3) => void): boolean {
    const { main, height } = modelFor(key);
    const { position, color, wall } = main.attributes;
    const n = 3 * Math.floor((Math.random() * position.count) / 3);
    const t = new Triangle().setFromAttributeAndIndices(position, n, n + 1, n + 2);
    if (wall.getZ(n) === Facade.foliage || Math.max(t.a.y, t.b.y, t.c.y) < 0.08 || Math.random() > 4 * t.getArea())
      return false;
    for (const p of [t.a, t.b, t.c]) place(p);
    const at = new Vector3().lerpVectors(t.a, t.b, Math.random()).lerp(t.c, 1 - Math.sqrt(Math.random()));
    const out = t.getNormal(new Vector3());
    const high = at.y - this.floor(at.x, at.z);
    const chance = Math.max(0.15, 1 + 0.8 * out.dot(tips) - 0.5 * out.y) / (0.6 + high);
    if (!(high > 0.03 && Math.random() < chance)) return false;
    const isSlab = heavy && Math.random() < 0.3;
    const x = Math.min(0.9 * Math.sqrt(t.getArea()), 0.45 * height, isSlab ? between(0.2, 0.42) : between(0.06, 0.15));
    const isRoof = out.y > 0.7;
    if (isRoof) out.set(at.x - b.x, 0, at.z - b.z);
    const [slow, fast, up] = !heavy ? [0.1, 0.4, 0.5] : isSlab ? [0.3, 0.8, 1] : [0.4, 2, 2.4];
    const v = out.setY(0).setLength(between(slow, fast));
    v.applyAxisAngle(UP, between(-0.7, 0.7)).addScaledVector(tips, 0.4).setY(between(0, up));
    const turns = (v.y + Math.sqrt(v.y ** 2 + 2 * GRAVITY * high)) * (isSlab ? 0.13 : between(0.17, 0.37));
    const [red, green, blue] = b.tint.map((k, j) => color.getComponent(n, j) * (wall.getW(n) ? k : 1));
    const facade = isSlab && wall.getZ(n) < Facade.beacon ? wall.getZ(n) : Facade.none;
    const p: Piece = {
      look: { ...b, tint: [red, green, blue], powered: 0, sunk: facade },
      size: new Vector3(x, x * between(0.14, 0.32), x * between(0.45, 1)),
      isSlab,
      path: [at],
      times: [now],
      axis: UP.clone().cross(v).normalize(),
      angle: (isRoof ? 0 : Math.PI / 2) - 2 * Math.PI * Math.round(turns),
      flat: new Quaternion(),
      level: 0,
      sinksAt: 0,
    };
    // If a building is in the way, it falls closer to its own.
    if ([1, 0.45, 0.15, 0].some((k) => this.fly(p, new Vector3(k * v.x, v.y, k * v.z)))) this.live.push(p);
    return true;
  }

  /** Works out the way of a piece to its rest. False if a building is in the way. */
  private fly(p: Piece, v: Vector3): boolean {
    p.path.length = p.times.length = 1;
    for (let hop = 1; hop <= 3; hop++) {
      const at = new Vector3();
      const high = lift(p, LEFT[hop]);
      let t = 0;
      do {
        t += 0.03;
        at.copy(p.path[hop - 1]).addScaledVector(v, t).y -= (GRAVITY / 2) * t * t;
        p.level = this.floor(at.x, at.z);
        if (Number.isNaN(p.level)) return false;
      } while (at.y > p.level + high);
      p.path.push(at.setY(p.level + high));
      p.times.push(p.times[hop - 1] + t);
      const up = p.level === WATER_Y ? 0 : (GRAVITY * t - v.y) * (p.isSlab ? 0.2 : 0.33);
      v.multiplyScalar(up && 0.45).setY(up);
    }
    // It ends up almost flat, also on a slope, and sometimes on its face.
    const { x, z } = p.path[3];
    const fall = (dx: number, dz: number) => (this.floor(x - dx, z - dz) - this.floor(x + dx, z + dz)) / 0.06 || 0;
    const slope = new Vector3(fall(0.03, 0), 1, fall(0, 0.03)).normalize();
    const over = Math.random() < 0.4;
    if (over) p.angle += Math.PI;
    const normal = new Vector3(between(-0.2, 0.2), 0, between(-0.2, 0.2)).add(slope).setLength(over ? -1 : 1);
    p.flat.setFromAxisAngle(UP, between(0, 6.3)).premultiply(new Quaternion().setFromUnitVectors(UP, normal));
    for (let i = 1; i <= 3; i++) p.path[i].y = this.floor(p.path[i].x, p.path[i].z) + lift(p, LEFT[i], slope);
    p.sinksAt = p.times[3] + (p.level === WATER_Y ? 0 : between(1.2, 3.2));
    return true;
  }

  /** Draws all pieces as they are at `now`. */
  update(now: number, dt: number, particles: Particles, out: Instances): void {
    this.live = this.live.filter((p) => now < p.sinksAt + 1.2);
    for (const p of particles.points.visible ? this.live : []) {
      const level = this.floor(p.path[3].x, p.path[3].z);
      // It sinks at once where something is being built, and stays on the ground when the player shapes the land.
      if (now > p.times[3] && Number.isNaN(level)) p.sinksAt = Math.min(p.sinksAt, now);
      const hop = p.times.findLastIndex((t, k) => k < 3 && t <= now);
      const time = p.times[hop + 1] - p.times[hop];
      const t = Math.min(1, (now - p.times[hop]) / time);
      const at = p.path[hop].clone().lerp(p.path[hop + 1], t);
      at.y += (GRAVITY / 2) * time * time * t * (1 - t) + (level - p.level || 0);
      if (now > p.sinksAt) at.y -= ((now - p.sinksAt) / 1.2) ** 2 * (2.2 * lift(p, 0) + 0.03);
      const pose = { q: turned(p, LEFT[hop] + (LEFT[hop + 1] - LEFT[hop]) * t), size: p.size };
      out.add("piece", { ...p.look, x: at.x, y: at.y, z: at.z, pose });
      if (p.isSlab && hop === 1 && now - dt < p.times[1]) particles.emit("burst", at.x, at.y, at.z, 2 * p.size.x);
    }
  }
}
