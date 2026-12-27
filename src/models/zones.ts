import { Facade, type FacadeStyle, FLOOR, ModelBuilder, rod } from "./kit.ts";
import { C } from "./palette.ts";

/** Models for zoned buildings. `v` selects the variant; every variant changes the silhouette. */

const tinted = (facade: FacadeStyle) => ({ color: C.tintable, tint: true, facade });

export function lightResidential(v: number): ModelBuilder {
  const b = new ModelBuilder();
  b.lot(1, 1, C.lawn, 0.05);
  const roofs = [
    C.roofRed,
    C.roofBrown,
    C.roofSlate,
    0xc36644,
    C.roofGreen,
    C.roofBrown,
    C.roofSlate,
    0x966350,
    0x627889,
    0xa54233,
    0x687950,
    C.roofRed,
  ];
  const roof = roofs[v % roofs.length];
  const wall = tinted(Facade.punched);
  if (v % 3 === 0) {
    // Gabled house with a lower wing.
    b.box({ x: -0.08, y: 0.025, z: -0.08, w: 0.44, d: 0.36, h: FLOOR * 2, wall });
    b.gable({ x: -0.08, y: 0.025 + FLOOR * 2, z: -0.08, w: 0.44, d: 0.36, h: 0.17, roof, wall });
    b.box({ x: 0.22, y: 0.025, z: 0, w: 0.2, d: 0.28, h: FLOOR, wall });
    b.gable({ x: 0.22, y: 0.025 + FLOOR, z: 0, w: 0.2, d: 0.28, h: 0.11, roof, wall, alongZ: true });
    b.box({ x: -0.2, y: 0.33, z: -0.14, w: 0.06, d: 0.06, h: 0.19, wall: { color: C.brickDark } });
    b.patch(0.02, 0.29, 0.08, 0.32, 0.031, C.plaza);
    if (v % 2 === 0) {
      b.box({
        x: -0.1,
        z: 0.007,
        y: 0.34,
        w: 0.123,
        d: 0.125,
        h: 0.091,
        wall: { color: C.cream, facade: Facade.punched },
      });
      b.gable({
        x: -0.1,
        z: 0.007,
        y: 0.431,
        w: 0.123,
        d: 0.125,
        h: 0.056,
        alongZ: true,
        roof,
        wall: { color: C.cream },
        eaves: 0.014,
      });
    }
  } else if (v % 3 === 1) {
    // Low bungalow with a garage and a pool.
    b.box({ x: 0.02, y: 0.025, z: -0.14, w: 0.62, d: 0.3, h: FLOOR, wall });
    b.hip({ x: 0.02, y: 0.025 + FLOOR, z: -0.14, w: 0.62, d: 0.3, h: 0.13, roof, ridge: 0.34 });
    b.box({
      x: 0.24,
      y: 0.025,
      z: 0.11,
      w: 0.2,
      d: 0.24,
      h: FLOOR * 0.85,
      wall: { color: C.tintable, tint: true },
      roof: C.roofGravel,
    });
    b.patch(0.24, 0.33, 0.16, 0.2, 0.031, C.asphalt);
    b.patch(-0.18, 0.2, 0.26, 0.16, 0.031, C.plaza);
    b.patch(-0.18, 0.2, 0.2, 0.1, 0.033, C.pool);
    b.slab(0.24, 0.231, 0.159, 0.014, 0.031, 0.092, C.steelDark);
    if (v % 2 === 1) {
      b.slab(-0.18, -0.23, 0.074, 0.076, 0.151, 0.19, C.brick);
      b.slab(-0.18, -0.23, 0.094, 0.096, 0.34, 0.023, C.cream);
    }
  } else {
    // Tall narrow town house with a bay.
    b.box({ x: 0.06, y: 0.025, z: -0.08, w: 0.36, d: 0.42, h: FLOOR * 2.4, wall });
    b.gable({ x: 0.06, y: 0.025 + FLOOR * 2.4, z: -0.08, w: 0.36, d: 0.42, h: 0.2, roof, wall, alongZ: true });
    b.box({ x: 0.06, y: 0.025, z: 0.17, w: 0.18, d: 0.1, h: FLOOR * 1.5, wall, roof });
    b.box({ x: 0.17, y: 0.42, z: -0.16, w: 0.06, d: 0.06, h: 0.16, wall: { color: C.brick } });
    b.patch(0.06, 0.34, 0.08, 0.2, 0.031, C.plaza);
    b.hip({ x: 0.06, y: 0.235, z: 0.17, w: 0.18, d: 0.1, h: 0.06, roof, eaves: 0.013 });
    if (v % 2) {
      b.box({ x: -0.19, y: 0.025, z: -0.13, w: 0.17, d: 0.25, h: 0.176, wall });
      b.hip({ x: -0.19, y: 0.201, z: -0.13, w: 0.17, d: 0.25, h: 0.105, roof, eaves: 0.018 });
    }
  }
  const [door, front] = [
    [0.02, 0.1],
    [-0.012, 0.01],
    [0.06, 0.22],
  ][v % 3];
  const trim = [C.roofGreen, C.roofSlate, C.brickDark, C.timber][v % 4];
  b.slab(door, front, 0.071, 0.02, 0.031, 0.103, trim);
  b.slab(door, front + 0.034, 0.151, 0.103, 0.14, 0.021, v % 2 ? roof : C.cream);
  if (v % 2 === 0) b.tree(-0.32, 0.27, 0.3);
  else b.tree(-0.34, 0.33, 0.34, 0.03, "pine");
  b.props(() => {
    b.slab(door, front + 0.046, 0.136, 0.088, 0.031, 0.015, C.concrete);
    for (const s of [-1, 1]) b.slab(door + s * 0.058, front + 0.072, 0.013, 0.013, 0.042, 0.1, C.white);
    for (const [x, z, w, d] of [
      [0, -0.42, 0.84, 0.03],
      [-0.42, 0, 0.03, 0.84],
    ] as const)
      b.slab(x, z, w, d, 0.025, 0.05, C.leaf);
    if (v % 3 === 1) b.car(0.24, 0.33, true, [C.red, C.blue, C.white, C.dark][v % 4]);
    else b.tree(0.33, -0.33, 0.2);
  });
  return b;
}

