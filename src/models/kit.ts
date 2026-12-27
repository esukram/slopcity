import { BufferAttribute, BufferGeometry, Color } from "three";
import { C } from "./palette.ts";

/** Wall patterns drawn by the building shader. Zero means a plain surface. */
export const Facade = {
  none: 0,
  /** Small separate windows: homes, schools. */
  punched: 1,
  /** Continuous bands: offices. */
  ribbon: 2,
  /** Glass curtain wall. */
  glass: 3,
  /** A row of small windows high up: halls and factories. */
  industrial: 4,
  /** Large panes on the ground floor. */
  shop: 5,
} as const;
export type FacadeStyle = (typeof Facade)[keyof typeof Facade];

export const FLOOR = 0.14;
const CELL = 0.125;

type V3 = readonly [number, number, number];

interface Buffers {
  position: number[];
  normal: number[];
  color: number[];
  /** Window column, window row, facade style, share of the instance tint. */
  wall: number[];
}

const newBuffers = (): Buffers => ({ position: [], normal: [], color: [], wall: [] });

export interface Paint {
  color: number;
  /** Multiplies the colour with the scheme of the instance. */
  tint?: boolean;
  facade?: FacadeStyle;
}

export interface BoxOptions {
  /** Centre of the base. */
  x?: number;
  y?: number;
  z?: number;
  w: number;
  h: number;
  d: number;
  wall: Paint;
  roof?: number;
  /** Adds a raised rim around a flat roof. */
  parapet?: number;
  turn?: number;
}

export interface Model {
  main: BufferGeometry;
  /** Small things without shadow, hidden when zoomed out. */
  props: BufferGeometry | null;
  height: number;
}

const linear = new Map<number, V3>();
function toLinear(hex: number): V3 {
  let v = linear.get(hex);
  if (!v) {
    const c = new Color(hex);
    v = [c.r, c.g, c.b];
    linear.set(hex, v);
  }
  return v;
}

/**
 * Collects coloured triangles for one model. The origin is the centre of the footprint at ground
 * level, one unit is one tile, y points up. Shading at the foot of walls and under roofs is baked
 * into the vertex colours.
 */
export class ModelBuilder {
  private readonly main = newBuffers();
  private readonly small = newBuffers();
  private out = this.main;
  private top = 0;

  /** Everything built inside goes to the props mesh. */
  props(build: () => void): void {
    this.out = this.small;
    build();
    this.out = this.main;
  }

  /** Corners counter-clockwise seen from outside, starting bottom left. */
  quad(a: V3, b: V3, c: V3, d: V3, paint: Paint, cells = 0, floors = 0, shadeLow = 1, shadeHigh = 1): void {
    this.tri(a, b, c, paint, [0, 0, cells, 0, cells, floors], [shadeLow, shadeLow, shadeHigh]);
    this.tri(a, c, d, paint, [0, 0, cells, floors, 0, floors], [shadeLow, shadeHigh, shadeHigh]);
  }

