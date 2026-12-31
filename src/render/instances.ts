import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Quaternion,
  Sphere,
  Vector3,
} from "three";
import type { Model } from "../models/kit.ts";
import type { Sight } from "./sight.ts";

export interface Instance {
  /** World position of the footprint centre. */
  x: number;
  y: number;
  z: number;
  /** Rotation around the vertical axis in radians. */
  turn: number;
  scale?: number;
  /** Stretches the model along its x axis. */
  stretch?: number;
  /** Scales the height only. */
  tall?: number;
  /** Rotation around the model's z axis, for rotors. */
  roll?: number;
  /** Leans the model along the ground slope: rise per unit in x and z. */
  tilt?: readonly [number, number];
  /** Tips a collapsing building over: shift per unit of height in x and z. */
  lean?: readonly [number, number];
  /** How deep a rising or falling building stands in the ground, before scaling. */
  sunk?: number;
  /** How much of its lot is bare soil, 0 to 1. From there to 2 the soil breaks up and leaves the ground free. */
  soil?: number;
  /** How far a collapsing building is broken open, 0 to 1. */
  broken?: number;
  /** Direction and size of a piece of a building. Then `sunk` is the facade of its outside. */
  pose?: { q: Quaternion; size: Vector3 };
  tint: readonly [number, number, number];
  seed: number;
  powered: number;
  abandoned: number;
  occupancy: number;
}

/** Per instance: matrix, tint and state as the shaders read them. */
type Rows = readonly [Float32Array, Float32Array, Float32Array];
const WIDTHS = [16, 4, 4] as const;
const [NONE, VIEW, CASTS] = [0, 1, 2];

interface Pool {
  model: Model;
  meshes: InstancedMesh[];
  capacity: number;
  count: number;
  /** All instances. The meshes draw them directly, or copies of those in sight. */
  rows: Rows;
  drawn: readonly InstancedBufferAttribute[];
  /** For pools that skip what is out of sight. */
  cull?: {
    /** Around the model, and around every instance: centre and radius. */
    bounds: Sphere;
    spheres: Float32Array;
    /** Whether each one is in view, only throws a shadow into it, or neither. */
    places: Uint8Array;
    /** How many of the drawn ones are in view. The others only throw shadows into it. */
    seen: number;
  };
}

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

/** For every corner of every triangle the first vertex that is the same in all `names`. So the GPU works out each only once. */
function weld(g: BufferGeometry, names: readonly string[]): number[] {
  const first = new Map<string, number>();
  const parts = names.map((name) => g.getAttribute(name));
  return Array.from({ length: parts[0].count }, (_, i) => {
    const key = parts.flatMap((a) => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k))).join();
    if (!first.has(key)) first.set(key, i);
    return first.get(key)!;
  });
}

/** One pool of instances per model. Usage: `begin()`, any number of `add()`, `end()`. */
export class Instances {
  readonly group = new Group();
  private readonly props = new Group();
  private readonly pools = new Map<string, Pool>();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly spin = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly ball = new Sphere();
  /** The step of `Sight` for which the meshes are filled, and how deep the group had sunk. */
  private filled = -1;
  private sunk = 0;

  /** Sets that `cull` hold many instances that seldom change. They need a call of `look` before each frame. */
  constructor(
    private readonly material: Material,
    private readonly modelOf: (key: string) => Model,
    private readonly shadow?: Material,
    private readonly cull = false,
  ) {
    this.group.add(this.props);
  }

  /** `sunk` lets them sink into the ground or the building that they belong to. */
  showProps(visible: boolean, sunk = 0): void {
    this.props.visible = visible;
    this.props.position.y = -sunk;
  }

  begin(): void {
    for (const pool of this.pools.values()) pool.count = 0;
  }

  add(key: string, i: Instance): void {
    let pool = this.pools.get(key);
    if (!pool) {
      pool = this.allocate(this.modelOf(key), 16);
      this.pools.set(key, pool);
    } else if (pool.count === pool.capacity) {
      const grown = this.allocate(pool.model, pool.capacity * 2);
      for (const [k, row] of pool.rows.entries()) grown.rows[k].set(row);
      if (pool.cull) grown.cull?.spheres.set(pool.cull.spheres);
      grown.count = pool.count;
      this.release(pool);
      pool = grown;
      this.pools.set(key, pool);
    }
    const scale = i.scale ?? 1;
    this.s.set(scale * (i.stretch ?? 1), scale * (i.tall ?? 1), scale);
    this.q.setFromAxisAngle(UP, i.turn);
    if (i.roll) this.q.multiply(this.spin.setFromAxisAngle(FORWARD, i.roll));
    this.m.compose(this.p.set(i.x, i.y, i.z), i.pose?.q ?? this.q, i.pose?.size ?? this.s);
    if (i.tilt) {
      const e = this.m.elements;
      e[1] += i.tilt[0] * e[0] + i.tilt[1] * e[2];
      e[9] += i.tilt[0] * e[8] + i.tilt[1] * e[10];
    }
    if (i.lean) {
      const e = this.m.elements;
      e[4] += i.lean[0] * e[5];
      e[6] += i.lean[1] * e[5];
    }
    const [matrix, tint, state] = pool.rows;
    const n = pool.count++;
    this.m.toArray(matrix, n * 16);
    const rise = (i.sunk ?? 0) + 16 * Math.floor(64 * (i.soil ?? 0));
    tint.set(i.tint, n * 4);
    tint[n * 4 + 3] = rise;
    const power = i.powered + 2 * Math.floor(64 * (i.broken ?? 0));
    state.set([i.seed, power, i.abandoned, i.occupancy], n * 4);
    if (!pool.cull) return;
    const { center, radius } = this.ball.copy(pool.cull.bounds).applyMatrix4(this.m);
    pool.cull.spheres.set([center.x, center.y, center.z, i.tilt ? 1.2 * radius : radius], n * 4);
  }