/** Recessed balcony runs separated by pale projecting floor slabs. */
function balconies(b: ModelBuilder, x: number, z: number, base: number, h: number): void {
  const width = 0.25;
  for (let y = base + FLOOR; y < base + h - 0.05; y += 2 * FLOOR) {
    b.slab(x, z + 0.048, width, 0.103, y, 0.022, C.white);
    b.quad(
      [x - width / 2, y + 0.02, z + 0.1],
      [x + width / 2, y + 0.02, z + 0.1],
      [x + width / 2, y + 0.078, z + 0.1],
      [x - width / 2, y + 0.078, z + 0.1],
      { color: 0x527a86 },
      0,
      0,
      0.68,
      1.34,
    );
  }
}

export function denseResidential(size: number, v: number): ModelBuilder {
  const b = new ModelBuilder();
  const wall = tinted(Facade.punched);
  b.lot(size, size, size === 1 ? C.plaza : C.lawn, 0.07);
  if (size === 1) {
    const floors = 4 + (v % 3);
    const h = floors * FLOOR;
    b.box({ x: 0, y: 0.025, z: -0.06, w: 0.76, d: 0.6, h, wall, roof: C.roofGravel, parapet: 0.04 });
    b.box({ x: v % 2 ? 0.2 : -0.2, y: 0.025, z: 0.27, w: 0.26, d: 0.1, h: h * 0.8, wall, roof: C.roofTar });
    b.box({ x: 0.15, y: 0.025 + h, z: -0.12, w: 0.2, d: 0.18, h: 0.13, wall: { color: C.concrete }, roof: C.roofTar });
    balconies(b, v % 2 ? -0.19 : 0.19, 0.24, 0.025, h);
    b.slab(0, -0.06, 0.8, 0.64, h + 0.015, 0.031, C.cream);
    b.props(() => {
      b.cylinder({
        x: -0.18,
        y: h + 0.025,
        z: -0.14,
        r: 0.07,
        h: 0.12,
        sides: 7,
        wall: { color: C.timber },
        cap: C.roofBrown,
      });
      b.tree(-0.36, 0.36, 0.2);
      b.tree(0.36, 0.36, 0.2);
      b.box({ x: v % 2 ? -0.12 : 0.12, y: 0.025, z: 0.29, w: 0.16, d: 0.07, h: 0.1, wall: { color: C.red } });
    });
    return b;
  }
  if (size === 2) {
    const h = (8 + (v % 3) * 2) * FLOOR;
    if (v % 2 === 0) {
      // Slab and tower around a garden court.
      b.box({ x: -0.42, y: 0.025, z: -0.1, w: 0.68, d: 1.4, h: h * 0.55, wall, roof: C.roofGravel, parapet: 0.05 });
      b.box({ x: 0.28, y: 0.025, z: -0.46, w: 0.86, d: 0.68, h, wall, roof: C.roofTar, parapet: 0.05 });
      b.box({
        x: 0.3,
        y: 0.025 + h,
        z: -0.46,
        w: 0.4,
        d: 0.34,
        h: 0.2,
        wall: { color: C.concrete },
        roof: C.roofGravel,
      });
      b.patch(0.42, 0.42, 0.6, 0.6, 0.031, C.plaza);
      b.patch(0.42, 0.42, 0.36, 0.2, 0.034, C.pool);
      balconies(b, 0.46, -0.12, 0.025, h);
      b.vent(-0.49, 0.025 + h * 0.55, 0.34);
      b.vent(-0.49, 0.025 + h * 0.55, 0.1);
    } else {
      // Two staggered towers on a podium.
      b.box({
        x: 0,
        y: 0.025,
        z: -0.12,
        w: 1.6,
        d: 1.24,
        h: FLOOR * 1.6,
        wall: tinted(Facade.shop),
        roof: C.roofGravel,
        parapet: 0.04,
      });
      b.box({ x: -0.36, y: FLOOR * 1.6, z: -0.32, w: 0.62, d: 0.62, h, wall, roof: C.roofTar, parapet: 0.05 });
      b.box({ x: 0.38, y: FLOOR * 1.6, z: 0.08, w: 0.62, d: 0.62, h: h * 0.72, wall, roof: C.roofTar, parapet: 0.05 });
      b.box({
        x: -0.36,
        y: FLOOR * 1.6 + h,
        z: -0.32,
        w: 0.28,
        d: 0.28,
        h: 0.17,
        wall: { color: C.concrete },
        roof: C.roofGravel,
      });
      balconies(b, 0.46, 0.39, FLOOR * 1.6, h * 0.72);
      balconies(b, -0.46, -0.01, FLOOR * 1.6, h);
      b.vent(0.38, FLOOR * 1.6 + h * 0.72, 0.01);
    }
    for (const [x, z] of [
      [-0.75, 0.76],
      [0.1, 0.78],
      [0.78, 0.74],
    ] as const)
      b.tree(x, z, 0.32);
    b.props(() => {
      b.car(-0.4, 0.76, false, C.blue);
      for (let i = 0; i < 4; i++) b.slab(0.62 - i * 0.11, 0.18, 0.06, 0.03, 0.03, 0.03, C.timber);
    });
    return b;
  }
  // Size 3: stepped tower with setbacks, or three point blocks in a park.
  const h = (15 + (v % 4) * 3) * FLOOR;
  if (v % 2 === 0) {
    b.box({
      x: 0,
      y: 0.025,
      z: -0.1,
      w: 2.4,
      d: 1.9,
      h: FLOOR * 2,
      wall: tinted(Facade.shop),
      roof: C.lawnDark,
      parapet: 0.05,
    });
    b.box({ x: 0, y: FLOOR * 2, z: -0.18, w: 1.5, d: 1.2, h: h * 0.62, wall, roof: C.roofGravel, parapet: 0.05 });
    b.box({
      x: 0,
      y: FLOOR * 2 + h * 0.62,
      z: -0.18,
      w: 1.1,
      d: 0.86,
      h: h * 0.3,
      wall,
      roof: C.roofGravel,
      parapet: 0.05,
    });
    b.box({
      x: 0,
      y: FLOOR * 2 + h * 0.92,
      z: -0.18,
      w: 0.66,
      d: 0.5,
      h: h * 0.12,
      wall: { color: C.concrete },
      roof: C.roofGreen,
    });
    for (const x of [-1, 1]) b.tree(x * 0.95, 0.35, 0.3, FLOOR * 2 + 0.03);
    for (const side of [-1, 1]) {
      balconies(b, side * 0.51, 0.42, FLOOR * 2, h * 0.62);
      b.vent(side * 0.48, FLOOR * 2 + h * 0.62, -0.67);
    }
  } else {
    const spots = [
      [-0.72, -0.62, 1],
      [0.7, -0.5, 0.78],
      [-0.1, 0.62, 0.6],
    ] as const;
    for (const [x, z, f] of spots) {
      b.box({ x, y: 0.025, z, w: 0.78, d: 0.7, h: h * f, wall, roof: C.roofGravel, parapet: 0.05 });
      b.box({
        x: x + 0.1,
        y: 0.025 + h * f,
        z,
        w: 0.34,
        d: 0.3,
        h: 0.18,
        wall: { color: C.concrete },
        roof: C.roofTar,
      });
      b.slab(x, z, 0.82, 0.74, 0.015 + h * f, 0.041, C.cream);
      b.slab(x - 0.2, z + 0.345, 0.23, 0.022, 0.025, h * f, 0x557886);
      b.props(() => {
        balconies(b, x - 0.2, z + 0.36, 0.025, h * f);
        b.vent(x - 0.205, 0.025 + h * f, z - 0.1);
        b.vent(x - 0.205, 0.025 + h * f, z + 0.1);
      });
    }
    b.patch(0.8, 0.75, 0.7, 0.7, 0.032, C.plaza);
    b.cylinder({ x: 0.8, y: 0.03, z: 0.75, r: 0.2, h: 0.03, sides: 10, wall: { color: C.concrete }, cap: C.pool });
  }
  for (const [x, z] of [
    [-1.25, 1.22],
    [-0.55, 1.26],
    [0.4, 1.26],
    [1.25, 1.22],
    [1.28, 0.2],
  ] as const)
    b.tree(x, z, 0.38);
  b.props(() => {
    b.car(-0.1, 1.27, false, C.red);
    b.car(0.85, 1.27, false, C.white);
  });
  return b;
}

