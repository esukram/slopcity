import { airliner } from "./civic.ts";
import { type ModelBuilder as Builder, ModelBuilder } from "./kit.ts";
import { C } from "./palette.ts";

/** Everything that is neither a building nor terrain: works, bridges, pylons, vehicles. */

const plain = (color: number) => ({ color });

function scaffold(size: number): Builder {
  const b = new ModelBuilder();
  b.lot(size, size, C.soil, 0.04);
  const s = size - 0.34;
  const levels = size === 1 ? 2 : size + 2;
  for (let l = 0; l < levels; l++) {
    const y = 0.03 + l * 0.26;
    for (const [x, z] of [
      [-s / 2, -s / 2],
      [s / 2, -s / 2],
      [s / 2, s / 2],
      [-s / 2, s / 2],
      [0, s / 2],
      [s / 2, 0],
    ] as const)
      b.box({ x, y, z, w: 0.04, d: 0.04, h: 0.26, wall: plain(C.steelDark) });
    if (l < levels - 1) b.slab(0, 0, s, s, y + 0.23, 0.03, C.concrete);
  }
  if (size > 1) {
    const x = -size / 2 + 0.2;
    const h = levels * 0.26 + 0.7;
    b.box({ x, y: 0.03, z: x, w: 0.08, d: 0.08, h, wall: plain(C.yellow) });
    b.box({ x: x + size * 0.34, y: h, z: x, w: size * 0.86, d: 0.06, h: 0.06, wall: plain(C.yellow) });
    b.box({ x: x - 0.14, y: h - 0.08, z: x, w: 0.18, d: 0.12, h: 0.12, wall: plain(C.concreteDark) });
  }
  b.props(() => {
    b.box({ x: size / 2 - 0.2, y: 0.03, z: size / 2 - 0.14, w: 0.16, d: 0.09, h: 0.08, wall: plain(C.orange) });
    b.cylinder({
      x: -size / 2 + 0.25,
      y: 0.03,
      z: size / 2 - 0.2,
      r: 0.12,
      top: 0,
      h: 0.1,
      sides: 6,
      wall: plain(C.sand),
    });
  });
  return b;
}

/** Bridge deck along x, one tile long. The origin is at deck height. */
function deck(kind: "road" | "rail"): Builder {
  const b = new ModelBuilder();
  const w = kind === "road" ? 0.62 : 0.42;
  b.box({ y: -0.1, w: 1, d: w, h: 0.1, wall: plain(C.concrete), roof: kind === "rail" ? C.steelDark : C.asphalt });
  if (kind === "rail") {
    for (const z of [-0.085, 0.085]) b.patch(0, z, 1, 0.03, 0.006, C.steel);
    for (let i = 0; i < 6; i++) b.patch(-0.42 + i * 0.167, 0, 0.06, 0.3, 0.003, C.trunk);
  } else {
    for (const x of [-0.25, 0.25]) b.patch(x, 0, 0.26, 0.025, 0.005, C.white);
  }
  for (const s of [-1, 1])
    b.box({ y: 0, z: (s * w) / 2, w: 1, d: 0.03, h: 0.07, wall: plain(kind === "rail" ? C.rust : C.white) });
  if (kind === "rail") {
    // Truss.
    for (const s of [-1, 1]) {
      const z = (s * w) / 2;
      b.box({ y: 0.34, z, w: 1, d: 0.03, h: 0.03, wall: plain(C.rust) });
      for (const x of [-0.48, 0, 0.48]) b.box({ x, y: 0.05, z, w: 0.03, d: 0.03, h: 0.3, wall: plain(C.rust) });
    }
  }
  return b;
}

/** Elevated highway tile with openings given by a connection mask (N 1, E 2, S 4, W 8). */
function highway(mask: number): Builder {
  const b = new ModelBuilder();
  b.box({ y: 0.22, w: 1, d: 1, h: 0.08, wall: plain(C.concrete), roof: C.asphalt });
  const arms = [
    [0, -1, 1],
    [1, 0, 2],
    [0, 1, 4],
    [-1, 0, 8],
  ] as const;
  const straight = mask === 5 || mask === 10;
  for (const [dx, dz, bit] of arms) {
    if (mask & bit) {
      for (const at of [0.14, 0.38]) b.patch(dx * at, dz * at, dx ? 0.13 : 0.02, dx ? 0.02 : 0.13, 0.304, C.white);
      if (straight)
        b.box({
          x: dx * 0.25,
          y: 0.3,
          z: dz * 0.25,
          w: dx ? 0.5 : 0.035,
          d: dx ? 0.035 : 0.5,
          h: 0.03,
          wall: plain(C.yellow),
        });
    } else
      b.box({
        x: dx * 0.485,
        y: 0.3,
        z: dz * 0.485,
        w: dx ? 0.03 : 1,
        d: dx ? 1 : 0.03,
        h: 0.07,
        wall: plain(C.white),
      });
  }
  return b;
}

