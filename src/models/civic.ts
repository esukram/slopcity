import { Facade, FLOOR, ModelBuilder, rod } from "./kit.ts";
import { C } from "./palette.ts";
import { chimney } from "./zones.ts";

/** Models for everything the player places. The front faces south (+z). */

const plain = (color: number) => ({ color });
const windows = (color: number, facade: 1 | 2 | 3 | 4 | 5 = Facade.punched) => ({ color, facade });

function start(size: number, ground: number, rim = 0.06): ModelBuilder {
  const b = new ModelBuilder();
  b.lot(size, size, ground, rim);
  return b;
}

function flag(b: ModelBuilder, x: number, y: number, z: number, color: number, h = 0.5): void {
  b.box({ x, y, z, w: 0.02, d: 0.02, h, wall: plain(C.white) });
  b.box({ x: x + 0.09, y: y + h - 0.12, z, w: 0.16, d: 0.012, h: 0.1, wall: plain(color) });
}

/** Light on top of a power plant, seen from every side. It burns at night while the grid has consumers. */
function plantLamp(b: ModelBuilder, x: number, y: number, z: number, size = 0.1): void {
  b.box({ x, y, z, w: size, d: size, h: size * 0.7, wall: { color: 0xffe6af, facade: Facade.lamp } });
}

/** Flared shell on a dark intake with a recessed lip and open throat. */
function coolingTower(b: ModelBuilder, x: number, z: number, r: number, h: number): void {
  const shell = { x, z, sides: 20, wall: plain(0xd8d3c8), cap: null };
  b.cylinder({ ...shell, y: 0.025, r: r * 0.94, h: h * 0.1, wall: plain(C.dark) });
  const profile = [
    [0.1, 1],
    [0.32, 0.82],
    [0.55, 0.69],
    [0.72, 0.66],
    [0.87, 0.69],
    [1, 0.765],
  ];
  for (let i = 1; i < profile.length; i++) {
    const [low, base] = profile[i - 1];
    const [high, top] = profile[i];
    b.cylinder({ ...shell, y: 0.025 + low * h, r: r * base, top: r * top, h: (high - low) * h });
  }
  b.cylinder({ ...shell, y: h - 0.034, r: r * 0.795, h: 0.07, cap: C.white, wall: plain(C.concreteDark) });
  b.cylinder({ ...shell, y: h + 0.036, r: r * 0.705, h: 0.004, cap: C.steelDark });
  b.cylinder({ ...shell, y: h + 0.04, r: r * 0.617, h: 0.002, cap: 0x252c37 });
  b.props(() => {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      rod(
        b,
        [x + r * Math.cos(a), 0.025, z + r * Math.sin(a)],
        [x + r * Math.cos(a + 0.15), 0.03 + h * 0.1, z + r * Math.sin(a + 0.15)],
        0.023,
        0.019,
        C.concrete,
        4,
      );
    }
  });
}

function parkingRow(b: ModelBuilder, x: number, z: number, n: number, step = 0.17): void {
  const paint = [C.red, C.white, C.blue, C.dark, C.yellow];
  b.patch(x + ((n - 1) * step) / 2, z, n * step, 0.22, 0.031, C.asphalt);
  for (let i = 0; i < n; i++) b.patch(x + (i - 0.5) * step, z, 0.009, 0.19, 0.033, C.white);
  for (let i = 0; i < n; i++) b.car(x + i * step, z, true, paint[(i * 3 + n) % 5]);
}

function helipad(b: ModelBuilder, x: number, y: number, z: number): void {
  const pad = { x, z, sides: 24, wall: plain(C.dark) };
  b.cylinder({ ...pad, y, r: 0.335, h: 0.055, cap: 0x44655e });
  b.cylinder({ ...pad, y: y + 0.055, r: 0.285, h: 0.003, cap: C.yellow });
  b.cylinder({ ...pad, y: y + 0.058, r: 0.253, h: 0.003, cap: 0x44655e });
  for (const dir of [-1, 1]) {
    b.patch(x + dir * 0.09, z, 0.052, 0.29, y + 0.064, C.white);
    for (const side of [-1, 1])
      b.box({
        x: x + dir * 0.215,
        y: y + 0.055,
        z: z + side * 0.215,
        w: 0.031,
        d: 0.031,
        h: 0.022,
        wall: { color: C.yellow, facade: Facade.lamp },
      });
  }
  b.patch(x, z, 0.13, 0.05, y + 0.064, C.white);
}

/** Enamel face, brass bezel and dark hands on a south-facing clock tower. */
function clockFace(b: ModelBuilder, y: number, z: number, r: number): void {
  rod(b, [0, y, z], [0, y, z + 0.034], r, r, C.dark, 16);
  rod(b, [0, y, z + 0.034], [0, y, z + 0.046], r * 0.92, r * 0.92, C.yellow, 16);
  rod(b, [0, y, z + 0.046], [0, y, z + 0.052], r * 0.81, r * 0.81, C.white, 16);
  for (const [dx, dy] of [
    [-0.43, 0.29],
    [0.44, 0.45],
  ])
    rod(b, [0, y, z + 0.054], [dx * r, y + dy * r, z + 0.054], r * 0.095, r * 0.065, C.dark, 5);
}

function bench(b: ModelBuilder, x: number, z: number): void {
  for (const side of [-1, 1]) b.slab(x + side * 0.085, z, 0.026, 0.077, 0.031, 0.077, C.steelDark);
  b.slab(x, z, 0.261, 0.083, 0.105, 0.022, C.timber);
  b.slab(x, z - 0.037, 0.261, 0.023, 0.126, 0.074, C.timber);
}