/** Striped shop awning, with a folded valance on its leading edge. */
function awning(b: ModelBuilder, x: number, z: number, width: number, accent: number): void {
  for (let i = 0; i < 9; i++) {
    const a = x - width / 2 + (i * width) / 9,
      c = a + width / 9;
    const paint = { color: i % 2 ? C.cream : accent };
    b.quad([a, 0.154, z + 0.12], [c, 0.154, z + 0.12], [c, 0.201, z], [a, 0.201, z], paint);
    b.quad([a, 0.122, z + 0.12], [c, 0.122, z + 0.12], [c, 0.154, z + 0.12], [a, 0.154, z + 0.12], paint);
  }
}

export function lightCommercial(v: number): ModelBuilder {
  const b = new ModelBuilder();
  b.lot(1, 1, C.asphalt, 0.07);
  const shop = tinted(Facade.shop);
  const accent = [C.red, C.teal, C.orange, C.blue][v % 4];
  if (v % 3 === 0) {
    // Corner shop with an awning and a flat above it.
    b.box({ x: -0.04, y: 0.025, z: -0.12, w: 0.7, d: 0.5, h: FLOOR * 1.15, wall: shop, roof: C.roofGravel });
    b.box({
      x: -0.04,
      y: 0.025 + FLOOR * 1.15,
      z: -0.14,
      w: 0.7,
      d: 0.46,
      h: FLOOR * 1.1,
      wall: tinted(Facade.punched),
      roof: C.roofTar,
      parapet: 0.04,
    });
    awning(b, -0.04, 0.13, 0.73, accent);
    b.props(() => b.vent(0.14, 0.025 + FLOOR * 2.25, -0.2));
    b.slab(-0.253, -0.29, 0.092, 0.084, 0.34, 0.128, C.brick);
  } else if (v % 3 === 1) {
    // Diner or filling station with a canopy and a pole sign.
    b.box({ x: -0.18, y: 0.025, z: -0.2, w: 0.46, d: 0.36, h: FLOOR * 1.2, wall: shop, roof: C.white, parapet: 0.03 });
    b.slab(0.12, 0.16, 0.5, 0.3, 0.2, 0.045, accent);
    b.patch(0.12, 0.16, 0.454, 0.255, 0.248, C.white);
    b.slab(0.12, 0.16, 0.317, 0.106, 0.032, 0.021, C.concrete);
    for (const x of [0.021, 0.22]) {
      b.slab(x, 0.16, 0.07, 0.061, 0.053, 0.092, accent);
      b.props(() => b.slab(x, 0.16, 0.065, 0.064, 0.095, 0.031, C.dark));
    }
    for (const x of [-0.08, 0.32]) b.box({ x, y: 0.025, z: 0.16, w: 0.03, d: 0.03, h: 0.18, wall: { color: C.white } });
    b.box({ x: 0.36, y: 0.025, z: -0.32, w: 0.03, d: 0.03, h: 0.42, wall: { color: C.steelDark } });
    b.box({ x: 0.36, y: 0.42, z: -0.32, w: 0.18, d: 0.05, h: 0.13, wall: { color: accent } });
    b.slab(0.36, -0.32, 0.13, 0.056, 0.465, 0.036, C.white);
  } else {
    // Two gabled shop fronts side by side.
    for (const [x, h, roof] of [
      [-0.21, 1.6, C.roofRed],
      [0.19, 2.1, C.roofSlate],
    ] as const) {
      b.box({ x, y: 0.025, z: -0.1, w: 0.38, d: 0.5, h: FLOOR * h, wall: h > 2 ? tinted(Facade.punched) : shop });
      b.gable({
        x,
        y: 0.025 + FLOOR * h,
        z: -0.1,
        w: 0.38,
        d: 0.5,
        h: 0.14,
        roof,
        wall: tinted(0),
        alongZ: true,
        eaves: 0.015,
      });
    }
    awning(b, -0.21, 0.15, 0.38, accent);
    b.slab(0.19, 0.212, 0.376, 0.139, 0.152, 0.036, C.cream);
    b.slab(0.19, 0.281, 0.376, 0.016, 0.142, 0.045, accent);
  }
  b.props(() => {
    b.car(-0.22, 0.35, false, C.white);
    b.car(0.08, 0.35, false, C.blue);
    for (const x of [-0.37, -0.067, 0.235]) b.patch(x, 0.36, 0.012, 0.123, 0.032, C.white);
    if (v % 3 === 1) b.vent(-0.226, 0.025 + FLOOR * 1.2, -0.19);
  });
  return b;
}