  end(): void {
    this.filled = -1;
    for (const pool of this.pools.values()) if (!pool.cull) this.show(pool, pool.count);
  }

  /** Fills the meshes with what is in sight, if that has changed. */
  look(sight: Sight): void {
    if (this.filled === sight.version && this.sunk === this.group.position.y) return;
    this.filled = sight.version;
    this.sunk = this.group.position.y;
    for (const pool of this.pools.values()) this.select(pool, sight);
  }

  private select(pool: Pool, { view, light }: Sight): void {
    const { cull, rows, drawn, count } = pool;
    if (!cull) return;
    const { spheres, places } = cull;
    const { ball } = this;
    for (let i = 0; i < count; i++) {
      ball.center.set(spheres[i * 4], spheres[i * 4 + 1] + this.sunk, spheres[i * 4 + 2]);
      ball.radius = spheres[i * 4 + 3];
      places[i] = view.frustum.intersectsSphere(ball) ? VIEW : light.frustum.intersectsSphere(ball) ? CASTS : NONE;
    }
    let n = 0;
    for (const place of [VIEW, CASTS]) {
      for (let i = 0; i < count; i++) {
        if (places[i] !== place) continue;
        // Neighbours on the map mostly follow each other, so whole runs can be copied.
        const start = i;
        while (i < count && places[i] === place) i++;
        WIDTHS.forEach((w, k) => {
          (drawn[k].array as Float32Array).set(rows[k].subarray(start * w, i * w), n * w);
        });
        n += i - start;
      }
      if (place === VIEW) cull.seen = n;
    }
    this.show(pool, n);
    // Props throw no shadows.
    for (const prop of pool.meshes.slice(1)) prop.visible = cull.seen > 0;
  }

  private show({ meshes, drawn }: Pool, count: number): void {
    for (const [k, attribute] of drawn.entries()) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * WIDTHS[k]);
      attribute.needsUpdate = count > 0;
    }
    for (const mesh of meshes) {
      mesh.count = count;
      mesh.visible = count > 0;
    }
  }

  private allocate(model: Model, capacity: number): Pool {
    const drawn = WIDTHS.map((w) =>
      new InstancedBufferAttribute(new Float32Array(capacity * w), w).setUsage(DynamicDrawUsage),
    );
    const rowsOf = (k: number) =>
      this.cull ? new Float32Array(capacity * WIDTHS[k]) : (drawn[k].array as Float32Array);
    const pool: Pool = { model, meshes: [], capacity, count: 0, rows: [rowsOf(0), rowsOf(1), rowsOf(2)], drawn };
    if (this.cull) {
      const bounds = new Sphere();
      for (const g of [model.main, model.props]) {
        if (!g) continue;
        if (!g.boundingSphere) g.computeBoundingSphere();
        if (g.boundingSphere) bounds.union(g.boundingSphere);
      }
      pool.cull = { bounds, spheres: new Float32Array(capacity * 4), places: new Uint8Array(capacity), seen: 0 };
    }
    const make = (source: BufferGeometry, isProp: boolean) => {
      const geometry = source.clone();
      const corners = weld(source, ["position", "normal", "color", "wall"]);
      // Shadows know no colours, and only rising buildings need normals. Their corners follow in the same index.
      const casters = isProp ? [] : weld(source, this.cull ? ["position", "wall"] : ["position", "normal", "wall"]);
      geometry.setIndex([...corners, ...casters]);
      geometry.setDrawRange(0, corners.length);
      geometry.setAttribute("iTint", drawn[1]);
      geometry.setAttribute("iState", drawn[2]);
      const mesh = new InstancedMesh(geometry, this.material, 0);
      mesh.instanceMatrix = drawn[0];
      // The bounds of the model say nothing about where its instances are.
      mesh.frustumCulled = false;
      mesh.castShadow = !isProp;
      mesh.customDepthMaterial = this.shadow;
      mesh.receiveShadow = true;
      mesh.onBeforeShadow = () => geometry.setDrawRange(corners.length, casters.length);
      mesh.onAfterShadow = () => geometry.setDrawRange(0, corners.length);
      const { cull } = pool;
      if (cull) {
        // Shadows are drawn first, and with everything.
        let all = 0;
        mesh.onBeforeRender = () => {
          all = mesh.count;
          mesh.count = cull.seen;
        };
        mesh.onAfterRender = () => {
          mesh.count = all;
        };
      }
      (isProp ? this.props : this.group).add(mesh);
      pool.meshes.push(mesh);
    };
    make(model.main, false);
    if (model.props) make(model.props, true);
    return pool;
  }

  private release(pool: Pool): void {
    for (const mesh of pool.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}
