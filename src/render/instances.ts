import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Quaternion,
  type Sphere,
  Vector3,
} from "three";
import type { Model } from "../models/kit.ts";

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

interface Pool {
  model: Model;
  meshes: InstancedMesh[];
  capacity: number;
  count: number;
  matrix: Float32Array;
  tint: InstancedBufferAttribute;
  state: InstancedBufferAttribute;
}

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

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

  constructor(
    private readonly material: Material,
    private readonly modelOf: (key: string) => Model,
    private readonly bounds?: Sphere,
    private readonly shadow?: Material,
  ) {
    this.group.add(this.props);
  }

  /** Props never cast shadows. */
  castShadows(on: boolean): void {
    for (const mesh of this.group.children) if (mesh !== this.props) mesh.castShadow = on;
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
      grown.matrix.set(pool.matrix);
      (grown.tint.array as Float32Array).set(pool.tint.array);
      (grown.state.array as Float32Array).set(pool.state.array);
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
    this.m.toArray(pool.matrix, pool.count * 16);
    const rise = (i.sunk ?? 0) + 16 * Math.floor(64 * (i.soil ?? 0));
    pool.tint.setXYZW(pool.count, i.tint[0], i.tint[1], i.tint[2], rise);
    const power = i.powered + 2 * Math.floor(64 * (i.broken ?? 0));
    pool.state.setXYZW(pool.count, i.seed, power, i.abandoned, i.occupancy);
    pool.count++;
  }

  end(): void {
    for (const pool of this.pools.values()) {
      pool.tint.needsUpdate = true;
      pool.state.needsUpdate = true;
      for (const mesh of pool.meshes) {
        mesh.count = pool.count;
        mesh.visible = pool.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private allocate(model: Model, capacity: number): Pool {
    const matrix = new Float32Array(capacity * 16);
    const tint = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    const state = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    const meshes: InstancedMesh[] = [];
    const make = (source: BufferGeometry, isProp: boolean) => {
      const geometry = source.clone();
      geometry.setAttribute("iTint", tint);
      geometry.setAttribute("iState", state);
      const mesh = new InstancedMesh(geometry, this.material, capacity);
      mesh.instanceMatrix = new InstancedBufferAttribute(matrix, 16).setUsage(DynamicDrawUsage);
      mesh.frustumCulled = this.bounds !== undefined;
      if (this.bounds) mesh.boundingSphere = this.bounds;
      mesh.castShadow = !isProp;
      mesh.customDepthMaterial = this.shadow;
      mesh.receiveShadow = true;
      (isProp ? this.props : this.group).add(mesh);
      meshes.push(mesh);
    };
    make(model.main, false);
    if (model.props) make(model.props, true);
    return { model, meshes, capacity, count: 0, matrix, tint, state };
  }

  private release(pool: Pool): void {
    for (const mesh of pool.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}