  tri(a: V3, b: V3, c: V3, paint: Paint, uv = [0, 0, 0, 0, 0, 0], shade = [1, 1, 1]): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const rgb = toLinear(paint.color);
    const points = [a, b, c];
    for (let i = 0; i < 3; i++) {
      this.out.position.push(points[i][0], points[i][1], points[i][2]);
      this.out.normal.push(nx, ny, nz);
      this.out.color.push(rgb[0] * shade[i], rgb[1] * shade[i], rgb[2] * shade[i]);
      this.out.wall.push(uv[i * 2], uv[i * 2 + 1], paint.facade ?? 0, paint.tint ? 1 : 0);
      if (this.out === this.main) this.top = Math.max(this.top, points[i][1]);
    }
  }

  /** Vertical walls around a closed outline (counter-clockwise seen from above, x right, z down). */
  private walls(outline: readonly (readonly [number, number])[], y: number, h: number, wall: Paint): void {
    const floors = Math.max(1, Math.round(h / FLOOR));
    const low = y < 0.05 ? 0.66 : 0.8;
    for (let i = 0; i < outline.length; i++) {
      const [ax, az] = outline[i];
      const [bx, bz] = outline[(i + 1) % outline.length];
      const cells = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / CELL));
      this.quad([ax, y, az], [bx, y, bz], [bx, y + h, bz], [ax, y + h, az], wall, cells, floors, low, 1.04);
    }
  }

  box(o: BoxOptions): void {
    const { x = 0, y = 0, z = 0, w, h, d, wall, roof = wall.color, parapet = 0, turn = 0 } = o;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (px: number, pz: number): [number, number] => [x + px * cos - pz * sin, z + px * sin + pz * cos];
    const ring = (hw: number, hd: number) => [at(-hw, hd), at(hw, hd), at(hw, -hd), at(-hw, -hd)];
    const outer = ring(w / 2, d / 2);
    this.walls(outer, y, h, wall);
    const lift = (p: readonly [number, number], py: number): V3 => [p[0], py, p[1]];
    const roofPaint: Paint = { color: roof };
    const top = y + h;
    if (parapet <= 0) {
      this.quad(lift(outer[0], top), lift(outer[1], top), lift(outer[2], top), lift(outer[3], top), roofPaint);
      return;
    }
    const rim = 0.025;
    const inner = ring(w / 2 - rim, d / 2 - rim);
    const rimPaint: Paint = { color: wall.color, tint: wall.tint };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(
        lift(outer[i], top),
        lift(outer[j], top),
        lift(outer[j], top + parapet),
        lift(outer[i], top + parapet),
        rimPaint,
      );
      this.quad(
        lift(outer[i], top + parapet),
        lift(outer[j], top + parapet),
        lift(inner[j], top + parapet),
        lift(inner[i], top + parapet),
        rimPaint,
      );
      this.quad(
        lift(inner[j], top),
        lift(inner[i], top),
        lift(inner[i], top + parapet),
        lift(inner[j], top + parapet),
        rimPaint,
        0,
        0,
        0.6,
        0.85,
      );
    }
    this.quad(
      lift(inner[0], top),
      lift(inner[1], top),
      lift(inner[2], top),
      lift(inner[3], top),
      roofPaint,
      0,
      0,
      0.92,
      0.92,
    );
  }

  /** Gable roof. The ridge runs along x, or along z with `alongZ`. */
  gable(o: {
    x?: number;
    y: number;
    z?: number;
    w: number;
    d: number;
    h: number;
    roof: number;
    wall: Paint;
    alongZ?: boolean;
    eaves?: number;
  }): void {
    const { x = 0, y, z = 0, w, d, h, roof, wall, alongZ = false, eaves = 0.035 } = o;
    const map = (px: number, py: number, pz: number): V3 => (alongZ ? [x + pz, py, z - px] : [x + px, py, z + pz]);
    const hw = (alongZ ? d : w) / 2;
    const hd = (alongZ ? w : d) / 2;
    const drop = (h / hd) * eaves;
    const e = hw + eaves;
    const f = hd + eaves;
    const tiles: Paint = { color: roof };
    this.quad(map(-e, y - drop, f), map(e, y - drop, f), map(e, y + h, 0), map(-e, y + h, 0), tiles, 0, 0, 0.86, 1.08);
    this.quad(
      map(e, y - drop, -f),
      map(-e, y - drop, -f),
      map(-e, y + h, 0),
      map(e, y + h, 0),
      tiles,
      0,
      0,
      0.86,
      1.08,
    );
    const plain: Paint = { color: wall.color, tint: wall.tint };
    this.tri(map(hw, y, hd), map(hw, y, -hd), map(hw, y + h, 0), plain, undefined, [1, 1, 0.85]);
    this.tri(map(-hw, y, -hd), map(-hw, y, hd), map(-hw, y + h, 0), plain, undefined, [1, 1, 0.85]);
  }

  /** Hipped roof, or a pyramid when `ridge` is 0. */
  hip(o: {
    x?: number;
    y: number;
    z?: number;
    w: number;
    d: number;
    h: number;
    roof: number;
    ridge?: number;
    eaves?: number;
  }): void {
    const { x = 0, y, z = 0, w, d, h, roof, ridge = 0, eaves = 0.03 } = o;
    const a = w / 2 + eaves;
    const b = d / 2 + eaves;
    const r = ridge / 2;
    const p: Paint = { color: roof };
    const left: V3 = [x - r, y + h, z];
    const right: V3 = [x + r, y + h, z];
    this.quad([x - a, y, z + b], [x + a, y, z + b], right, left, p, 0, 0, 0.86, 1.08);
    this.quad([x + a, y, z - b], [x - a, y, z - b], left, right, p, 0, 0, 0.86, 1.08);
    this.tri([x + a, y, z + b], [x + a, y, z - b], right, p, undefined, [0.86, 0.86, 1.08]);
    this.tri([x - a, y, z - b], [x - a, y, z + b], left, p, undefined, [0.86, 0.86, 1.08]);
  }

  /** Cylinder, or a cone frustum when `top` differs from `r`. */
  cylinder(o: {
    x?: number;
    y?: number;
    z?: number;
    r: number;
    top?: number;
    h: number;
    sides?: number;
    wall: Paint;
    cap?: number | null;
  }): void {
    const { x = 0, y = 0, z = 0, r, top = r, h, sides = 8, wall, cap = wall.color } = o;
    const low = y < 0.05 ? 0.7 : 0.88;
    const at = (i: number, radius: number, py: number): V3 => {
      const a = (-(i % sides) / sides) * Math.PI * 2;
      return [x + Math.cos(a) * radius, py, z + Math.sin(a) * radius];
    };
    for (let i = 0; i < sides; i++) {
      const a = at(i + 1, r, y);
      const b = at(i, r, y);
      if (top === 0) {
        this.tri(b, a, [x, y + h, z], wall, undefined, [low, low, 1.1]);
        continue;
      }
      this.quad(b, a, at(i + 1, top, y + h), at(i, top, y + h), wall, 0, 0, low, 1.05);
      if (cap !== null) this.tri(at(i, top, y + h), at(i + 1, top, y + h), [x, y + h, z], { color: cap });
    }
  }

  /** Flat slab with a visible edge, used for lots, paths and roofs of canopies. */
  slab(x: number, z: number, w: number, d: number, y: number, h: number, color: number): void {
    this.box({ x, y, z, w, d, h, wall: { color }, roof: color });
  }

  /** Thin surface without sides. */
  patch(x: number, z: number, w: number, d: number, y: number, color: number): void {
    const a = w / 2;
    const b = d / 2;
    this.quad([x - a, y, z + b], [x + a, y, z + b], [x + a, y, z - b], [x - a, y, z - b], { color });
  }

  tree(x: number, z: number, size: number, y = 0.03, kind: "round" | "pine" = "round"): void {
    if (kind === "pine") {
      this.cylinder({
        x,
        y: y + size * 0.12,
        z,
        r: size * 0.36,
        top: 0,
        h: size * 0.62,
        sides: 5,
        wall: { color: C.pine },
      });
      this.cylinder({
        x,
        y: y + size * 0.5,
        z,
        r: size * 0.25,
        top: 0,
        h: size * 0.6,
        sides: 5,
        wall: { color: C.pine },
      });
      return;
    }
    this.cylinder({ x, y, z, r: size * 0.07, h: size * 0.35, sides: 3, wall: { color: C.trunk }, cap: null });
    this.crown(x, y + size * 0.25, z, size, C.leaf);
  }

  /** Low-poly tree crown: two rings and a tip. */
  crown(x: number, y: number, z: number, size: number, color: number): void {
    const wall: Paint = { color };
    this.cylinder({ x, y, z, r: size * 0.24, top: size * 0.38, h: size * 0.3, sides: 5, wall, cap: null });
    this.cylinder({ x, y: y + size * 0.3, z, r: size * 0.38, top: 0, h: size * 0.42, sides: 5, wall });
  }

  car(x: number, z: number, alongZ: boolean, color: number): void {
    const [w, d] = alongZ ? [0.06, 0.12] : [0.12, 0.06];
    this.box({ x, y: 0.035, z, w, d, h: 0.032, wall: { color } });
    this.box({ x, y: 0.067, z, w: w * 0.62, d: d * 0.62, h: 0.024, wall: { color: C.dark }, roof: color });
  }

  /** Paved lot with a kerb and an inner surface. Never quite fills the footprint. */
  lot(w: number, d: number, inner: number, rim = 0.07): void {
    this.slab(0, 0, w - 0.05, d - 0.05, -0.02, 0.045, C.pavement);
    this.patch(0, 0, w - 0.05 - rim * 2, d - 0.05 - rim * 2, 0.028, inner);
  }

  build(): Model {
    return {
      main: toGeometry(this.main),
      props: this.small.position.length > 0 ? toGeometry(this.small) : null,
      height: this.top,
    };
  }
}

function toGeometry(b: Buffers): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(b.position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(b.normal), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(b.color), 3));
  g.setAttribute("wall", new BufferAttribute(new Float32Array(b.wall), 4));
  return g;
}
