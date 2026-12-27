import { Facade, type FacadeStyle, FLOOR, ModelBuilder } from "./kit.ts";
import { C } from "./palette.ts";

/** Models for zoned buildings. `v` selects the variant; every variant changes the silhouette. */

const tinted = (facade: FacadeStyle) => ({ color: C.tintable, tint: true, facade });

export function lightResidential(v: number): ModelBuilder {
  const b = new ModelBuilder();
  b.lot(1, 1, C.lawn, 0.05);
  const roofs = [C.roofRed, C.roofBrown, C.roofSlate, C.roofRed, C.roofGreen, C.roofBrown];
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
  } else {
    // Tall narrow town house with a bay.
    b.box({ x: 0.06, y: 0.025, z: -0.08, w: 0.36, d: 0.42, h: FLOOR * 2.4, wall });
    b.gable({ x: 0.06, y: 0.025 + FLOOR * 2.4, z: -0.08, w: 0.36, d: 0.42, h: 0.2, roof, wall, alongZ: true });
    b.box({ x: 0.06, y: 0.025, z: 0.17, w: 0.18, d: 0.1, h: FLOOR * 1.5, wall, roof });
    b.box({ x: 0.17, y: 0.42, z: -0.16, w: 0.06, d: 0.06, h: 0.16, wall: { color: C.brick } });
    b.patch(0.06, 0.34, 0.08, 0.2, 0.031, C.plaza);
  }
  if (v % 2 === 0) b.tree(-0.32, 0.27, 0.3);
  else b.tree(-0.34, 0.33, 0.34, 0.03, "pine");
  b.props(() => {
    for (const [x, z, w, d] of [
      [0, -0.42, 0.84, 0.03],
      [-0.42, 0, 0.03, 0.84],
    ] as const)
      b.slab(x, z, w, d, 0.025, 0.05, C.leaf);
    if (v % 3 === 1) b.car(0.24, 0.33, true, [C.red, C.blue, C.white][v % 3]);
    else b.tree(0.33, -0.33, 0.2);
  });
  return b;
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
    b.quad([-0.39, 0.13, 0.25], [0.31, 0.13, 0.25], [0.31, 0.19, 0.13], [-0.39, 0.19, 0.13], { color: accent });
    b.box({ x: 0.16, y: 0.37, z: -0.2, w: 0.14, d: 0.12, h: 0.08, wall: { color: C.steel } });
  } else if (v % 3 === 1) {
    // Diner or filling station with a canopy and a pole sign.
    b.box({ x: -0.18, y: 0.025, z: -0.2, w: 0.46, d: 0.36, h: FLOOR * 1.2, wall: shop, roof: C.white, parapet: 0.03 });
    b.slab(0.12, 0.16, 0.5, 0.3, 0.2, 0.045, accent);
    for (const x of [-0.08, 0.32]) b.box({ x, y: 0.025, z: 0.16, w: 0.03, d: 0.03, h: 0.18, wall: { color: C.white } });
    b.box({ x: 0.36, y: 0.025, z: -0.32, w: 0.03, d: 0.03, h: 0.42, wall: { color: C.steelDark } });
    b.box({ x: 0.36, y: 0.42, z: -0.32, w: 0.18, d: 0.05, h: 0.13, wall: { color: accent } });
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
    b.slab(-0.02, 0.2, 0.74, 0.12, 0.15, 0.02, accent);
  }
  b.props(() => {
    b.car(-0.22, 0.35, false, C.white);
    b.car(0.08, 0.35, false, C.blue);
    b.box({ x: -0.02, y: FLOOR * 1.1, z: 0.155, w: 0.34, d: 0.02, h: 0.06, wall: { color: accent } });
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
    b.props(() => {
      b.box({ x: 0.2, y: FLOOR * 1.2 + h, z: 0, w: 0.1, d: 0.1, h: 0.1, wall: { color: C.steelDark } });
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
  } else if (v % 4 === 2) {
    // Old stone tower with a pyramid roof.
    b.box({ x: 0, y: base, z: 0, w: 1.2 * s, d: 1.1 * s, h: h * 0.66, wall, roof: C.roofGravel, parapet: 0.05 });
    b.box({ x: 0, y: base + h * 0.66, z: 0, w: 0.8 * s, d: 0.74 * s, h: h * 0.18, wall, roof: C.roofGravel });
    b.hip({ x: 0, y: base + h * 0.84, z: 0, w: 0.8 * s, d: 0.74 * s, h: h * 0.17, roof: C.roofGreen });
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
  }
  const r = size / 2 - 0.2;
  for (const [x, z] of [
    [-r, r],
    [0, r],
    [r, r],
    [r, 0],
  ] as const)
    b.tree(x, z, 0.28);
  b.props(() => {
    b.box({ x: 0.3 * s, y: base + 0.02, z: 0.68 * s, w: 0.16, d: 0.1, h: 0.08, wall: { color: C.steel } });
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
    const glass = { color: 0xa8c4cc };
    const plain = { color: C.tintable, tint: true };
    b.quad([x0, y, a], [x1, y, a], [x1, y, c], [x0, y, c], { color: C.roofTar });
    b.quad([x0, y, c], [x0, y, a], [x0, y + rise, a], [x0, y + rise, c], glass);
    b.quad([x0, y + rise, a], [x1, y, a], [x1, y, c], [x0, y + rise, c], { color: C.roofSlate });
    b.tri([x0, y, a], [x1, y, a], [x0, y + rise, a], plain);
    b.tri([x1, y, c], [x0, y, c], [x0, y + rise, c], plain);
  }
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
    b.box({ x: 0.36, y: 0.025, z: -0.24, w: 0.1, d: 0.1, h: 0.5, wall: { color: C.brick }, roof: C.dark });
  } else if (v % 3 === 1) {
    // Warehouse with a round-edged roof and loading doors.
    const wall = { color: C.tintable, tint: true };
    b.box({ x: 0, y: 0.025, z: -0.12, w: 0.8, d: 0.5, h: FLOOR * 1.5, wall });
    b.gable({ x: 0, y: 0.025 + FLOOR * 1.5, z: -0.12, w: 0.8, d: 0.5, h: 0.09, roof: C.steel, wall });
    for (const x of [-0.24, 0, 0.24])
      b.box({ x, y: 0.025, z: 0.135, w: 0.15, d: 0.02, h: 0.14, wall: { color: C.steelDark } });
  } else {
    // Tank farm with a small office.
    b.cylinder({ x: -0.2, y: 0.025, z: -0.2, r: 0.18, h: 0.3, sides: 10, wall: { color: C.steel }, cap: C.concrete });
    b.cylinder({ x: 0.2, y: 0.025, z: -0.22, r: 0.16, h: 0.42, sides: 10, wall: { color: C.steel }, cap: C.concrete });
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
    b.box({ x: -0.16, y: FLOOR * (2 + (v % 2)), z: -0.1, w: 0.24, d: 0.24, h: 0.14, wall: { color: C.steel } });
    b.props(() => b.box({ x: 0.3, y: 0.028, z: 0.36, w: 0.2, d: 0.1, h: 0.08, wall: { color: C.rust } }));
    return b;
  }
  const s = size / 2;
  if (v % 2 === 0) {
    sawtooth(b, -0.16 * s, -0.2 * s, 1.4 * s, 1.2 * s, FLOOR * (size === 2 ? 2 : 2.6), size === 2 ? 4 : 6);
    chimney(b, 0.78 * s, -0.7 * s, 0.1 * s, 1.1 * s);
    chimney(b, 0.78 * s, -0.36 * s, 0.1 * s, 1.1 * s);
  } else {
    // Refinery: tanks, a frame tower and pipes.
    for (const [x, z, r, h] of [
      [-0.55, -0.5, 0.3, 0.42],
      [0.1, -0.55, 0.26, 0.6],
      [-0.6, 0.18, 0.2, 0.3],
    ] as const)
      b.cylinder({
        x: x * s,
        y: 0.025,
        z: z * s,
        r: r * s,
        h: h * s,
        sides: 12,
        wall: { color: C.steel },
        cap: C.concrete,
      });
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