function wheeled(color: number, kind: "car" | "bus" | "truck"): Builder {
  const b = new ModelBuilder();
  // Vehicles point along +x.
  if (kind === "car") {
    b.box({ y: 0.015, w: 0.15, d: 0.075, h: 0.04, wall: { color, tint: true } });
    b.box({ x: -0.008, y: 0.055, w: 0.08, d: 0.062, h: 0.03, wall: plain(C.dark), roof: 0xdfe5ea });
  } else if (kind === "bus") {
    b.box({ y: 0.015, w: 0.27, d: 0.085, h: 0.1, wall: plain(C.orange), roof: C.white });
  } else {
    b.box({ x: -0.04, y: 0.02, w: 0.19, d: 0.085, h: 0.11, wall: { color, tint: true } });
    b.box({ x: 0.09, y: 0.02, w: 0.06, d: 0.08, h: 0.075, wall: plain(C.white) });
  }
  return b;
}

export const structures: Record<string, (v: number) => Builder> = {
  site: (v) => scaffold(v),
  deck: (v) => deck((["road", "rail"] as const)[v]),
  highway,
  /** Road climbing along +x from the ground to highway level. */
  slip: () => {
    const b = new ModelBuilder();
    const w = 0.24;
    b.quad([-0.5, 0.012, w], [0.5, 0.3, w], [0.5, 0.3, -w], [-0.5, 0.012, -w], plain(C.asphalt));
    for (const s of [-1, 1]) {
      const z = s * w;
      const low: [number, number, number] = [-0.5, 0, z];
      const foot: [number, number, number] = [0.5, 0, z];
      const top: [number, number, number] = [0.5, 0.35, z];
      const start: [number, number, number] = [-0.5, 0.06, z];
      if (s > 0) b.quad(low, foot, top, start, plain(C.concrete));
      else b.quad(foot, low, start, top, plain(C.concrete));
    }
    return b;
  },
  /** Boulder of unit size, half sunk into the ground. */
  rock: () => {
    const b = new ModelBuilder();
    b.cylinder({ y: -0.3, r: 1, top: 0.72, h: 0.8, sides: 6, wall: plain(C.concreteDark), cap: null });
    b.cylinder({ y: 0.5, r: 0.72, top: 0.3, h: 0.3, sides: 6, wall: plain(C.concrete) });
    return b;
  },
  /** Stone base that carries a house on a slope. */
  plinth: () => {
    const b = new ModelBuilder();
    b.box({ y: -0.44, w: 0.94, d: 0.94, h: 0.44, wall: plain(C.concreteDark) });
    return b;
  },
  pier: () => {
    const b = new ModelBuilder();
    b.box({ y: 0, w: 0.16, d: 0.4, h: 1, wall: plain(C.concreteDark) });
    return b;
  },
  /** Portal wall. The road enters from south (+z); the hill is to the north. */
  portal: () => {
    const b = new ModelBuilder();
    b.box({ x: -0.4, y: 0, z: -0.05, w: 0.2, d: 0.34, h: 0.5, wall: plain(C.concrete) });
    b.box({ x: 0.4, y: 0, z: -0.05, w: 0.2, d: 0.34, h: 0.5, wall: plain(C.concrete) });
    b.box({ x: 0, y: 0.36, z: -0.05, w: 0.62, d: 0.34, h: 0.14, wall: plain(C.concrete) });
    b.quad([-0.3, 0, -0.02], [0.3, 0, -0.02], [0.3, 0.36, -0.02], [-0.3, 0.36, -0.02], plain(0x16181c));
    b.box({ x: 0, y: 0.5, z: -0.05, w: 1, d: 0.38, h: 0.05, wall: plain(C.concreteDark) });
    return b;
  },
  ramp: () => {
    const b = new ModelBuilder();
    b.box({ x: 0.34, y: 0, z: 0.34, w: 0.03, d: 0.03, h: 0.4, wall: plain(C.steelDark) });
    b.box({ x: 0.34, y: 0.34, z: 0.34, w: 0.24, d: 0.03, h: 0.13, wall: plain(0x2f7a4d) });
    return b;
  },
  pylon: () => {
    const b = new ModelBuilder();
    b.cylinder({ y: 0, r: 0.032, top: 0.02, h: 0.78, sides: 5, wall: plain(C.timber) });
    b.box({ y: 0.68, w: 0.3, d: 0.03, h: 0.03, wall: plain(C.timber), turn: Math.PI / 4 });
    return b;
  },
  /** Unit wire along +x, stretched by the renderer. */
  wire: () => {
    const b = new ModelBuilder();
    for (const z of [-0.09, 0.09]) b.box({ x: 0.5, y: 0, z, w: 1, d: 0.012, h: 0.01, wall: plain(0x33373d) });
    return b;
  },
  rotor: () => {
    const b = new ModelBuilder();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const at = (r: number, w: number): [number, number, number] => [c * r - s * w, s * r + c * w, 0];
      b.quad(at(0.04, -0.03), at(0.62, -0.01), at(0.62, 0.01), at(0.04, 0.03), plain(C.white));
      b.quad(at(0.62, -0.01), at(0.04, -0.03), at(0.04, 0.03), at(0.62, 0.01), plain(C.white));
    }
    b.box({ y: -0.04, w: 0.08, d: 0.08, h: 0.08, wall: plain(C.white) });
    return b;
  },
  car: () => wheeled(C.tintable, "car"),
  coach: () => wheeled(C.orange, "bus"),
  truck: () => wheeled(C.tintable, "truck"),
  /** Railway or subway unit, two cars long. */
  train: () => {
    const b = new ModelBuilder();
    for (const x of [-0.26, 0.26]) {
      b.box({ x, y: 0.03, w: 0.48, d: 0.13, h: 0.15, wall: plain(C.red), roof: C.steel });
      b.box({ x, y: 0.09, w: 0.44, d: 0.135, h: 0.05, wall: plain(C.dark), roof: C.dark });
    }
    return b;
  },
  plane: () => {
    const b = new ModelBuilder();
    airliner(b, 0, 0, 0, C.red, 1.5);
    return b;
  },
  boat: () => {
    const b = new ModelBuilder();
    b.box({ y: -0.03, w: 0.5, d: 0.16, h: 0.1, wall: plain(C.white), roof: C.timber });
    b.box({ x: -0.06, y: 0.07, w: 0.18, d: 0.12, h: 0.09, wall: plain(C.blue), roof: C.white });
    return b;
  },
  fireCrew: () => {
    const b = new ModelBuilder();
    b.box({ y: 0.03, w: 0.5, d: 0.2, h: 0.2, wall: plain(C.red), roof: C.white });
    b.box({ y: 0.23, w: 0.42, d: 0.06, h: 0.05, wall: plain(C.steel) });
    return b;
  },
  policeCrew: () => {
    const b = new ModelBuilder();
    b.box({ y: 0.03, w: 0.42, d: 0.2, h: 0.12, wall: plain(C.blue), roof: C.white });
    b.box({ y: 0.15, w: 0.2, d: 0.17, h: 0.09, wall: plain(C.dark), roof: C.white });
    b.box({ y: 0.24, w: 0.05, d: 0.14, h: 0.03, wall: plain(C.red) });
    return b;
  },
  tornado: () => {
    const b = new ModelBuilder();
    const dust = [0x77787a, 0x85868a, 0x96989c, 0xa9abb0, 0xbcbec4];
    for (let i = 0; i < 5; i++)
      b.cylinder({
        x: Math.sin(i * 1.3) * 0.12,
        y: i * 0.75,
        z: Math.cos(i * 1.7) * 0.12,
        r: 0.16 + i * 0.2,
        top: 0.36 + i * 0.22,
        h: 0.75,
        sides: 10,
        wall: plain(dust[i]),
      });
    return b;
  },
  /** An original visitor: a cycling, three-legged harbour crab. */
  monster: () => {
    const b = new ModelBuilder();
    const shell = plain(0x8b4fa0);
    b.cylinder({ y: 1.1, r: 0.55, top: 0.95, h: 0.4, sides: 10, wall: shell });
    b.cylinder({ y: 1.5, r: 0.95, top: 0.5, h: 0.5, sides: 10, wall: plain(0xa765bd) });
    b.cylinder({ y: 2, r: 0.5, top: 0, h: 0.35, sides: 10, wall: plain(0xc48ad4) });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      b.box({ x: x * 0.95, y: 0, z: z * 0.95, w: 0.18, d: 0.18, h: 1.35, wall: plain(0x6c3c80), turn: a });
      b.box({ x: x * 0.95, y: 0, z: z * 0.95, w: 0.34, d: 0.34, h: 0.14, wall: plain(0x54305f), turn: a });
    }
    for (const x of [-0.3, 0.3]) {
      b.box({ x, y: 1.95, z: 0.35, w: 0.07, d: 0.07, h: 0.5, wall: shell });
      b.box({ x, y: 2.4, z: 0.35, w: 0.22, d: 0.22, h: 0.22, wall: plain(C.yellow) });
      b.box({ x, y: 2.46, z: 0.47, w: 0.1, d: 0.03, h: 0.1, wall: plain(C.dark) });
    }
    return b;
  },
};