export function denseCommercial(size: number, v: number): ModelBuilder {
  const b = new ModelBuilder();
  const styles = [Facade.ribbon, Facade.glass, Facade.punched, Facade.glass] as const;
  const wall = tinted(styles[v % 4]);
  b.lot(size, size, C.plaza, 0.07);
  if (size === 1) {
    const h = (5 + (v % 3)) * FLOOR;
    b.box({ x: 0, y: 0.025, z: -0.04, w: 0.8, d: 0.72, h: FLOOR * 1.2, wall: tinted(Facade.shop), roof: C.roofGravel });
    b.box({ x: 0, y: 0.025 + FLOOR * 1.2, z: -0.06, w: 0.72, d: 0.62, h, wall, roof: C.roofGravel, parapet: 0.045 });
    b.box({ x: -0.12, y: 0.025 + FLOOR * 1.2 + h, z: -0.12, w: 0.26, d: 0.2, h: 0.1, wall: { color: C.steel } });
    b.slab(0, -0.06, 0.762, 0.662, 0.017 + FLOOR * 1.2 + h, 0.032, C.cream);
    for (const x of [-0.34, 0.34]) b.slab(x, 0.253, 0.035, 0.028, FLOOR * 1.2, h + 0.036, C.concrete);
    b.props(() => {
      b.vent(0.161, 0.049 + FLOOR * 1.2 + h, 0.013);
      b.slab(0, 0.371, 0.45, 0.131, 0.149, 0.02, C.slate);
      b.box({
        x: 0,
        y: FLOOR * 1.1,
        z: 0.33,
        w: 0.4,
        d: 0.02,
        h: 0.07,
        wall: { color: [C.red, C.teal, C.orange, C.blue][v % 4] },
      });
    });
    return b;
  }
  const s = size / 2;
  const h = (size === 2 ? 11 + (v % 3) * 3 : 24 + (v % 4) * 5) * FLOOR;
  const base = FLOOR * 2;
  b.box({
    x: 0,
    y: 0.025,
    z: 0,
    w: 1.7 * s,
    d: 1.6 * s,
    h: base,
    wall: tinted(Facade.shop),
    roof: C.roofGravel,
    parapet: 0.04,
  });
  if (v % 4 === 0) {
    // Stepped tower with a mast.
    b.box({ x: 0, y: base, z: 0, w: 1.3 * s, d: 1.2 * s, h: h * 0.5, wall, roof: C.roofGravel, parapet: 0.05 });
    b.box({
      x: 0,
      y: base + h * 0.5,
      z: 0,
      w: 1 * s,
      d: 0.92 * s,
      h: h * 0.32,
      wall,
      roof: C.roofGravel,
      parapet: 0.05,
    });
    b.box({
      x: 0,
      y: base + h * 0.82,
      z: 0,
      w: 0.66 * s,
      d: 0.6 * s,
      h: h * 0.14,
      wall,
      roof: C.roofTar,
      parapet: 0.04,
    });
    b.cylinder({
      x: 0,
      y: base + h * 0.96,
      z: 0,
      r: 0.035 * s,
      top: 0.01,
      h: h * 0.2,
      sides: 4,
      wall: { color: C.steel },
    });
    for (const side of [-1, 1]) {
      b.slab(0, side * 0.604 * s, 0.14 * s, 0.042, base, h * 0.518, C.cream);
      b.slab(side * 0.654 * s, 0, 0.041, 0.12 * s, base, h * 0.518, C.cream);
      b.slab(0, side * 0.462 * s, 0.1 * s, 0.038, base + h * 0.5, h * 0.33, C.cream);
      b.slab(side * 0.505 * s, 0, 0.03, 0.092 * s, base + h * 0.5, h * 0.33, C.cream);
    }
    b.slab(0, 0, 0.34 * s, 0.34 * s, base + h * 0.96, 0.092, C.steelDark);
    b.slab(0, 0, 0.19 * s, 0.19 * s, base + h * 0.96 + 0.092, 0.073, C.steel);
  } else if (v % 4 === 1) {
    // Glass prism with a sloped crown.
    const w = 1.1 * s;
    const d = 1 * s;
    b.box({ x: 0, y: base, z: 0, w, d, h: h * 0.88, wall, roof: C.steelDark });
    const y0 = base + h * 0.88;
    const crown = h * 0.16;
    b.quad([-w / 2, y0, d / 2], [w / 2, y0, d / 2], [w / 2, y0 + crown, -d / 2], [-w / 2, y0 + crown, -d / 2], {
      color: C.slate,
    });
    b.quad([w / 2, y0, -d / 2], [-w / 2, y0, -d / 2], [-w / 2, y0 + crown, -d / 2], [w / 2, y0 + crown, -d / 2], {
      color: C.tintable,
      tint: true,
    });
    b.tri([w / 2, y0, d / 2], [w / 2, y0, -d / 2], [w / 2, y0 + crown, -d / 2], { color: C.tintable, tint: true });
    b.tri([-w / 2, y0, -d / 2], [-w / 2, y0, d / 2], [-w / 2, y0 + crown, -d / 2], { color: C.tintable, tint: true });
    for (const i of [-2, -1, 0, 1, 2]) {
      const x = (w * i) / 4;
      rod(b, [x, y0, d / 2], [x, y0 + crown, -d / 2], 0.023, 0.023, C.steel, 4);
      b.slab(x, d / 2, 0.035, 0.05, base, h * 0.88, C.steel);
      b.slab(x, -d / 2, 0.035, 0.05, base, h * 1.04, C.steel);
    }
    b.props(() => {
      for (let i = 0; i < 6; i++) {
        const z = d * (0.5 - (i + 0.5) / 6);
        b.slab(0, z, w, 0.026, y0 + (crown * (i + 0.5)) / 6, 0.022, C.steelDark);
      }
    });
  } else if (v % 4 === 2) {
    // Old stone tower with a pyramid roof.
    b.box({ x: 0, y: base, z: 0, w: 1.2 * s, d: 1.1 * s, h: h * 0.66, wall, roof: C.roofGravel, parapet: 0.05 });
    b.box({ x: 0, y: base + h * 0.66, z: 0, w: 0.8 * s, d: 0.74 * s, h: h * 0.18, wall, roof: C.roofGravel });
    b.hip({ x: 0, y: base + h * 0.84, z: 0, w: 0.8 * s, d: 0.74 * s, h: h * 0.17, roof: C.roofGreen });
    for (const x of [-0.572, 0.572])
      for (const z of [-0.528, 0.528]) b.slab(x * s, z * s, 0.095 * s, 0.091 * s, base, h * 0.66, C.sandstone);
    b.slab(0, 0, 1.27 * s, 1.16 * s, base + h * 0.65, 0.055, C.cream);
    b.slab(0, 0, 0.115, 0.115, base + h, 0.145, C.timber);
    b.hip({ w: 0.135, d: 0.135, h: 0.164, y: base + h + 0.145, roof: C.roofGreen, eaves: 0.014 });
  } else {
    // Twin slabs joined by a core.
    b.box({
      x: -0.34 * s,
      y: base,
      z: 0.12 * s,
      w: 0.52 * s,
      d: 1.1 * s,
      h: h * 0.92,
      wall,
      roof: C.roofTar,
      parapet: 0.05,
    });
    b.box({
      x: 0.34 * s,
      y: base,
      z: -0.12 * s,
      w: 0.52 * s,
      d: 1.1 * s,
      h: h * 0.74,
      wall,
      roof: C.roofTar,
      parapet: 0.05,
    });
    b.box({ x: 0, y: base, z: 0, w: 0.24 * s, d: 0.5 * s, h, wall: { color: C.concrete }, roof: C.roofGravel });
    for (const side of [-1, 1]) {
      const top = side < 0 ? 0.92 : 0.74;
      const x = side * 0.34 * s,
        z = -side * 0.12 * s;
      b.slab(x, z, 0.562 * s, 1.14 * s, base + h * top, 0.046, C.white);
      b.slab(x, z, 0.257 * s, 0.73 * s, base + h * top + 0.046, 0.103, C.steelDark);
      for (const end of [-1, 1]) {
        b.slab(x + side * 0.26 * s, z + end * 0.514 * s, 0.044 * s, 0.067 * s, base, h * top, C.steel);
        b.props(() => b.vent(x, base + h * top + 0.149, z + end * 0.193 * s));
      }
    }
  }
  b.slab(0, 0.84 * s, 0.62 * s, 0.238 * s, 0.209, 0.045, C.slate);
  for (const x of [-0.26, 0.26]) b.slab(x * s, 0.915 * s, 0.039, 0.039, 0.028, 0.181, C.steel);
  const r = size / 2 - 0.2;
  for (const [x, z] of [
    [-r, r],
    [r, r],
    [r, 0],
  ] as const)
    b.tree(x, z, 0.28);
  b.props(() => {
    b.vent(0.686 * s, base + 0.025, 0.592 * s);
    b.car(-0.4 * s, r + 0.02, false, C.yellow);
  });
  return b;
}

