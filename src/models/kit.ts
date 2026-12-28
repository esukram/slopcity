import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Quaternion, Vector3 } from "three";
import { C } from "./palette.ts";

/** Surface patterns drawn by the building shader. Zero means plain paint. */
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
  /** Alternating red and blue emergency lights. */
  beacon: 6,
  foliage: 7,
  tiles: 8,
  flatRoof: 9,
  lawn: 10,
  paving: 11,
  lamp: 12,
  pool: 13,
  streetLamp: 14,
} as const;
export type FacadeStyle = (typeof Facade)[keyof typeof Facade];

export const FLOOR = 0.14;
const CELL = 0.125;

type V3 = readonly [number, number, number];

/** Bake a small curved part into the same flat-shaded mesh as the rest of the model. */
export function part(b: ModelBuilder, shape: BufferGeometry, color: number): void {
  const pos = shape.getAttribute("position");
  const index = shape.getIndex()!;
  const vertex = (i: number): V3 => {
    const n = index.getX(i);
    return [pos.getX(n), pos.getY(n), pos.getZ(n)];
  };
  for (let i = 0; i < index.count; i += 3) b.tri(vertex(i), vertex(i + 1), vertex(i + 2), { color });
  shape.dispose();
}

/** A tapered limb, axle or wheel between two points. */
export function rod(b: ModelBuilder, from: V3, to: V3, r: number, end: number, color: number, sides = 8): void {
  const a = new Vector3(...from);
  const delta = new Vector3(...to).sub(a);
  const centre = a.addScaledVector(delta, 0.5);
  const shape = new CylinderGeometry(end, r, delta.length(), sides);
  shape.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), delta.normalize()));
  part(b, shape.translate(centre.x, centre.y, centre.z), color);
}

interface Buffers {
  position: number[];
  normal: number[];
  color: number[];
  /** Window column, window row, facade style, share of the tint. Foliage: bend, 100 * foot + rhythm, style, share. */
  wall: number[];
}

const newBuffers = (): Buffers => ({ position: [], normal: [], color: [], wall: [] });

export interface Paint {
  color: number;
  /** Multiplies the colour with the scheme of the instance. */
  tint?: boolean;
  facade?: FacadeStyle;
  /** Lets foliage bend in the wind: the foot of its plant, how easily it gives way, and its own rhythm. */
  sway?: { foot: number; give: number; rhythm: number };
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
  /** Position of the main roof in local coordinates, for effects such as fire. */
  roof: { x: number; y: number; z: number; radius: number };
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
  private roof: Model["roof"] | undefined;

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
    const { sway } = paint;
    for (let i = 0; i < 3; i++) {
      this.out.position.push(points[i][0], points[i][1], points[i][2]);
      this.out.normal.push(nx, ny, nz);
      this.out.color.push(rgb[0] * shade[i], rgb[1] * shade[i], rgb[2] * shade[i]);
      // Crowns bend like a rod that is fixed at the foot of the trunk.
      const u = sway ? sway.give * (points[i][1] - sway.foot) ** 2 : uv[i * 2];
      const v = sway ? Math.round(sway.foot * 100) + (((sway.rhythm % 1) + 1) % 1) : uv[i * 2 + 1];
      this.out.wall.push(u, v, paint.facade ?? 0, paint.tint ? 1 : 0);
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
    const roofPaint: Paint =
      wall.facade === Facade.beacon ? wall : { color: roof, facade: parapet ? Facade.flatRoof : Facade.none };
    const top = y + h;
    // Rank roofs by height and usable width. Masts and chimneys can be much taller than the building.
    const radius = Math.min(w, d) * 0.5;
    if (
      this.out === this.main &&
      radius >= 0.15 &&
      top > 0.1 &&
      (!this.roof || radius * top > this.roof.radius * this.roof.y)
    ) {
      this.roof = { x, y: top, z, radius };
    }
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
      1,
      1,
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
    const tiles: Paint = { color: roof, facade: Facade.tiles };
    // Fascia boards give the overhang a visible edge from either street.
    const edge = y - drop;
    for (const s of [-1, 1]) {
      const fascia = { color: C.cream };
      this.quad(
        map(-s * e, edge - 0.017, s * f),
        map(s * e, edge - 0.017, s * f),
        map(s * e, edge, s * f),
        map(-s * e, edge, s * f),
        fascia,
      );
      for (const end of [-1, 1]) {
        const corner = map(end * e, edge, s * f);
        const ridge = map(end * e, y + h, 0);
        const [a, b] = s === end ? [corner, ridge] : [ridge, corner];
        this.quad([a[0], a[1] - 0.019, a[2]], [b[0], b[1] - 0.019, b[2]], b, a, fascia);
      }
    }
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
    const p: Paint = { color: roof, facade: Facade.tiles };
    this.slab(x, z, 2 * a, 2 * b, y - 0.016, 0.015, C.cream);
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
      if (cap !== null)
        this.tri(at(i, top, y + h), at(i + 1, top, y + h), [x, y + h, z], {
          color: cap,
          facade: cap === C.pool ? Facade.pool : Facade.none,
        });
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
    this.quad([x - a, y, z + b], [x + a, y, z + b], [x + a, y, z - b], [x - a, y, z - b], {
      color,
      facade: color === C.pool ? Facade.pool : Facade.none,
    });
  }