export const civic: Record<string, (v: number) => ModelBuilder> = {
  coal: () => {
    const b = start(4, C.gravel);
    b.box({
      x: -0.5,
      y: 0.025,
      z: -0.7,
      w: 2,
      d: 1.3,
      h: 1.1,
      wall: windows(C.brick, Facade.industrial),
      roof: C.roofTar,
      parapet: 0.05,
    });
    b.box({
      x: -0.5,
      y: 0.025,
      z: 0.2,
      w: 1.5,
      d: 0.6,
      h: 0.6,
      wall: windows(C.brickDark, Facade.industrial),
      roof: C.roofGravel,
      parapet: 0.04,
    });
    for (const x of [-1.1, -0.4, 0.3]) chimney(b, x, -1.5, 0.17, 2.6);
    coolingTower(b, 1.25, -1.05, 0.55, 1.5);
    // Coal heaps with a conveyor.
    b.patch(1.09, 0.95, 1.56, 1.62, 0.032, C.concreteDark);
    for (const [x, z, r] of [
      [1.2, 0.61, 0.5],
      [0.8, 1.12, 0.43],
      [1.44, 1.34, 0.37],
      [1.41, 0.92, 0.38],
      [0.79, 1.49, 0.25],
    ] as const) {
      b.cylinder({ x, y: 0.025, z, r, top: r * 0.33, h: r * 0.61, sides: 8, wall: plain(0x353942), cap: 0x454954 });
    }
    b.quad([0.23, 0.52, 0.47], [1.2, 0.54, 0.65], [1.2, 0.54, 0.53], [0.23, 0.52, 0.35], plain(C.dark));
    for (const d of [-0.07, 0.07]) {
      rod(b, [0.23, 0.54, 0.41 + d], [1.2, 0.56, 0.59 + d], 0.023, 0.023, C.yellow, 4);
      b.slab(1.18, 0.59 + d, 0.045, 0.045, 0.03, 0.53, C.steelDark);
    }
    b.box({ x: -1.4, y: 0.025, z: 1.3, w: 0.7, d: 0.4, h: 0.3, wall: windows(C.cream), roof: C.roofRed });
    b.props(() => {
      parkingRow(b, -0.8, 1.45, 5);
      for (const x of [-1.12, -0.65, -0.18, 0.29]) {
        b.slab(x, -0.65, 0.28, 0.91, 1.125, 0.088, C.steelDark);
        for (let i = 0; i < 5; i++) b.patch(x, -0.99 + i * 0.17, 0.232, 0.142, 1.216, 0x93bac7);
      }
      for (const x of [-1.03, -0.77, -0.51]) b.vent(x, 0.625, 0.24);
      for (const x of [-1.05, -0.51, 0.03]) b.slab(x, 0.502, 0.335, 0.024, 0.035, 0.25, C.steelDark);
    });
    plantLamp(b, 0.36, 1.125, -0.13, 0.11);
    return b;
  },
  gas: () => {
    const b = start(4, C.gravel);
    for (const x of [-1.1, -0.1]) {
      b.box({
        x,
        y: 0.025,
        z: -0.5,
        w: 0.8,
        d: 1.7,
        h: 0.7,
        wall: windows(C.steel, Facade.industrial),
        roof: C.roofTar,
        parapet: 0.04,
      });
      b.cylinder({ x, y: 0.7, z: -1.05, r: 0.16, top: 0.13, h: 1.1, sides: 10, wall: plain(C.white), cap: C.dark });
      b.cylinder({ x, y: 1.55, z: -1.05, r: 0.142, h: 0.1, sides: 10, wall: plain(C.red), cap: null });
    }
    for (const z of [-1.1, 0.1]) {
      b.cylinder({ x: 1.2, y: 0.025, z, r: 0.5, h: 0.62, sides: 14, wall: plain(C.white), cap: C.concrete });
      for (const y of [0.12, 0.52])
        b.cylinder({ x: 1.2, z, y, r: 0.507, h: 0.045, sides: 14, wall: plain(C.rust), cap: null });
      b.cylinder({
        x: 1.2,
        z,
        y: 0.645,
        r: 0.38,
        top: 0.12,
        h: 0.06,
        sides: 14,
        wall: plain(C.white),
        cap: C.steelDark,
      });
    }
    b.box({ x: 0.1, y: 0.35, z: 0.55, w: 1.8, d: 0.07, h: 0.07, wall: plain(C.yellow) });
    b.box({
      x: -1,
      y: 0.025,
      z: 1.3,
      w: 1.1,
      d: 0.5,
      h: 0.32,
      wall: windows(C.cream, Facade.ribbon),
      roof: C.roofGravel,
      parapet: 0.03,
    });
    for (const x of [0.4, 0.9, 1.5]) b.tree(x, 1.5, 0.36);
    b.props(() => {
      parkingRow(b, -0.2, 1.05, 4);
      for (const x of [-1.1, -0.1]) for (const z of [-0.5, -0.21, 0.08]) b.vent(x, 0.725, z);
      for (const z of [-1.1, 0.1]) {
        rod(b, [0.39, 0.34, z], [0.8, 0.34, z], 0.044, 0.044, C.yellow);
        rod(b, [0.39, 0.34, z], [0.39, 0.34, 0.55], 0.044, 0.044, C.yellow);
      }
    });
    plantLamp(b, -0.6, 0.345, 1.3, 0.14);
    return b;
  },
  nuclear: () => {
    const b = start(4, C.lawn, 0.1);
    coolingTower(b, -1.05, -1, 0.72, 2.1);
    coolingTower(b, 0.65, -1.15, 0.72, 2.1);
    b.cylinder({ x: 1.1, y: 0.025, z: 0.45, r: 0.42, h: 0.75, sides: 16, wall: plain(C.white), cap: null });
    b.cylinder({
      x: 1.1,
      y: 0.775,
      z: 0.45,
      r: 0.42,
      top: 0.26,
      h: 0.2,
      sides: 16,
      wall: plain(C.concrete),
      cap: null,
    });
    b.cylinder({ x: 1.1, y: 0.975, z: 0.45, r: 0.26, top: 0, h: 0.08, sides: 16, wall: plain(C.concrete) });
    b.box({
      x: -0.35,
      y: 0.025,
      z: 0.5,
      w: 1.9,
      d: 0.7,
      h: 0.6,
      wall: windows(C.concrete, Facade.ribbon),
      roof: C.roofSlate,
      parapet: 0.04,
    });
    b.box({ x: 1.55, y: 0.025, z: -0.2, w: 0.06, d: 0.06, h: 1.7, wall: plain(C.red) });
    for (const x of [-1.5, -0.9, -0.3, 0.3, 0.9, 1.5]) b.tree(x, 1.6, 0.34);
    b.props(() => parkingRow(b, -1.2, 1.2, 8));
    plantLamp(b, 1.55, 1.725, -0.2, 0.14);
    return b;
  },
  solar: () => {
    const b = start(4, C.lawnDark, 0.05);
    for (let r = 0; r < 6; r++) {
      const z = -1.6 + r * 0.55;
      b.quad(
        [-1.7, 0.1, z + 0.17],
        [1.7, 0.1, z + 0.17],
        [1.7, 0.34, z - 0.14],
        [-1.7, 0.34, z - 0.14],
        { color: 0x2c4f86, facade: Facade.glass },
        27,
        2,
      );
      b.quad(
        [1.7, 0.1, z - 0.14],
        [-1.7, 0.1, z - 0.14],
        [-1.7, 0.34, z - 0.14],
        [1.7, 0.34, z - 0.14],
        plain(C.steelDark),
      );
    }
    b.box({ x: 1.2, y: 0.025, z: 1.65, w: 0.7, d: 0.3, h: 0.26, wall: windows(C.white), roof: C.roofGreen });
    plantLamp(b, 1.2, 0.285, 1.65, 0.14);
    return b;
  },
  fusion: () => {
    const b = start(4, C.plaza);
    b.cylinder({ x: 0, y: 0.025, z: -0.3, r: 1.35, h: 0.5, sides: 24, wall: windows(C.white), cap: C.roofSlate });
    b.cylinder({ x: 0, y: 0.525, z: -0.3, r: 1.05, top: 0.9, h: 0.35, sides: 24, wall: plain(0xbfe3ea), cap: C.white });
    b.cylinder({ x: 0, y: 0.87, z: -0.3, r: 0.5, top: 0.36, h: 0.7, sides: 16, wall: plain(0x6fd0de), cap: C.white });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.box({
        x: Math.cos(a) * 1.4,
        y: 0.025,
        z: -0.3 + Math.sin(a) * 1.4,
        w: 0.14,
        d: 0.14,
        h: 0.95,
        wall: plain(C.steelDark),
        roof: C.teal,
        turn: a,
      });
    }
    b.box({
      x: 0,
      y: 0.025,
      z: 1.5,
      w: 1.6,
      d: 0.4,
      h: 0.34,
      wall: windows(C.white, Facade.glass),
      roof: C.roofGravel,
      parapet: 0.03,
    });
    for (const x of [-1.6, -1.2, 1.2, 1.6]) b.tree(x, 1.6, 0.36);
    plantLamp(b, 0, 1.57, -0.3, 0.2);
    return b;
  },
  wind: () => {
    const b = new ModelBuilder();
    b.cylinder({ y: -0.02, r: 0.16, h: 0.05, sides: 10, wall: plain(C.concrete) });
    b.cylinder({ y: 0.03, r: 0.045, top: 0.026, h: 1.55, sides: 8, wall: plain(C.white) });
    b.box({ y: 1.55, z: -0.02, w: 0.08, d: 0.2, h: 0.08, wall: plain(C.white) });
    plantLamp(b, 0, 1.63, -0.02);
    return b;
  },
  hydro: () => {
    // Dam across the stream. The high side is north before the building is turned.
    const b = new ModelBuilder();
    b.box({ y: -0.45, z: -0.16, w: 0.98, d: 0.2, h: 1, wall: plain(C.concrete), roof: C.concreteDark });
    for (const x of [-0.3, 0, 0.3]) {
      b.quad(
        [x - 0.09, 0, 0.24],
        [x + 0.09, 0, 0.24],
        [x + 0.09, 0.42, -0.05],
        [x - 0.09, 0.42, -0.05],
        plain(0xd7eef2),
      );
      b.box({ x: x + 0.15, y: -0.2, z: 0.02, w: 0.06, d: 0.24, h: 0.7, wall: plain(C.concreteDark) });
    }
    b.box({ x: 0.32, y: 0.55, z: -0.16, w: 0.26, d: 0.24, h: 0.2, wall: windows(C.cream), roof: C.roofRed });
    plantLamp(b, 0.32, 0.75, -0.16, 0.14);
    return b;
  },
  pump: () => {
    const b = start(1, C.gravel);
    b.box({ x: -0.12, y: 0.025, z: -0.12, w: 0.44, d: 0.4, h: 0.26, wall: windows(C.cream), roof: C.roofTar });
    b.hip({ x: -0.12, y: 0.285, z: -0.12, w: 0.44, d: 0.4, h: 0.14, roof: C.teal });
    b.cylinder({ x: 0.26, y: 0.025, z: 0.1, r: 0.11, h: 0.24, sides: 10, wall: plain(C.blue), cap: C.steel });
    b.box({ x: 0.08, y: 0.08, z: 0.28, w: 0.62, d: 0.06, h: 0.06, wall: plain(C.blue) });
    return b;
  },
  tower: () => {
    const b = start(2, C.lawn);
    for (const [x, z] of [
      [-0.3, -0.3],
      [0.3, -0.3],
      [0.3, 0.3],
      [-0.3, 0.3],
    ] as const) {
      b.box({ x, y: 0.025, z, w: 0.06, d: 0.06, h: 1.05, wall: plain(C.steelDark) });
      b.slab(x, z, 0.13, 0.13, 0.025, 0.1, C.concrete);
      rod(b, [x, 0.12, z], [-x, 1.06, z], 0.017, 0.017, C.steelDark, 4);
      rod(b, [x, 0.12, z], [x, 1.06, -z], 0.017, 0.017, C.steelDark, 4);
    }
    b.cylinder({ y: 0.025, r: 0.07, h: 1.05, sides: 8, wall: plain(C.steel) });
    b.cylinder({ y: 1, r: 0.34, top: 0.55, h: 0.2, sides: 16, wall: plain(C.white), cap: null });
    b.cylinder({ y: 1.2, r: 0.55, h: 0.4, sides: 16, wall: plain(C.white), cap: null });
    b.cylinder({ y: 1.38, r: 0.556, h: 0.09, sides: 16, wall: plain(C.blue), cap: null });
    b.cylinder({ y: 1.6, r: 0.58, top: 0, h: 0.22, sides: 16, wall: plain(C.roofSlate) });
    for (const y of [1.18, 1.585]) b.cylinder({ y, r: 0.57, h: 0.028, sides: 16, wall: plain(C.steelDark), cap: null });
    b.cylinder({ y: 1.765, r: 0.133, h: 0.087, sides: 12, wall: plain(C.steel), cap: C.dark });
    b.props(() => {
      for (const side of [-1, 1]) b.slab(0.3 + side * 0.054, 0.336, 0.015, 0.018, 0.115, 1.029, C.steel);
      for (let rung = 0; rung < 10; rung++) b.slab(0.3, 0.336, 0.122, 0.021, 0.17 + rung * 0.1, 0.014, C.steel);
    });
    b.tree(0.7, 0.7, 0.4);
    b.tree(-0.7, 0.6, 0.34, 0.03, "pine");
    return b;
  },
  station: () => {
    const b = start(2, C.plaza);
    b.box({
      x: 0,
      y: 0.025,
      z: -0.15,
      w: 1.5,
      d: 0.6,
      h: 0.36,
      wall: windows(C.brick, Facade.shop),
      roof: C.roofSlate,
    });
    b.gable({ x: 0, y: 0.385, z: -0.15, w: 1.5, d: 0.6, h: 0.26, roof: C.roofSlate, wall: plain(C.brick) });
    b.box({ x: 0, y: 0.025, z: -0.1, w: 0.34, d: 0.72, h: 0.85, wall: windows(C.sandstone), roof: C.roofGreen });
    b.hip({ x: 0, y: 0.875, z: -0.1, w: 0.34, d: 0.72, h: 0.24, roof: C.roofGreen });
    clockFace(b, 0.69, 0.258, 0.134);
    b.slab(0, 0.275, 0.22, 0.04, 0.03, 0.235, C.dark);
    b.slab(0, 0.325, 0.44, 0.19, 0.265, 0.038, C.roofGreen);
    b.slab(0, 0.49, 0.41, 0.244, 0.027, 0.036, C.concrete);
    b.slab(0, -0.72, 1.8, 0.3, 0.025, 0.05, C.concrete);
    b.slab(0, -0.72, 1.6, 0.26, 0.34, 0.03, C.roofRed);
    for (const x of [-0.6, 0, 0.6])
      b.box({ x, y: 0.07, z: -0.72, w: 0.03, d: 0.03, h: 0.28, wall: plain(C.steelDark) });
    b.props(() => {
      for (const x of [-0.6, -0.35, 0.45, 0.7]) b.car(x, 0.6, false, C.yellow);
    });
    return b;
  },
  metro: () => {
    const b = start(1, C.plaza);
    b.box({ x: 0, y: 0.025, z: -0.06, w: 0.5, d: 0.6, h: 0.03, wall: plain(C.dark) });
    for (const x of [-0.27, 0.27]) b.box({ x, y: 0.025, z: -0.06, w: 0.04, d: 0.62, h: 0.18, wall: plain(C.concrete) });
    b.box({ x: 0, y: 0.32, z: -0.1, w: 0.68, d: 0.72, h: 0.04, wall: plain(C.teal), roof: 0x9fd6d2 });
    for (const x of [-0.3, 0.3]) b.box({ x, y: 0.025, z: -0.4, w: 0.04, d: 0.04, h: 0.3, wall: plain(C.steelDark) });
    b.box({ x: 0.36, y: 0.025, z: 0.34, w: 0.03, d: 0.03, h: 0.5, wall: plain(C.steelDark) });
    b.box({ x: 0.36, y: 0.46, z: 0.34, w: 0.17, d: 0.04, h: 0.17, wall: plain(C.blue) });
    return b;
  },
  bus: () => {
    const b = start(2, C.asphalt);
    b.box({
      x: 0,
      y: 0.025,
      z: -0.45,
      w: 1.6,
      d: 0.7,
      h: 0.45,
      wall: windows(C.cream, Facade.industrial),
      roof: C.steel,
    });
    b.gable({ x: 0, y: 0.475, z: -0.45, w: 1.6, d: 0.7, h: 0.16, roof: C.steel, wall: plain(C.cream) });
    b.box({
      x: 0.62,
      y: 0.025,
      z: 0.05,
      w: 0.32,
      d: 0.3,
      h: 0.3,
      wall: windows(C.orange, Facade.shop),
      roof: C.roofTar,
    });
    for (const x of [-0.7, -0.45, -0.2, 0.05]) {
      b.box({ x, y: 0.05, z: 0.45, w: 0.13, d: 0.42, h: 0.14, wall: plain(C.orange), roof: C.white });
      b.slab(x, 0.45, 0.132, 0.422, 0.115, 0.055, C.dark);
      for (const z of [0.3, 0.6]) b.slab(x, z, 0.144, 0.057, 0.03, 0.053, C.dark);
      b.patch(x - 0.125, 0.45, 0.013, 0.6, 0.031, C.white);
    }
    return b;
  },
  police: () => {
    const b = start(3, C.asphalt);
    b.box({
      x: -0.3,
      y: 0.025,
      z: -0.4,
      w: 1.8,
      d: 1.2,
      h: FLOOR * 3,
      wall: windows(0xc9d2da, Facade.ribbon),
      roof: C.roofGravel,
      parapet: 0.05,
    });
    b.box({
      x: -0.85,
      y: 0.44,
      z: -0.5,
      w: 0.6,
      d: 0.7,
      h: FLOOR * 3,
      wall: windows(C.blue, Facade.ribbon),
      roof: C.roofTar,
      parapet: 0.05,
    });
    b.box({
      x: 0.95,
      y: 0.025,
      z: -0.6,
      w: 0.6,
      d: 0.8,
      h: FLOOR * 1.6,
      wall: windows(0xc9d2da, Facade.industrial),
      roof: C.roofTar,
    });
    helipad(b, 0.2, 0.445, -0.4);
    b.box({ x: -0.3, y: 0.025, z: 0.28, w: 0.5, d: 0.2, h: 0.24, wall: plain(C.blue), roof: C.white });
    b.slab(-0.96, -0.68, 0.032, 0.032, 0.85, 0.6, C.red);
    for (const y of [1.05, 1.22, 1.39]) b.slab(-0.96, -0.68, 0.19, 0.023, y, 0.023, C.steel);
    b.slab(-0.3, 0.39, 0.35, 0.021, 0.029, 0.185, C.dark);
    b.slab(-0.3, 0.4, 0.62, 0.21, 0.235, 0.031, C.white);
    for (let i = 0; i < 5; i++) {
      const x = -0.9 + i * 0.32;
      b.car(x, 0.95, true, C.blue);
      b.slab(x, 0.95, 0.055, 0.028, 0.091, 0.018, C.red);
      b.patch(x - 0.15, 0.95, 0.012, 0.42, 0.032, C.white);
    }
    b.props(() => {
      flag(b, 1.1, 0.03, 0.9, C.blue);
      b.vent(-0.73, 0.86, -0.38);
      b.vent(0.96, 0.249, -0.55);
      b.vent(0.96, 0.249, -0.78);
      b.patch(-0.3, 0.855, 0.026, 0.92, 0.032, C.yellow);
    });
    return b;
  },
  fire: () => {
    const b = start(3, C.asphalt);
    b.box({
      x: -0.15,
      y: 0.025,
      z: -0.35,
      w: 1.9,
      d: 1.2,
      h: FLOOR * 2.6,
      wall: windows(C.brick),
      roof: C.roofTar,
      parapet: 0.05,
    });
    b.box({ x: 1, y: 0.025, z: -0.65, w: 0.42, d: 0.42, h: 1.5, wall: windows(C.brickDark), roof: C.roofRed });
    b.hip({ x: 1, y: 1.525, z: -0.65, w: 0.42, d: 0.42, h: 0.22, roof: C.roofRed });
    b.slab(-0.15, 0.28, 1.93, 0.123, 0.296, 0.045, C.red);
    b.slab(1, -0.65, 0.48, 0.48, 1.295, 0.046, C.cream);
    for (const x of [-0.8, -0.35, 0.1, 0.55]) {
      b.slab(x, 0.255, 0.36, 0.02, 0.025, 0.267, C.dark);
      b.slab(x, 0.27, 0.311, 0.017, 0.025, 0.25, C.white);
      b.slab(x, 0.28, 0.293, 0.014, 0.169, 0.05, C.dark);
      for (const y of [0.07, 0.119, 0.249]) b.slab(x, 0.28, 0.31, 0.008, y, 0.012, C.steel);
      b.patch(x - 0.205, 0.74, 0.019, 0.866, 0.032, C.yellow);
    }
    for (const x of [-0.8, 0.1]) {
      b.slab(x, 0.68, 0.18, 0.486, 0.06, 0.136, C.red);
      b.slab(x, 0.85, 0.178, 0.15, 0.152, 0.067, C.dark);
      b.slab(x, 0.85, 0.185, 0.153, 0.219, 0.021, C.white);
      b.slab(x, 0.85, 0.135, 0.038, 0.24, 0.025, C.blue);
      for (const z of [0.505, 0.841]) b.slab(x, z, 0.195, 0.067, 0.032, 0.065, 0x1d2126);
      for (const side of [-1, 1]) b.slab(x + side * 0.042, 0.608, 0.02, 0.31, 0.196, 0.033, C.steel);
      for (let i = 0; i < 5; i++) b.slab(x, 0.483 + i * 0.059, 0.073, 0.017, 0.205, 0.02, C.white);
    }
    b.tree(-1.2, 1.15, 0.42);
    b.props(() => {
      flag(b, 1.15, 0.03, 0.9, C.red);
      for (const x of [-0.85, -0.53, 0.51]) b.vent(x, 0.389, -0.713);
      for (const x of [-0.74, -0.14, 0.46]) {
        b.slab(x, -0.2, 0.402, 0.202, 0.389, 0.047, C.steel);
        b.patch(x, -0.2, 0.354, 0.16, 0.438, 0x52859b);
      }
    });
    return b;
  },
  prison: () => {
    const b = start(4, C.gravel);
    const wall = plain(C.concreteDark);
    b.box({ z: -1.72, y: 0.025, w: 3.5, d: 0.08, h: 0.42, wall });
    b.box({ z: 1.72, y: 0.025, w: 3.5, d: 0.08, h: 0.42, wall });
    b.box({ x: -1.72, y: 0.025, w: 0.08, d: 3.5, h: 0.42, wall });
    b.box({ x: 1.72, y: 0.025, w: 0.08, d: 3.5, h: 0.42, wall });
    for (const [x, z] of [
      [-1.7, -1.7],
      [1.7, -1.7],
      [1.7, 1.7],
      [-1.7, 1.7],
    ] as const) {
      b.box({ x, y: 0.025, z, w: 0.26, d: 0.26, h: 0.72, wall: windows(C.concrete, Facade.shop), roof: C.roofRed });
    }
    for (const x of [-0.9, 0, 0.9])
      b.box({
        x,
        y: 0.025,
        z: -0.55,
        w: 0.55,
        d: 1.7,
        h: FLOOR * 4,
        wall: windows(C.sandstone, Facade.industrial),
        roof: C.roofTar,
        parapet: 0.04,
      });
    b.box({ x: 0, y: 0.025, z: 0.4, w: 2.4, d: 0.4, h: FLOOR * 3, wall: windows(C.sandstone), roof: C.roofTar });
    b.patch(0.7, 1.1, 1.3, 0.7, 0.032, C.lawnDark);
    b.box({ x: -0.9, y: 0.025, z: 1.5, w: 0.6, d: 0.35, h: 0.45, wall: windows(C.concrete), roof: C.roofSlate });
    return b;
  },
  hospital: () => {
    const b = start(3, C.plaza);
    b.box({
      x: -0.2,
      y: 0.025,
      z: -0.45,
      w: 1.9,
      d: 0.8,
      h: FLOOR * 7,
      wall: windows(C.white, Facade.ribbon),
      roof: C.roofGravel,
      parapet: 0.05,
    });
    b.box({
      x: 0.6,
      y: 0.025,
      z: 0.25,
      w: 0.8,
      d: 1,
      h: FLOOR * 4,
      wall: windows(C.white, Facade.ribbon),
      roof: C.roofGravel,
      parapet: 0.05,
    });
    helipad(b, 0.6, FLOOR * 4 + 0.025, 0.3);
    b.box({ x: -0.8, y: FLOOR * 5.4, z: -0.04, w: 0.09, d: 0.03, h: 0.3, wall: plain(C.red) });
    b.box({ x: -0.8, y: FLOOR * 5.4 + 0.105, z: -0.04, w: 0.3, d: 0.03, h: 0.09, wall: plain(C.red) });
    b.box({ x: -0.55, y: 0.025, z: 0.2, w: 0.7, d: 0.4, h: 0.22, wall: windows(C.white, Facade.shop), roof: C.red });
    b.slab(-0.55, 0.4, 0.82, 0.32, 0.223, 0.037, C.red);
    for (const x of [-0.91, -0.19]) b.slab(x, 0.51, 0.036, 0.036, 0.028, 0.2, C.white);
    b.slab(-0.7, -0.45, 0.45, 0.38, 1.005, 0.167, C.concrete);
    b.slab(-0.7, -0.45, 0.49, 0.4, 1.172, 0.031, C.steelDark);
    for (const [x, z] of [
      [-1.2, 0.5],
      [-1.2, 1.15],
      [1.25, 1.2],
    ] as const)
      b.tree(x, z, 0.42);
    b.props(() => {
      for (const x of [-0.16, 0.106, 0.372]) b.vent(x, 1.005, -0.57);
      b.slab(-0.55, 0.66, 0.282, 0.12, 0.04, 0.133, C.white);
      b.slab(-0.55, 0.66, 0.285, 0.124, 0.08, 0.026, C.red);
      b.slab(-0.46, 0.66, 0.066, 0.122, 0.108, 0.042, C.dark);
      b.slab(-0.49, 0.66, 0.033, 0.092, 0.173, 0.024, C.blue);
      parkingRow(b, -0.7, 1.05, 6);
    });
    return b;
  },
  school: () => {
    const b = start(3, C.lawn);
    b.box({ x: -0.25, y: 0.025, z: -0.75, w: 2, d: 0.6, h: FLOOR * 2.4, wall: windows(C.brick), roof: C.roofBrown });
    b.gable({
      x: -0.25,
      y: 0.025 + FLOOR * 2.4,
      z: -0.75,
      w: 2,
      d: 0.6,
      h: 0.26,
      roof: C.roofBrown,
      wall: plain(C.brick),
    });
    b.box({ x: -0.95, y: 0.025, z: -0.1, w: 0.6, d: 0.9, h: FLOOR * 2, wall: windows(C.brick), roof: C.roofBrown });
    b.gable({
      x: -0.95,
      y: 0.025 + FLOOR * 2,
      z: -0.1,
      w: 0.6,
      d: 0.9,
      h: 0.24,
      roof: C.roofBrown,
      wall: plain(C.brick),
      alongZ: true,
    });
    b.box({ x: 0.05, y: 0.35, z: -0.7, w: 0.24, d: 0.24, h: 0.6, wall: windows(C.white), roof: C.roofGreen });
    b.hip({ x: 0.05, y: 0.95, z: -0.7, w: 0.24, d: 0.24, h: 0.24, roof: C.roofGreen });
    b.patch(0.45, 0.4, 1.3, 0.8, 0.032, 0xb5634b);
    b.patch(0.45, 0.4, 1, 0.5, 0.035, C.lawnDark);
    for (const side of [-1, 1]) {
      b.patch(0.45, 0.4 + side * 0.22, 0.91, 0.014, 0.038, C.white);
      b.patch(0.45 + side * 0.45, 0.4, 0.014, 0.44, 0.038, C.white);
      b.slab(0.45 + side * 0.458, 0.4, 0.023, 0.181, 0.133, 0.016, C.white);
      for (const end of [-1, 1]) b.slab(0.45 + side * 0.458, 0.4 + end * 0.083, 0.016, 0.016, 0.037, 0.1, C.white);
    }
    b.patch(0.45, 0.4, 0.013, 0.44, 0.038, C.white);
    for (const [x, z] of [
      [-1.2, 0.8],
      [-0.7, 1.2],
      [1.25, -0.2],
      [1.25, 1.2],
    ] as const)
      b.tree(x, z, 0.42);
    b.props(() => {
      b.box({ x: 1.15, y: 0.05, z: 0.95, w: 0.14, d: 0.4, h: 0.14, wall: plain(C.yellow) });
      flag(b, 0.25, 0.03, -0.25, C.red);
    });
    return b;
  },
  college: () => {
    const b = start(4, C.lawn, 0.1);
    b.box({ x: 0, y: 0.025, z: -1.25, w: 2.9, d: 0.7, h: FLOOR * 3.4, wall: windows(C.sandstone), roof: C.roofSlate });
    b.gable({
      x: 0,
      y: 0.025 + FLOOR * 3.4,
      z: -1.25,
      w: 2.9,
      d: 0.7,
      h: 0.32,
      roof: C.roofSlate,
      wall: plain(C.sandstone),
    });
    for (const x of [-1.3, 1.3]) {
      b.box({ x, y: 0.025, z: 0, w: 0.65, d: 1.8, h: FLOOR * 3, wall: windows(C.sandstone), roof: C.roofSlate });
      b.gable({
        x,
        y: 0.025 + FLOOR * 3,
        z: 0,
        w: 0.65,
        d: 1.8,
        h: 0.3,
        roof: C.roofSlate,
        wall: plain(C.sandstone),
        alongZ: true,
      });
    }
    b.box({ x: 0, y: 0.025, z: -1.1, w: 0.5, d: 0.5, h: 1.6, wall: windows(C.cream), roof: C.roofGreen });
    b.hip({ x: 0, y: 1.625, z: -1.1, w: 0.5, d: 0.5, h: 0.6, roof: C.roofGreen });
    b.patch(0, 0.4, 0.2, 2.5, 0.032, C.plaza);
    b.patch(0, 0.3, 1.8, 0.2, 0.033, C.plaza);
    b.cylinder({ y: 0.03, z: 0.3, r: 0.24, h: 0.05, sides: 14, wall: plain(C.concrete), cap: C.pool });
    for (const [x, z] of [
      [-0.6, -0.3],
      [0.6, -0.3],
      [-0.6, 0.9],
      [0.6, 0.9],
      [-1.6, 1.5],
      [1.6, 1.5],
      [-0.8, 1.6],
      [0.8, 1.6],
    ] as const)
      b.tree(x, z, 0.46);
    return b;
  },
  library: () => {
    const b = start(2, C.plaza);
    b.box({ x: 0, y: 0.025, z: -0.2, w: 1.4, d: 0.9, h: 0.1, wall: plain(C.concrete) });
    b.box({ x: 0, y: 0.125, z: -0.25, w: 1.2, d: 0.7, h: 0.46, wall: windows(C.cream), roof: C.roofGreen });
    b.gable({
      x: 0,
      y: 0.585,
      z: -0.16,
      w: 1.3,
      d: 0.88,
      h: 0.24,
      roof: C.roofGreen,
      wall: plain(C.cream),
      eaves: 0.02,
      alongZ: true,
    });
    for (const x of [-0.5, -0.25, 0, 0.25, 0.5])
      b.cylinder({ x, y: 0.125, z: 0.2, r: 0.045, h: 0.46, sides: 7, wall: plain(C.white) });
    for (const x of [-0.72, 0.72]) b.tree(x, 0.72, 0.4);
    return b;
  },
  museum: () => {
    const b = start(3, C.plaza);
    b.slab(0, -0.3, 2.3, 1.6, 0.025, 0.12, C.concrete);
    b.box({
      x: 0,
      y: 0.145,
      z: -0.4,
      w: 2,
      d: 1.2,
      h: 0.6,
      wall: plain(C.sandstone),
      roof: C.roofGravel,
      parapet: 0.06,
    });
    b.cylinder({ x: 0, y: 0.78, z: -0.4, r: 0.46, h: 0.2, sides: 16, wall: windows(C.sandstone), cap: null });
    b.cylinder({ x: 0, y: 0.98, z: -0.4, r: 0.46, top: 0.28, h: 0.2, sides: 16, wall: plain(C.roofGreen), cap: null });
    b.cylinder({ x: 0, y: 1.18, z: -0.4, r: 0.28, top: 0, h: 0.12, sides: 16, wall: plain(C.roofGreen) });
    for (let i = 0; i < 8; i++)
      b.cylinder({ x: -0.7 + i * 0.2, y: 0.145, z: 0.38, r: 0.05, h: 0.56, sides: 7, wall: plain(C.white) });
    b.box({ x: 0, y: 0.7, z: 0.33, w: 1.7, d: 0.24, h: 0.08, wall: plain(C.white) });
    for (const x of [-0.95, 0.95]) b.box({ x, y: 0.15, z: 0.34, w: 0.16, d: 0.02, h: 0.5, wall: plain(C.red) });
    for (const x of [-1.2, 1.2]) for (const z of [0.7, 1.2]) b.tree(x, z, 0.4);
    b.cylinder({ x: 0, y: 0.03, z: 1, r: 0.22, h: 0.05, sides: 12, wall: plain(C.concrete), cap: C.pool });
    return b;
  },
  park: (v) => {
    const b = start(1, C.lawn, 0.05);
    b.patch(0, 0, 0.12, 0.86, 0.031, C.plaza);
    if (v % 2) b.cylinder({ y: 0.03, r: 0.16, h: 0.05, sides: 12, wall: plain(C.concrete), cap: C.pool });
    else b.patch(0, 0, 0.86, 0.12, 0.032, C.plaza);
    for (const [x, z, s] of [
      [-0.3, -0.28, 0.48],
      [0.3, -0.3, 0.4],
      [0.31, 0.29, 0.46],
      [-0.29, 0.31, 0.38],
    ] as const)
      b.tree(x, z, s);
    b.props(() => {
      for (const x of [-0.16, 0.16]) b.slab(x, 0.18, 0.05, 0.14, 0.03, 0.035, C.timber);
    });
    return b;
  },
  bigpark: (v) => {
    const b = start(3, C.lawn, 0.05);
    b.patch(0, 0, 0.16, 2.8, 0.031, C.plaza);
    b.patch(0, 0.35, 2.8, 0.16, 0.032, C.plaza);
    const pond = { x: -0.72, z: -0.6, sides: 20, wall: plain(C.concrete) };
    b.cylinder({ ...pond, y: 0.026, r: 0.551, h: 0.062, cap: C.plaza });
    b.cylinder({ ...pond, y: 0.088, r: 0.485, h: 0.003, cap: C.pool });
    b.cylinder({ ...pond, y: 0.091, r: 0.111, top: 0.036, h: 0.207 });
    b.cylinder({ ...pond, y: 0.298, r: 0.079, top: 0.177, h: 0.086, cap: C.pool });
    b.cylinder({ ...pond, y: 0.384, r: 0.028, top: 0.011, h: 0.195, wall: plain(0xc3ebee) });
    b.patch(0.75, -0.096, 0.149, 0.736, 0.034, C.plaza);
    b.cylinder({ x: 0.75, y: 0.03, z: -0.55, r: 0.26, h: 0.06, sides: 8, wall: plain(C.white), cap: C.white });
    for (let i = 0; i < 6; i++)
      b.box({
        x: 0.75 + Math.cos(i * 1.047) * 0.22,
        y: 0.09,
        z: -0.55 + Math.sin(i * 1.047) * 0.22,
        w: 0.025,
        d: 0.025,
        h: 0.24,
        wall: plain(C.white),
      });
    b.cylinder({
      x: 0.75,
      y: 0.33,
      z: -0.55,
      r: 0.32,
      top: 0,
      h: 0.18,
      sides: 8,
      wall: plain(v % 2 ? C.roofRed : C.roofGreen),
    });
    const spots = [
      [-1.2, -1.2, 0.5],
      [-0.3, -1.25, 0.42],
      [0.35, -1.2, 0.5],
      [1.25, -1.2, 0.46],
      [1.28, -0.1, 0.42],
      [-1.25, 0.1, 0.4],
      [-1.2, 0.8, 0.5],
      [-0.65, 1.15, 0.5],
      [0.4, 0.8, 0.44],
      [0.85, 1.2, 0.5],
      [1.25, 0.75, 0.42],
    ] as const;
    for (const [x, z, s] of spots) b.tree(x, z, s * 1.25, 0.03, Math.abs(x + z) % 0.3 > 0.1 ? "round" : "pine");
    b.props(() => {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const dx = Math.cos(a),
          dz = Math.sin(a);
        rod(
          b,
          [-0.72 + dx * 0.165, 0.379, -0.6 + dz * 0.165],
          [-0.72 + dx * 0.222, 0.095, -0.6 + dz * 0.222],
          0.014,
          0.022,
          0xa9dfe9,
          4,
        );
      }
      for (const x of [-0.862, -0.454, 0.35, 1.127]) bench(b, x, 0.156);
      for (const x of [-0.36, 0.242]) {
        b.slab(x, 0.966, 0.122, 0.774, 0.03, 0.084, C.leaf);
        for (let i = 0; i < 7; i++) b.slab(x, 0.63 + 0.105 * i, 0.065, 0.06, 0.11, 0.042, i % 2 ? C.yellow : C.red);
      }
    });
    return b;
  },
  zoo: () => {
    const b = start(4, C.lawn);
    b.patch(0, 0.2, 0.3, 3.3, 0.031, C.plaza);
    b.patch(0, 0.2, 3.3, 0.3, 0.032, C.plaza);
    const pens = [
      [-0.95, -0.85, C.sand],
      [0.95, -0.85, C.pool],
      [-0.95, 1.1, C.soil],
      [0.95, 1.1, C.lawnDark],
    ] as const;
    for (const [x, z, color] of pens) {
      b.slab(x, z, 1.35, 1.15, 0.025, 0.06, C.timber);
      b.patch(x, z, 1.25, 1.05, 0.088, color);
    }
    b.box({ x: 0, y: 0.025, z: 1.75, w: 0.9, d: 0.12, h: 0.5, wall: plain(C.orange), roof: C.roofRed });
    b.cylinder({ x: 0, y: 0.025, z: 0.2, r: 0.3, h: 0.24, sides: 10, wall: windows(C.white, Facade.shop), cap: null });
    b.cylinder({ x: 0, y: 0.265, z: 0.2, r: 0.36, top: 0, h: 0.26, sides: 10, wall: plain(C.red) });
    // Residents: elephants, penguins, giraffes.
    for (const [x, z] of [
      [-1.2, -0.7],
      [-0.7, -1],
    ] as const) {
      b.box({ x, y: 0.12, z, w: 0.2, d: 0.12, h: 0.13, wall: plain(C.steel) });
      b.box({ x: x + 0.13, y: 0.1, z, w: 0.08, d: 0.08, h: 0.12, wall: plain(C.steel) });
    }
    for (const [x, z] of [
      [0.6, -0.7],
      [0.75, -0.95],
      [1.2, -0.6],
      [1.3, -0.9],
    ] as const)
      b.box({ x, y: 0.088, z, w: 0.05, d: 0.05, h: 0.1, wall: plain(C.dark), roof: C.orange });
    for (const [x, z] of [
      [-1.15, 1.05],
      [-0.75, 1.25],
    ] as const) {
      b.box({ x, y: 0.2, z, w: 0.15, d: 0.07, h: 0.09, wall: plain(C.yellow) });
      b.box({ x: x + 0.07, y: 0.26, z, w: 0.035, d: 0.035, h: 0.26, wall: plain(C.yellow) });
    }
    for (const [x, z] of [
      [-1.7, -1.6],
      [0, -1.6],
      [1.7, -1.6],
      [1.2, 1.2],
      [0.7, 0.9],
      [1.7, 0.15],
      [-1.7, 0.2],
    ] as const)
      b.tree(x, z, 0.46);
    return b;
  },
  stadium: () => {
    const b = start(4, C.asphalt);
    // Stands as stepped rings around the pitch.
    const sides = 20;
    const ring = (r: number, i: number, y: number): [number, number, number] => {
      const a = (-(i % sides) / sides) * Math.PI * 2;
      return [Math.cos(a) * r * 1.12, y, Math.sin(a) * r * 0.92];
    };
    for (let i = 0; i < sides; i++) {
      const seat = i % 4 === 0 ? C.white : i % 2 ? C.red : 0xb93f33;
      b.quad(
        ring(1.62, i, 0.025),
        ring(1.62, i + 1, 0.025),
        ring(1.7, i + 1, 0.8),
        ring(1.7, i, 0.8),
        { color: C.concrete, facade: Facade.industrial },
        4,
        4,
        0.7,
        1,
      );
      b.quad(ring(1.7, i, 0.8), ring(1.7, i + 1, 0.8), ring(1.55, i + 1, 0.84), ring(1.55, i, 0.84), plain(C.white));
      b.quad(
        ring(1.55, i, 0.84),
        ring(1.55, i + 1, 0.84),
        ring(0.95, i + 1, 0.12),
        ring(0.95, i, 0.12),
        plain(seat),
        0,
        0,
        1,
        0.8,
      );
    }
    b.patch(0, 0, 2, 1.6, 0.05, C.lawnDark);
    b.patch(0, 0, 1.5, 0.95, 0.06, C.lawn);
    b.patch(0, 0, 0.02, 0.95, 0.065, C.white);
    for (const [x, z] of [
      [-1.72, -1.72],
      [1.72, -1.72],
      [1.72, 1.72],
      [-1.72, 1.72],
    ] as const) {
      b.box({ x, y: 0.025, z, w: 0.07, d: 0.07, h: 1.5, wall: plain(C.steel) });
      b.box({ x, y: 1.5, z, w: 0.34, d: 0.34, h: 0.16, wall: plain(C.yellow), roof: C.white });
    }
    return b;
  },
  marina: (v) => {
    const b = new ModelBuilder();
    // Land side is south before turning; piers reach out to the north.
    b.slab(0, 1.15, 2.9, 0.65, -0.35, 0.4, C.concrete);
    for (const x of [-1, 0, 1]) {
      b.slab(x, -0.1, 0.16, 2, -0.12, 0.1, C.timber);
      // In the city the boats move, so there the pier is empty. See Fleet.
      if (v > 1) continue;
      for (const [z, c] of [
        [-0.8, C.white],
        [-0.3, C.blue],
        [0.25, C.white],
      ] as const) {
        for (const s of [-1, 1]) {
          b.box({ x: x + s * 0.24, y: -0.14, z, w: 0.26, d: 0.13, h: 0.13, wall: plain(c), roof: C.timber });
          b.box({ x: x + s * 0.24, y: -0.01, z, w: 0.016, d: 0.016, h: 0.45, wall: plain(C.timber) });
          b.tri(
            [x + s * 0.24 + 0.012, 0.02, z],
            [x + s * 0.24 + 0.17, 0.02, z],
            [x + s * 0.24 + 0.012, 0.42, z],
            plain(C.white),
          );
        }
      }
    }
    b.box({ x: -0.6, y: 0.05, z: 1.15, w: 1, d: 0.4, h: 0.3, wall: windows(C.white, Facade.shop), roof: C.teal });
    b.hip({ x: -0.6, y: 0.35, z: 1.15, w: 1, d: 0.4, h: 0.16, roof: C.teal, ridge: 0.6 });
    b.tree(0.6, 1.2, 0.4);
    b.tree(1.1, 1.15, 0.44);
    return b;
  },
  seaport: (v) => {
    const b = new ModelBuilder();
    b.slab(0, 0.95, 3.9, 2.05, -0.5, 0.54, C.concrete);
    b.slab(0, -0.45, 3.9, 0.8, -0.5, 0.54, C.concreteDark);
    // Cranes along the quay.
    for (const x of [-1.2, 0.6]) {
      for (const dx of [-0.2, 0.2])
        for (const z of [-0.65, -0.2]) b.box({ x: x + dx, y: 0.04, z, w: 0.05, d: 0.05, h: 1.05, wall: plain(C.red) });
      b.box({ x, y: 1.05, z: -0.75, w: 0.12, d: 1.9, h: 0.1, wall: plain(C.red) });
      b.box({ x, y: 1.05, z: -0.4, w: 0.5, d: 0.5, h: 0.12, wall: plain(C.red) });
      b.box({ x, y: 1.17, z: -0.4, w: 0.22, d: 0.2, h: 0.16, wall: windows(C.white, Facade.shop) });
    }
    const paint = [C.rust, C.blue, C.teal, C.orange, C.red, C.white];
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < 7; i++) {
        const h = 1 + ((i * 7 + r * 5) % 3);
        for (let k = 0; k < h; k++)
          b.box({
            x: -1.65 + i * 0.36,
            y: 0.04 + k * 0.1,
            z: 0.3 + r * 0.28,
            w: 0.32,
            d: 0.13,
            h: 0.095,
            wall: plain(paint[(i + r * 2 + k) % 6]),
          });
      }
    b.box({
      x: 1.35,
      y: 0.04,
      z: 1.1,
      w: 0.9,
      d: 1.4,
      h: 0.5,
      wall: windows(C.steel, Facade.industrial),
      roof: C.roofTar,
    });
    b.gable({
      x: 1.35,
      y: 0.54,
      z: 1.1,
      w: 0.9,
      d: 1.4,
      h: 0.16,
      roof: C.roofSlate,
      wall: plain(C.steel),
      alongZ: true,
    });
    b.box({ x: -1.2, y: 0.04, z: 1.5, w: 1.1, d: 0.45, h: 0.42, wall: windows(C.cream), roof: C.roofRed });
    if (v > 1) return b;
    // A freighter at the quay. In the city it is one that sails.
    b.box({ x: -0.3, y: -0.3, z: -1.35, w: 2.5, d: 0.5, h: 0.42, wall: plain(0x2f4f78), roof: C.brickDark });
    b.box({
      x: -1.2,
      y: 0.12,
      z: -1.35,
      w: 0.42,
      d: 0.42,
      h: 0.4,
      wall: windows(C.white, Facade.ribbon),
      roof: C.white,
    });
    b.cylinder({ x: -1.3, y: 0.52, z: -1.35, r: 0.08, h: 0.18, sides: 8, wall: plain(C.red), cap: C.dark });
    for (let i = 0; i < 5; i++)
      b.box({ x: -0.65 + i * 0.33, y: 0.12, z: -1.35, w: 0.3, d: 0.4, h: 0.12 + (i % 2) * 0.1, wall: plain(paint[i]) });
    return b;
  },
  airport: () => {
    const b = start(6, C.lawnDark, 0.04);
    b.patch(0, -1.9, 5.8, 0.95, 0.032, C.asphalt);
    for (let i = 0; i < 10; i++) b.patch(-2.4 + i * 0.53, -1.9, 0.26, 0.05, 0.035, C.white);
    for (const x of [-2.75, 2.75]) for (let i = 0; i < 5; i++) b.patch(x, -2.2 + i * 0.15, 0.2, 0.06, 0.035, C.white);
    b.patch(0, 0.2, 5.4, 1.9, 0.031, 0x8d8f92);
    b.patch(-2.3, -0.9, 0.4, 1.2, 0.0315, 0x8d8f92);
    b.patch(2.3, -0.9, 0.4, 1.2, 0.0315, 0x8d8f92);
    b.box({
      x: -0.3,
      y: 0.025,
      z: 1.65,
      w: 3.4,
      d: 0.7,
      h: 0.45,
      wall: windows(C.white, Facade.glass),
      roof: C.steel,
      parapet: 0.04,
    });
    b.box({
      x: -0.3,
      y: 0.47,
      z: 1.65,
      w: 1.4,
      d: 0.8,
      h: 0.22,
      wall: windows(C.white, Facade.glass),
      roof: C.roofSlate,
    });
    b.cylinder({ x: 2, y: 0.025, z: 1.6, r: 0.14, h: 1.3, sides: 10, wall: plain(C.concrete), cap: null });
    b.cylinder({
      x: 2,
      y: 1.325,
      z: 1.6,
      r: 0.2,
      top: 0.3,
      h: 0.24,
      sides: 10,
      wall: { color: 0x7fb1c4 },
      cap: C.white,
    });
    b.cylinder({ x: 2, y: 1.565, z: 1.6, r: 0.3, top: 0.05, h: 0.1, sides: 10, wall: plain(C.white) });
    for (const x of [-2.35, 2.55]) {
      b.box({ x, y: 0.025, z: 0.9, w: 0.7, d: 0.8, h: 0.4, wall: plain(C.steel), roof: C.roofSlate });
      b.gable({ x, y: 0.425, z: 0.9, w: 0.7, d: 0.8, h: 0.2, roof: C.roofSlate, wall: plain(C.steel), alongZ: true });
    }
    for (const [x, tail] of [
      [-1.5, C.red],
      [-0.4, C.blue],
      [0.7, C.teal],
    ] as const)
      airliner(b, x, 0.14, 0.62, tail);
    b.props(() => parkingRow(b, -1.9, 2.45, 22));
    return b;
  },
  mansion: () => {
    const b = start(2, C.lawn);
    b.box({ x: 0, y: 0.025, z: -0.25, w: 1.1, d: 0.6, h: FLOOR * 2.6, wall: windows(C.white), roof: C.roofSlate });
    b.hip({ x: 0, y: 0.025 + FLOOR * 2.6, z: -0.25, w: 1.1, d: 0.6, h: 0.26, roof: C.roofSlate, ridge: 0.6 });
    for (const x of [-0.24, -0.08, 0.08, 0.24])
      b.cylinder({ x, y: 0.025, z: 0.12, r: 0.026, h: FLOOR * 2.3, sides: 6, wall: plain(C.white) });
    b.gable({
      x: 0,
      y: 0.025 + FLOOR * 2.3,
      z: 0.04,
      w: 0.62,
      d: 0.26,
      h: 0.14,
      roof: C.roofSlate,
      wall: plain(C.white),
      alongZ: true,
      eaves: 0.015,
    });
    b.patch(0, 0.6, 0.14, 0.7, 0.032, C.plaza);
    b.cylinder({ x: 0, y: 0.03, z: 0.55, r: 0.16, h: 0.05, sides: 12, wall: plain(C.concrete), cap: C.pool });
    for (const [x, z] of [
      [-0.75, -0.7],
      [0.75, -0.7],
      [-0.75, 0.7],
      [0.75, 0.7],
    ] as const)
      b.tree(x, z, 0.44);
    b.props(() => {
      for (const x of [-0.5, 0.5]) b.slab(x, 0.45, 0.5, 0.06, 0.03, 0.06, C.leaf);
      flag(b, 0.35, 0.03, 0.4, C.blue);
    });
    return b;
  },
  cityhall: () => {
    const b = start(3, C.plaza);
    b.slab(0, -0.3, 2.4, 1.5, 0.025, 0.1, C.concrete);
    b.box({ x: 0, y: 0.125, z: -0.35, w: 2.1, d: 1, h: FLOOR * 4, wall: windows(C.sandstone), roof: C.roofGreen });
    b.hip({ x: 0, y: 0.125 + FLOOR * 4, z: -0.35, w: 2.1, d: 1, h: 0.3, roof: C.roofGreen, ridge: 1.1 });
    b.box({ x: 0, y: 0.125, z: -0.2, w: 0.55, d: 0.8, h: 1.55, wall: windows(C.sandstone), roof: C.roofGreen });
    b.slab(0, -0.2, 0.61, 0.86, 1.205, 0.063, C.cream);
    b.slab(0, -0.2, 0.61, 0.86, 1.626, 0.053, C.cream);
    clockFace(b, 1.45, 0.199, 0.185);
    for (let i = 0; i < 3; i++) b.slab(0, 0.475 + i * 0.068, 1.04, 0.08, 0.025, 0.095 - i * 0.031, C.concrete);
    b.hip({ x: 0, y: 1.675, z: -0.2, w: 0.55, d: 0.8, h: 0.5, roof: C.roofGreen });
    for (const x of [-0.42, -0.14, 0.14, 0.42])
      b.cylinder({ x, y: 0.125, z: 0.32, r: 0.04, h: 0.5, sides: 7, wall: plain(C.white) });
    b.box({ x: 0, y: 0.625, z: 0.28, w: 1.05, d: 0.2, h: 0.07, wall: plain(C.white) });
    for (const [x, z] of [
      [-1.2, 0.8],
      [-0.7, 1.15],
      [0.7, 1.15],
      [1.2, 0.8],
    ] as const)
      b.tree(x, z, 0.42);
    b.props(() => {
      flag(b, -0.9, 0.03, 0.75, C.red, 0.7);
      flag(b, 0.9, 0.03, 0.75, C.yellow, 0.7);
    });
    return b;
  },
  statue: () => {
    const b = start(1, C.plaza);
    b.box({ y: 0.025, w: 0.46, d: 0.46, h: 0.1, wall: plain(C.concrete) });
    b.box({ y: 0.125, w: 0.26, d: 0.26, h: 0.34, wall: plain(C.concreteDark) });
    const bronze = plain(0x6f9a86);
    b.box({ y: 0.465, w: 0.12, d: 0.09, h: 0.2, wall: bronze });
    b.box({ y: 0.665, w: 0.17, d: 0.1, h: 0.18, wall: bronze });
    b.box({ y: 0.845, w: 0.08, d: 0.08, h: 0.1, wall: bronze });
    b.box({ x: 0.11, y: 0.78, w: 0.04, d: 0.05, h: 0.28, wall: bronze });
    b.props(() => {
      for (const [x, z] of [
        [-0.34, -0.34],
        [0.34, -0.34],
        [0.34, 0.34],
        [-0.34, 0.34],
      ] as const)
        b.crown(x, 0, z, 0.22, C.leafLight);
    });
    return b;
  },
  observatory: () => {
    const b = start(3, C.lawnDark, 0.05);
    b.cylinder({ y: 0.025, z: -0.2, r: 0.85, h: 0.4, sides: 16, wall: windows(C.white), cap: C.roofGravel });
    b.cylinder({ y: 0.425, z: -0.2, r: 0.62, h: 0.3, sides: 16, wall: plain(C.white), cap: null });
    b.cylinder({ y: 0.725, z: -0.2, r: 0.64, top: 0.48, h: 0.32, sides: 16, wall: plain(C.steel), cap: null });
    b.cylinder({ y: 1.045, z: -0.2, r: 0.48, top: 0, h: 0.2, sides: 16, wall: plain(C.steel) });
    b.box({ y: 0.8, z: 0.28, w: 0.16, d: 0.36, h: 0.42, wall: plain(C.dark) });
    b.box({ x: 0.9, y: 0.025, z: 0.75, w: 0.7, d: 0.4, h: 0.3, wall: windows(C.white), roof: C.roofGreen });
    for (const [x, z] of [
      [-1.2, -1.1],
      [-1.2, 1],
      [1.25, -1],
      [-0.6, 1.2],
    ] as const)
      b.tree(x, z, 0.46, 0.03, "pine");
    return b;
  },
  terrace: () => {
    const b = start(4, C.lawn);
    const w = windows(C.white, Facade.ribbon);
    for (let i = 0; i < 6; i++) {
      const s = 3.3 - i * 0.48;
      const y = 0.025 + i * 0.6;
      b.box({ y, w: s, d: s, h: 0.6, wall: w, roof: C.lawnDark, parapet: 0.05 });
      const r = s / 2 - 0.13;
      if (i < 5)
        for (const [x, z] of [
          [-r, r],
          [r, r],
          [r, -r],
          [-r, -r],
          [0, r],
          [r, 0],
        ] as const)
          b.tree(x, z, 0.26, y + 0.62);
    }
    b.cylinder({
      y: 3.62,
      r: 0.36,
      top: 0.2,
      h: 0.5,
      sides: 12,
      wall: { color: 0x9fd6d2, facade: Facade.glass },
      cap: C.white,
    });
    b.cylinder({ y: 4.1, r: 0.03, top: 0.005, h: 0.7, sides: 5, wall: plain(C.white) });
    return b;
  },
  spire: () => {
    const b = start(4, C.plaza);
    const glass = { color: 0xcfe7ea, facade: Facade.glass };
    b.cylinder({ y: 0.025, r: 1.75, h: 0.4, sides: 24, wall: windows(C.white, Facade.shop), cap: C.lawnDark });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const [x, z] = [Math.cos(a) * 0.72, Math.sin(a) * 0.72];
      const h = 4.4 - i * 0.8;
      b.box({ x, y: 0.42, z, w: 0.95, d: 0.75, h, wall: glass, roof: C.steelDark, parapet: 0.06, turn: a });
      b.box({ x, y: 0.42 + h, z, w: 0.5, d: 0.4, h: 0.22, wall: plain(C.white), roof: C.roofGreen, turn: a });
    }
    b.box({ y: 0.42, w: 0.62, d: 0.62, h: 5.6, wall: windows(C.white, Facade.ribbon), roof: C.steelDark, turn: 0.4 });
    b.cylinder({ y: 6, r: 0.4, top: 0.1, h: 0.5, sides: 12, wall: plain(C.teal), cap: C.white });
    b.cylinder({ y: 6.5, r: 0.03, top: 0.006, h: 0.9, sides: 5, wall: plain(C.white) });
    for (const y of [1.7, 3]) b.cylinder({ y, r: 1.15, h: 0.12, sides: 20, wall: plain(C.white), cap: C.lawn });
    for (const [x, z] of [
      [-1.7, 1.7],
      [1.7, 1.7],
      [1.7, -1.7],
      [-1.7, -1.7],
    ] as const)
      b.tree(x, z, 0.44);
    return b;
  },
};