/** Saw-tooth hall, the classic factory outline. */
function sawtooth(b: ModelBuilder, x: number, z: number, w: number, d: number, h: number, teeth: number): void {
  const wall = tinted(Facade.industrial);
  b.box({ x, y: 0.025, z, w, d, h, wall, roof: C.roofTar });
  const step = w / teeth;
  const y = 0.025 + h;
  const rise = step * 0.42;
  for (let i = 0; i < teeth; i++) {
    const x0 = x - w / 2 + i * step;
    const x1 = x0 + step;
    const a = z + d / 2;
    const c = z - d / 2;
    const glass = { color: 0xa8c4cc, facade: Facade.glass };
    const plain = { color: C.tintable, tint: true };
    b.quad([x0, y, c], [x0, y, a], [x0, y + rise, a], [x0, y + rise, c], glass, Math.round(d / 0.125), 1);
    b.quad([x0, y + rise, a], [x1, y, a], [x1, y, c], [x0, y + rise, c], { color: C.roofSlate });
    b.slab(x0 + step * 0.04, z, step * 0.095, d + 0.013, y + rise - 0.012, 0.021, C.steel);
    b.props(() => {
      const start = x0 + step * 0.19,
        end = x0 + step * 0.47;
      const high = y + rise * 0.81 + 0.005,
        low = y + rise * 0.53 + 0.005;
      for (let j = 0; j < 4; j++) {
        const front = a - ((j + 0.12) * d) / 4,
          back = front - d * 0.198;
        b.quad([start, high, front], [end, low, front], [end, low, back], [start, high, back], { color: 0x93bdcb });
      }
    });
    b.tri([x0, y, a], [x1, y, a], [x0, y + rise, a], plain);
    b.tri([x1, y, c], [x0, y, c], [x0, y + rise, c], plain);
  }
}