  tree(x: number, z: number, size: number, y = 0.03, kind: "round" | "pine" = "round"): void {
    this.cylinder({ x, y, z, r: size * 0.07, h: size * 0.35, sides: 3, wall: { color: C.trunk }, cap: null });
    const sway = { foot: y, give: (kind === "pine" ? 0.75 : 1.35) / size, rhythm: x * 3.37 + z * 5.65 };
    if (kind === "pine") {
      for (let i = 0; i < 3; i++)
        this.cylinder({
          x,
          y: y + size * (0.2 + i * 0.22),
          z,
          r: size * (0.36 - i * 0.067),
          top: 0,
          h: size * 0.475,
          sides: 6,
          wall: { color: [0x285e4a, C.pine, 0x679850][i], facade: Facade.foliage, sway },
        });
      return;
    }
    this.crown(x, y + size * 0.25, z, size, x + z > 0 ? C.leafLight : C.leaf, sway);
  }

  /** Low-poly tree crown: two rings and a tip. */
  crown(x: number, y: number, z: number, size: number, color: number, sway?: Paint["sway"]): void {
    const wall: Paint = { color, facade: Facade.foliage, sway };
    this.cylinder({ x, y, z, r: size * 0.24, top: size * 0.38, h: size * 0.3, sides: 5, wall, cap: null });
    this.cylinder({ x, y: y + size * 0.3, z, r: size * 0.38, top: 0, h: size * 0.42, sides: 5, wall });
  }

  car(x: number, z: number, alongZ: boolean, color: number): void {
    const [w, d] = alongZ ? [0.06, 0.12] : [0.12, 0.06];
    this.box({ x, y: 0.035, z, w, d, h: 0.032, wall: { color } });
    this.box({ x, y: 0.067, z, w: w * 0.62, d: d * 0.62, h: 0.024, wall: { color: C.dark }, roof: color });
  }

  /** Rooftop air handler with a dark louvred intake and round exhaust fan. */
  vent(x: number, y: number, z: number): void {
    this.slab(x, z, 0.18, 0.145, y, 0.075, C.steel);
    this.cylinder({ x, y: y + 0.075, z, r: 0.058, h: 0.014, sides: 8, wall: { color: C.steelDark }, cap: C.dark });
    this.patch(x, z, 0.022, 0.022, y + 0.09, C.steel);
    this.slab(x, z + 0.073, 0.14, 0.005, y + 0.02, 0.035, C.steelDark);
  }

  /** Paved lot with a kerb and an inner surface. Never quite fills the footprint. */
  lot(w: number, d: number, inner: number, rim = 0.07): void {
    this.slab(0, 0, w - 0.05, d - 0.05, -0.02, 0.045, C.pavement);
    const a = w / 2 - 0.025 - rim;
    const b = d / 2 - 0.025 - rim;
    const facade = inner === C.lawn || inner === C.lawnDark ? Facade.lawn : Facade.paving;
    this.quad([-a, 0.028, b], [a, 0.028, b], [a, 0.028, -b], [-a, 0.028, -b], { color: inner, facade }, 1, 1);
  }

  build(): Model {
    return {
      main: toGeometry(this.main),
      props: this.small.position.length > 0 ? toGeometry(this.small) : null,
      height: this.top,
      roof: this.roof ?? { x: 0, y: this.top * 0.65, z: 0, radius: 0.32 },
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
