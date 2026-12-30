import { DoubleSide, MathUtils, Mesh, MeshBasicMaterial, Quaternion, Raycaster, Triangle, Vector3 } from "three";
import { modelFor } from "../models/catalogue.ts";
import { Facade } from "../models/kit.ts";
import { WATER_Y } from "./constants.ts";
import type { Instance, Instances } from "./instances.ts";
import type { Particles } from "./particles.ts";

/** Pieces in the whole city. */
export const MOST = 400;
const GRAVITY = 7;
/** How far a piece still has to turn when it breaks off, hits the ground, hits it again and comes to rest. */
const LEFT = [1, 0.26, 0.06, 0];
const UP = new Vector3(0, 1, 0);
/** Slowest, fastest, most upwards, smallest and largest. Bits of the bulldozer just drop. */
const KINDS = { calm: [0.1, 0.4, 0.5, 0.06, 0.15], bit: [0.4, 2, 2.4, 0.06, 0.15], slab: [0.3, 0.8, 1, 0.2, 0.42] };
const SOLID = new MeshBasicMaterial({ side: DoubleSide });

/** Its whole way is settled when it breaks off. Slabs fall steeply, hardly bounce, raise dust and show windows. */
interface Piece {
  look: Instance;
  size: Vector3;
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

const isSlab = (p: Piece) => p.size.x > 0.17;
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
  breakOff(now: number, key: string, b: Instance, heavy: boolean, tips: Vector3, place: (p: Vector3) => Vector3) {
    const { main, height } = modelFor(key);
    const { position, color, wall } = main.attributes;
    const n = 3 * Math.floor((Math.random() * position.count) / 3);
    const t = new Triangle().setFromAttributeAndIndices(position, n, n + 1, n + 2);
    if (wall.getZ(n) === Facade.foliage || t.a.y + t.b.y + t.c.y < 0.2 || Math.random() > 4 * t.getArea()) return false;
    const spot = new Vector3().lerpVectors(t.a, t.b, Math.random()).lerp(t.c, 1 - Math.sqrt(Math.random()));
    const face = t.getNormal(new Vector3());
    const [at, out] = [place(spot.clone()), face.clone().applyAxisAngle(UP, b.turn)];
    const high = at.y - this.floor(at.x, at.z);
    const chance = Math.max(0.15, 1 + 0.8 * out.dot(tips) - 0.5 * out.y) / (0.6 + high);
    if (!(high > 0.03 && Math.random() < chance)) return false;
    // Not from inside, like a ceiling below its roof: from there, the way out passes more surfaces from behind.
    const hits = new Raycaster(spot, face, 0.0001).intersectObject(new Mesh(main, SOLID));
    if (hits.reduce((sum, hit) => sum + Math.sign(hit.face!.normal.dot(face)), 0) > 0) return false;
    const big = heavy && Math.random() < 0.3;
    const [slow, fast, up, least, most] = KINDS[big ? "slab" : heavy ? "bit" : "calm"];
    const x = Math.min(0.9 * Math.sqrt(t.getArea()), 0.45 * height, 1.6 * high, between(least, most));
    const isRoof = out.y > 0.7;
    const v = (isRoof ? at.clone().sub(b) : out).setY(0).setLength(between(slow, fast));
    v.applyAxisAngle(UP, between(-0.7, 0.7)).addScaledVector(tips, 0.4).setY(between(0, up));
    const turns = (v.y + Math.sqrt(v.y ** 2 + 2 * GRAVITY * high)) * (big ? 0.13 : between(0.17, 0.37));
    const [red, green, blue] = b.tint.map((k, j) => color.getComponent(n, j) * (wall.getW(n) ? k : 1));
    const facade = big && wall.getZ(n) < Facade.beacon ? wall.getZ(n) : Facade.none;
    const p: Piece = {
      look: { ...b, tint: [red, green, blue], powered: 0, sunk: facade },
      size: new Vector3(x, x * between(0.14, 0.32), x * between(0.45, 1)),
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
    [p.path.length, p.times.length, p.sinksAt] = [1, 1, 0];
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
      if (p.level === WATER_Y) p.sinksAt ||= p.times[hop];
      v.set(0.45 * v.x, (GRAVITY * t - v.y) * (isSlab(p) ? 0.2 : 0.33), 0.45 * v.z);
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
    p.sinksAt ||= p.times[3] + between(1.2, 3.2);
    return true;
  }

  /** Draws all pieces as they are at `now`. */
  update(now: number, dt: number, particles: Particles, out: Instances): void {
    this.live = this.live.filter((p) => now < p.sinksAt + 1.2);
    for (const p of particles.points.visible ? this.live : []) {
      // It sinks at once where the player builds or shapes the land.
      const moved = now > p.times[3] ? this.floor(p.path[3].x, p.path[3].z) - p.level : 0;
      if (moved !== 0) p.sinksAt = Math.min(p.sinksAt, now);
      const when = Math.min(now, p.sinksAt, p.times[3]);
      const hop = p.times.findLastIndex((t, k) => k < 3 && t <= when);
      const t = MathUtils.inverseLerp(p.times[hop], p.times[hop + 1], when);
      const at = p.path[hop].clone().lerp(p.path[hop + 1], t);
      at.y += (GRAVITY / 2) * (when - p.times[hop]) * (p.times[hop + 1] - when) + (moved || 0);
      if (now > p.sinksAt) at.y -= ((now - p.sinksAt) / 1.2) ** 2 * (2.2 * lift(p, 0) + 0.03);
      const pose = { q: turned(p, LEFT[hop] + (LEFT[hop + 1] - LEFT[hop]) * t), size: p.size };
      out.add("piece", { ...p.look, x: at.x, y: at.y, z: at.z, pose });
      if (isSlab(p) && hop === 1 && now - dt < p.times[1]) particles.emit("burst", at.x, at.y, at.z, 2 * p.size.x);
    }
  }
}