function tank(b: ModelBuilder, x: number, z: number, r: number, h: number): void {
  const shell = { x, z, r, sides: r < 0.2 ? 8 : 10 };
  b.cylinder({ ...shell, y: 0.025, h, wall: { color: C.steel }, cap: null });
  b.cylinder({ ...shell, y: 0.025 + h * 0.72, h: 0.035, r: r + 0.008, wall: { color: C.rust }, cap: null });
  b.cylinder({ ...shell, y: 0.025 + h, top: r * 0.27, h: r * 0.24, wall: { color: C.white }, cap: C.steelDark });
  b.props(() => {
    b.cylinder({ ...shell, y: 0.025, h: 0.046, r: r + 0.015, wall: { color: C.steelDark }, cap: null });
    b.slab(x, z + r, 0.032, 0.028, 0.028, h, C.yellow);
  });
}

export function chimney(b: ModelBuilder, x: number, z: number, r: number, h: number): void {
  b.cylinder({ x, y: 0.025, z, r, top: r * 0.66, h: h * 0.84, sides: 8, wall: { color: C.brick }, cap: null });
  b.cylinder({
    x,
    y: 0.025 + h * 0.84,
    z,
    r: r * 0.68,
    top: r * 0.62,
    h: h * 0.08,
    sides: 8,
    wall: { color: C.white },
    cap: null,
  });
  b.cylinder({
    x,
    y: 0.025 + h * 0.92,
    z,
    r: r * 0.64,
    top: r * 0.6,
    h: h * 0.08,
    sides: 8,
    wall: { color: C.red },
    cap: C.dark,
  });
}

