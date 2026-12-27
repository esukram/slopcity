import { SphereGeometry } from "three";
import { Facade, ModelBuilder, part, rod } from "./kit.ts";
import { C } from "./palette.ts";

type Point = [number, number, number];

/** Road vehicles face +x. The ladder and light bars are large enough to read from above. */
export function crewVehicle(kind: "engine" | "patrol"): ModelBuilder {
  const engine = kind === "engine";
  const b = new ModelBuilder();
  const body = engine ? 0xe93123 : 0x1856a7;
  const glass = 0x243b51;
  const length = engine ? 0.83 : 0.67;
  const half = length / 2;
  const tyre = engine ? 0.066 : 0.058;
  b.slab(0, 0, length, 0.284, 0.058, 0.045, 0x29303c);
  b.slab(0, 0, length - 0.012, 0.29, 0.103, 0.091, body);
  for (const s of [-1, 1]) {
    const z = s * 0.146;
    b.slab(s * half, 0, 0.025, 0.31, 0.077, 0.038, C.steel);
    for (const x of [half - 0.128, -half + 0.138]) {
      rod(b, [x, tyre, z * 0.72], [x, tyre, z * 1.08], tyre, tyre, 0x191e26);
      rod(b, [x, tyre, z * 1.08], [x, tyre, z * 1.12], tyre * 0.51, tyre * 0.51, C.steel);
    }
    b.slab(half - 0.005, z * 0.75, 0.012, 0.056, 0.125, 0.043, 0xffefb5);
    b.slab(-half + 0.005, z * 0.76, 0.012, 0.052, 0.122, 0.053, 0xff5029);
    b.slab(0, z, length - 0.025, 0.008, 0.146, engine ? 0.03 : 0.045, C.white);
  }
  const cab = engine ? 0.269 : -0.02;
  const roof = engine ? 0.33 : 0.28;
  if (engine) {
    b.slab(-0.141, 0, 0.53, 0.285, 0.194, 0.096, body);
    b.slab(cab, 0, 0.27, 0.283, 0.194, 0.02, body);
    b.slab(cab, 0, 0.264, 0.282, 0.214, 0.116, glass);
    b.slab(half - 0.004, 0, 0.014, 0.127, 0.119, 0.065, C.dark);
    for (const s of [-1, 1]) {
      for (const x of [0.151, 0.266, 0.388]) b.slab(x, s * 0.139, 0.02, 0.014, 0.211, 0.121, body);
      for (const x of [-0.31, -0.149, 0.012]) b.slab(x, s * 0.145, 0.142, 0.008, 0.179, 0.092, C.steel);
      b.slab(-0.135, s * 0.057, 0.53, 0.02, 0.303, 0.033, C.white);
    }
    b.slab(-0.135, 0, 0.52, 0.15, 0.29, 0.013, C.steelDark);
    for (let i = 0; i < 8; i++) b.slab(-0.365 + i * 0.066, 0, 0.017, 0.114, 0.311, 0.015, C.white);
  } else {
    b.slab(cab, 0, 0.374, 0.261, 0.194, 0.039, glass);
    b.slab(cab, 0, 0.29, 0.25, 0.233, 0.047, glass);
    for (const s of [-1, 1]) {
      b.slab(cab, s * 0.146, 0.22, 0.009, 0.11, 0.085, C.white);
      b.slab(cab, s * 0.13, 0.022, 0.009, 0.194, 0.086, C.white);
      b.slab(cab + 0.04, s * 0.152, 0.046, 0.008, 0.125, 0.056, C.yellow);
    }
  }
  b.slab(cab, 0, engine ? 0.28 : 0.266, engine ? 0.295 : 0.26, roof, 0.021, C.white);
  b.slab(cab, 0, 0.07, 0.218, roof + 0.021, 0.016, C.dark);
  for (const s of [-1, 1]) {
    const wall = { color: s > 0 ? 0x2384ff : 0xff3026, facade: Facade.beacon };
    b.box({ x: cab, y: roof + 0.037, z: s * 0.056, w: 0.064, d: 0.103, h: 0.042, wall });
  }
  return b;
}