/** Small airliner; also used for the plane that circles the city. */
export function airliner(b: ModelBuilder, x: number, y: number, z: number, tail: number, size = 1): void {
  const s = size;
  b.box({ x, y, z, w: 0.12 * s, d: 0.86 * s, h: 0.12 * s, wall: { color: C.white } });
  b.box({ x, y: y + 0.02 * s, z: z - 0.47 * s, w: 0.08 * s, d: 0.1 * s, h: 0.08 * s, wall: { color: C.dark } });
  b.quad(
    [x - 0.5 * s, y + 0.04 * s, z + 0.2 * s],
    [x, y + 0.04 * s, z + 0.12 * s],
    [x, y + 0.04 * s, z - 0.14 * s],
    [x - 0.5 * s, y + 0.04 * s, z + 0.1 * s],
    { color: C.steel },
  );
  b.quad(
    [x, y + 0.04 * s, z + 0.12 * s],
    [x + 0.5 * s, y + 0.04 * s, z + 0.2 * s],
    [x + 0.5 * s, y + 0.04 * s, z + 0.1 * s],
    [x, y + 0.04 * s, z - 0.14 * s],
    { color: C.steel },
  );
  b.box({ x, y: y + 0.1 * s, z: z + 0.37 * s, w: 0.02 * s, d: 0.13 * s, h: 0.2 * s, wall: { color: tail } });
  b.box({ x, y: y + 0.08 * s, z: z + 0.38 * s, w: 0.34 * s, d: 0.08 * s, h: 0.015 * s, wall: { color: tail } });
}