export function lightIndustrial(v: number): ModelBuilder {
  const b = new ModelBuilder();
  b.lot(1, 1, C.gravel, 0.05);
  if (v % 3 === 0) {
    sawtooth(b, -0.06, -0.1, 0.72, 0.52, FLOOR * 1.5, 3);
    chimney(b, 0.36, -0.24, 0.067, 0.55);
    b.slab(-0.06, 0.16, 0.68, 0.066, 0.155, 0.021, C.rust);
  } else if (v % 3 === 1) {
    // Warehouse with a metal roof and sheltered loading doors.
    const wall = { color: C.tintable, tint: true };
    b.box({ x: 0, y: 0.025, z: -0.12, w: 0.8, d: 0.5, h: FLOOR * 1.5, wall });
    b.gable({ x: 0, y: 0.025 + FLOOR * 1.5, z: -0.12, w: 0.8, d: 0.5, h: 0.09, roof: C.steel, wall });
    b.slab(0, 0.193, 0.83, 0.155, 0.17, 0.019, C.slate);
    for (const x of [-0.24, 0, 0.24]) {
      b.box({ x, y: 0.025, z: 0.135, w: 0.15, d: 0.02, h: 0.14, wall: { color: C.steelDark } });
      b.patch(x + 0.104, 0.293, 0.013, 0.25, 0.033, C.yellow);
      b.props(() =>
        b.quad(
          [x - 0.071, 0.258, 0.083],
          [x + 0.071, 0.258, 0.083],
          [x + 0.071, 0.311, -0.069],
          [x - 0.071, 0.311, -0.069],
          { color: 0x52728c },
        ),
      );
    }
  } else {
    // Tank farm with a small office.
    tank(b, -0.2, -0.2, 0.18, 0.3);
    tank(b, 0.2, -0.22, 0.16, 0.42);
    b.box({
      x: 0.12,
      y: 0.025,
      z: 0.2,
      w: 0.42,
      d: 0.22,
      h: FLOOR * 1.3,
      wall: tinted(Facade.industrial),
      roof: C.roofRed,
    });
  }
  b.props(() => {
    for (const [x, z, c] of [
      [-0.32, 0.32, C.rust],
      [-0.18, 0.34, C.blue],
      [0.36, 0.36, C.orange],
    ] as const)
      b.box({ x, y: 0.028, z, w: 0.12, d: 0.08, h: 0.07, wall: { color: c } });
  });
  return b;
}