function oval(b: ModelBuilder, centre: Point, radii: Point, color: number): void {
  const shape = new SphereGeometry(1, 10, 6);
  part(b, shape.scale(...radii).translate(...centre), color);
}

const violet = 0x784194;
const plum = 0x472953;
const coral = 0xf06e50;
const peach = 0xffc777;

/** The harbour crab faces +z. Its feet and pincers are instanced separately so it can scuttle. */
export function crab(): ModelBuilder {
  const b = new ModelBuilder();
  oval(b, [0, 1.04, 0.07], [0.92, 0.48, 0.71], plum);
  oval(b, [0, 1.19, 0.28], [0.76, 0.41, 0.54], peach);
  oval(b, [0, 1.18, -0.05], [1.08, 0.24, 0.85], violet);
  oval(b, [0, 1.28, -0.09], [1.07, 0.55, 0.81], 0xa95bc1);
  // Raised shell markings and the two points at each shoulder.
  for (const s of [-1, 1]) {
    for (const z of [-0.38, 0.06]) rod(b, [s * 0.81, 1.34, z], [s * 1.14, 1.61, z - 0.09], 0.19, 0, violet);
    oval(b, [s * 0.46, 1.727, -0.14], [0.19, 0.075, 0.15], 0xdb92dc);
    oval(b, [s * 0.26, 1.718, -0.45], [0.1, 0.063, 0.1], 0xdb92dc);
    rod(b, [s * 0.3, 1.38, 0.4], [s * 0.42, 2.01, 0.59], 0.134, 0.097, plum);
    const x = s * 0.43;
    oval(b, [x, 2.04, 0.59], [0.25, 0.266, 0.25], 0xffbe41);
    oval(b, [x, 2.075, 0.755], [0.178, 0.201, 0.136], 0x211c32);
    oval(b, [x - 0.045, 2.16, 0.86], [0.061, 0.061, 0.045], 0xfff6df);
    rod(b, [s * 0.13, 1.27, 0.82], [s * 0.27, 1.32, 0.77], 0.033, 0.018, plum);
  }
  rod(b, [-0.14, 1.27, 0.818], [0.14, 1.27, 0.818], 0.033, 0.033, plum);
  return b;
}

/** One jointed walking leg, from the shell out to a pointed toe along +x. */
export function crabLeg(): ModelBuilder {
  const b = new ModelBuilder();
  const knee: Point = [1.36, 1.03, 0];
  const ankle: Point = [1.74, 0.34, 0];
  rod(b, [0.58, 0.88, 0], knee, 0.18, 0.118, plum);
  oval(b, knee, [0.185, 0.19, 0.18], 0xa95bc1);
  rod(b, knee, ankle, 0.17, 0.079, violet);
  rod(b, ankle, [1.76, 0, 0], 0.101, 0.011, coral);
  return b;
}

/** Mirrored arms, each with a crescent-shaped pincer and two pale tips. */
export function crabClaw(side: number): ModelBuilder {
  const b = new ModelBuilder();
  const s = side === 0 ? -1 : 1;
  const elbow: Point = [s * 1.1, 1.11, 0.62];
  const palm: Point = [s * 1.29, 1.64, 1.05];
  rod(b, [s * 0.52, 1, 0.3], elbow, 0.165, 0.14, plum);
  rod(b, elbow, palm, 0.19, 0.22, 0xc34057);
  oval(b, palm, [0.389, 0.34, 0.33], coral);
  for (const finger of [-1, 1]) {
    const joint: Point = [s * (1.29 + finger * 0.33), 2.085, 1.08];
    const end: Point = [s * (1.2 + finger * 0.155), 2.4 + finger * 0.14, 1.16];
    rod(b, [s * (1.29 + finger * 0.17), 1.71, 1.05], joint, 0.205, 0.118, coral);
    rod(b, joint, end, 0.125, 0.012, peach);
  }
  return b;
}