export function denseIndustrial(size: number, v: number): ModelBuilder {
  const b = new ModelBuilder();
  b.lot(size, size, C.gravel, 0.05);
  if (size === 1) {
    b.box({
      x: -0.06,
      y: 0.025,
      z: -0.06,
      w: 0.7,
      d: 0.62,
      h: FLOOR * (2 + (v % 2)),
      wall: tinted(Facade.industrial),
      roof: C.roofTar,
      parapet: 0.03,
    });
    chimney(b, 0.36, -0.3, 0.06, 0.8);
    const top = FLOOR * (2 + (v % 2)) + 0.025;
    b.vent(-0.207, top, -0.117);
    b.vent(-0.007, top, -0.117);
    b.slab(-0.138, 0.25, 0.342, 0.025, 0.03, 0.185, C.dark);
    b.slab(-0.138, 0.317, 0.4, 0.169, 0.215, 0.021, C.rust);
    b.props(() => {
      b.slab(0.3, 0.36, 0.2, 0.1, 0.028, 0.08, C.rust);
      b.slab(0.31, 0, 0.063, 0.34, 0.142, 0.052, C.yellow);
    });
    return b;
  }
  const s = size / 2;
  if (v % 2 === 0) {
    sawtooth(b, -0.16 * s, -0.2 * s, 1.4 * s, 1.2 * s, FLOOR * (size === 2 ? 2 : 2.6), size === 2 ? 4 : 6);
    chimney(b, 0.78 * s, -0.7 * s, 0.1 * s, 1.1 * s);
    chimney(b, 0.78 * s, -0.36 * s, 0.1 * s, 1.1 * s);
    for (const x of [-0.585, -0.174, 0.237]) b.slab(x * s, 0.402 * s, 0.283 * s, 0.034, 0.03, 0.175 * s, C.steelDark);
    b.slab(-0.16 * s, 0.474 * s, 1.3 * s, 0.18 * s, 0.18 * s + 0.03, 0.031, C.rust);
  } else {
    // Refinery: tanks, a frame tower and pipes.
    for (const [x, z, r, h] of [
      [-0.55, -0.5, 0.3, 0.42],
      [0.1, -0.55, 0.26, 0.6],
      [-0.6, 0.18, 0.2, 0.3],
    ] as const)
      tank(b, x * s, z * s, r * s, h * s);
    b.box({
      x: 0.55 * s,
      y: 0.025,
      z: -0.1 * s,
      w: 0.4 * s,
      d: 0.8 * s,
      h: FLOOR * 3 * s,
      wall: tinted(Facade.industrial),
      roof: C.roofTar,
      parapet: 0.03,
    });
    b.cylinder({
      x: 0.62 * s,
      y: 0.025,
      z: -0.72 * s,
      r: 0.07 * s,
      h: 1.3 * s,
      sides: 6,
      wall: { color: C.steelDark },
      cap: C.red,
    });
    b.box({ x: -0.1 * s, y: 0.2 * s, z: -0.1 * s, w: 1.1 * s, d: 0.05, h: 0.05, wall: { color: C.rust } });
    b.props(() => {
      for (const x of [-0.55, 0.1])
        rod(b, [x * s, 0.22 * s, -0.52 * s], [x * s, 0.22 * s, -0.1 * s], 0.032 * s, 0.032 * s, C.rust, 6);
      for (const y of [0.35, 0.65, 0.95, 1.23]) b.slab(0.62 * s, -0.72 * s, 0.24 * s, 0.22 * s, y * s, 0.027, C.steel);
      for (const z of [-0.29, 0.05]) b.vent(0.55 * s, 0.025 + FLOOR * 3 * s, z * s);
    });
    b.box({
      x: 0.1 * s,
      y: 0.025,
      z: 0.3 * s,
      w: 0.5 * s,
      d: 0.3 * s,
      h: FLOOR * 1.6,
      wall: tinted(Facade.punched),
      roof: C.roofRed,
    });
  }
  b.props(() => {
    for (let i = 0; i < 6; i++) {
      const c = [C.rust, C.blue, C.orange, C.teal, C.rust, C.concrete][i];
      b.box({
        x: (-0.7 + i * 0.24) * s,
        y: 0.028 + (i % 3 === 0 ? 0.07 : 0),
        z: 0.74 * s,
        w: 0.2,
        d: 0.1,
        h: 0.08,
        wall: { color: c },
      });
    }
  });
  return b;
}
