import { airliner } from "./civic.ts";
import { crab, crabClaw, crabLeg, crewVehicle } from "./emergency.ts";
import { type ModelBuilder as Builder, Facade, ModelBuilder, rod } from "./kit.ts";
import { C } from "./palette.ts";

/** Everything that is neither a building nor terrain: works, bridges, pylons, vehicles. */

const plain = (color: number) => ({ color });

export const SHIP_GAP = 10;
const SHIP_LAMP = { color: 0xffd9a0, facade: Facade.lamp };

/** A hull with a red bottom, a rail and a pointed bow in the south. The waterline is at 0. */
function hull(b: Builder, x: number, length: number, beam: number, high: number): void {
  // From stern to bow: place, half beam, sheer.
  const ribs = [[-0.5, 0.38, 1.1], [-0.4, 0.5, 1], [0.2, 0.5, 1], [0.38, 0.33, 1.2], [0.5, 0, 1.55]]; // biome-ignore format: a table
  const at = (i: number, side: number, y: number): [number, number, number] => {
    const [z, wide, sheer] = ribs[Math.max(0, i)];
    return [x + (i < 0 ? -side : side) * wide * beam * (0.85 + 0.15 * y), y * high * sheer, z * length];
  };
  for (let i = -1; i < 4; i++)
    for (const side of i < 0 ? [-1] : [-1, 1]) {
      const [p, q] = side > 0 ? [i + 1, i] : [i, i + 1];
      b.quad(at(p, side, -0.6), at(q, side, -0.6), at(q, side, 0.2), at(p, side, 0.2), plain(C.brickDark));
      const paint = { color: C.tintable, tint: true };
      b.quad(at(p, side, 0.2), at(q, side, 0.2), at(q, side, 1), at(p, side, 1), paint);
      if (side > 0) b.quad(at(i, -1, 0.85), at(i + 1, -1, 0.85), at(i + 1, 1, 0.85), at(i, 1, 0.85), plain(C.timber));
    }
}

function freighter(b: Builder): void {
  hull(b, 0, 2.5, 0.5, 0.2);
  const white = { color: C.white, facade: Facade.ribbon };
  b.box({ y: 0.17, z: -0.93, w: 0.4, d: 0.34, h: 0.42, wall: white, roof: C.cream });
  b.box({ y: 0.59, z: -0.85, w: 0.52, d: 0.15, h: 0.1, wall: white, roof: C.white });
  b.cylinder({ y: 0.59, z: -1.02, r: 0.075, h: 0.17, sides: 10, wall: plain(C.red), cap: C.dark });
  // Two masts with lamps.
  for (const z of [-0.85, 0.98]) {
    const y = z < 0 ? 0.69 : 0.2;
    b.box({ y, z, w: 0.02, d: 0.02, h: 0.2, wall: plain(C.steelDark) });
    b.box({ y: y + 0.2, z, w: 0.035, d: 0.035, h: 0.035, wall: SHIP_LAMP });
  }
  const paint = [C.rust, C.blue, C.teal, C.orange, C.red, C.white, C.steel];
  for (let i = 0; i < 15; i++)
    for (let k = 0; k <= (i * 5 + Math.floor(i / 3)) % 3; k++) {
      const at = { x: 0.14 * (i % 3) - 0.14, y: 0.17 + 0.105 * k, z: 0.285 * Math.floor(i / 3) - 0.56 };
      b.box({ ...at, w: 0.13, d: 0.26, h: 0.1, wall: plain(paint[(i * 3 + k * 5) % 7]) });
    }
}

function boat(b: Builder, x: number, sails: boolean): void {
  hull(b, x, 0.29, sails ? 0.09 : 0.115, 0.05);
  const mast = sails ? 0.51 : 0.13;
  b.box({ x, y: 0.04, w: 0.06, d: 0.1, h: sails ? 0.025 : 0.05, wall: plain(sails ? C.white : C.dark), roof: C.white });
  b.box({ x, y: 0.04, z: 0.02, w: 0.011, d: 0.011, h: mast - 0.04, wall: plain(C.timber) });
  b.box({ x, y: mast, z: 0.02, w: 0.014, d: 0.014, h: 0.014, wall: SHIP_LAMP });
  if (!sails) return;
  b.tri([x, 0.08, 0.012], [x + 0.02, 0.08, -0.135], [x, 0.49, 0.015], plain(C.white));
  b.tri([x, 0.07, 0.138], [x + 0.012, 0.08, 0.032], [x, 0.41, 0.026], plain(C.white));
}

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

/** Height of a bridge over its banks. On level ground the river below would otherwise cover the deck. */
export const CAMBER = 0.14;
/** The ends stay this far above the bank, because a winding river can also reach below them. */
const SILL = 0.015;

/** How far the deck lies below its crest, for x from -0.5 to 0.5. Ends on a bank: 1 at -x, 2 at +x. */
export function deckSag(x: number, ends: number): number {
  const reach = Math.min(ends & 1 ? 0.5 + x : 0.5, ends & 2 ? 0.5 - x : 0.5);
  const t = Math.max(0, reach * 2);
  return (CAMBER - SILL) * (1 - t * t * (3 - 2 * t));
}

/** Bridge deck along x, one tile long. The origin is at the crest, from where the deck falls to its banks. */
function deck(kind: "road" | "rail", ends: number): Builder {
  const b = new ModelBuilder();
  const rail = kind === "rail";
  const w = rail ? 0.46 : 0.66;
  const steps = ends ? 8 : 1;
  /** Strip along the whole tile that follows the camber. */
  const beam = (z: number, d: number, y: number, h: number, color: number, top = color) => {
    const [front, rear] = [z + d / 2, z - d / 2];
    for (let i = 0; i < steps; i++) {
      const [l, r] = [i / steps - 0.5, (i + 1) / steps - 0.5];
      const [yl, yr] = [y - deckSag(l, ends), y - deckSag(r, ends)];
      b.quad([l, yl, front], [r, yr, front], [r, yr + h, front], [l, yl + h, front], plain(color), 0, 0, 0.8, 1.04);
      b.quad([r, yr, rear], [l, yl, rear], [l, yl + h, rear], [r, yr + h, rear], plain(color), 0, 0, 0.8, 1.04);
      b.quad([l, yl + h, front], [r, yr + h, front], [r, yr + h, rear], [l, yl + h, rear], plain(top));
    }
    const foot = y - deckSag(0.5, 2);
    const cap = (x: number, a: number, c: number) =>
      b.quad([x, foot, a], [x, foot, c], [x, foot + h, c], [x, foot + h, a], plain(color));
    if (ends & 1) cap(-0.5, rear, front);
    if (ends & 2) cap(0.5, front, rear);
  };
  /** Paint or a sleeper across the deck. */
  const mark = (x: number, length: number, d: number, y: number, color: number) => {
    const [l, r] = [x - length / 2, x + length / 2];
    const [yl, yr] = [y - deckSag(l, ends), y - deckSag(r, ends)];
    b.quad([l, yl, d / 2], [r, yr, d / 2], [r, yr, -d / 2], [l, yl, -d / 2], plain(color));
  };
  beam(0, w, -0.1, 0.1, C.concrete, rail ? C.steelDark : C.asphalt);
  if (rail) {
    for (const z of [-0.085, 0.085]) beam(z, 0.023, 0.005, 0.012, C.steel);
    for (let i = 0; i < 8; i++) mark((i + 0.5) / 8 - 0.5, 0.053, 0.32, 0.01, C.trunk);
  } else {
    for (let i = 0; i < 4; i++) mark((i + 0.25) / 4 - 0.5, 0.12, 0.025, 0.005, C.white);
  }
  for (const s of [-1, 1]) {
    const z = (s * w) / 2;
    beam(z, 0.045, -0.05, 0.094, rail ? C.rust : C.concrete);
    beam(z * 0.8, 0.06, -0.144, 0.047, C.steelDark);
    if (rail) {
      // Warren truss with a level top. Adjacent spans share the end posts, the last one needs its own.
      b.slab(0, z, 1, 0.045, 0.355, 0.037, C.rust);
      for (const x of ends & 2 ? [-0.48, 0.48] : [-0.48]) {
        const foot = 0.04 - deckSag(x, ends);
        b.slab(x, z, 0.035, 0.036, foot, 0.36 - foot, C.rust);
      }
      for (const end of [-0.5, 0.5])
        rod(b, [end, 0.034 - deckSag(end, ends), z], [0, 0.37, z], 0.023, 0.023, 0xcf7043, 4);
    } else {
      beam(s * 0.235, 0.015, 0.001, 0.004, C.white);
      beam(z, 0.035, 0.118, 0.028, C.steel);
      for (const x of [-0.375, -0.125, 0.125, 0.375])
        b.slab(x, z, 0.023, 0.022, 0.04 - deckSag(x, ends), 0.08, C.steelDark);
    }
  }
  if (rail) b.slab(0, 0, 0.035, w, 0.35, 0.038, C.rust);
  return b;
}

/** Elevated highway tile. Low four bits: connections (N 1, E 2, S 4, W 8); next four: sides with a ramp. */
function highway(mask: number): Builder {
  const b = new ModelBuilder();
  b.box({ y: 0.22, w: 1, d: 1, h: 0.08, wall: plain(C.concrete), roof: C.asphalt });
  const arms = [
    [0, -1, 1],
    [1, 0, 2],
    [0, 1, 4],
    [-1, 0, 8],
  ] as const;
  const links = mask & 15;
  const straight = links === 5 || links === 10;
  if (straight) {
    const ew = links === 10;
    b.slab(0, 0, ew ? 1 : 0.04, ew ? 0.04 : 1, 0.3, 0.045, C.concreteDark);
    for (const side of [-1, 1]) {
      b.patch(ew ? 0 : side * 0.048, ew ? side * 0.048 : 0, ew ? 1 : 0.014, ew ? 0.014 : 1, 0.304, C.yellow);
      const bit = ew ? (side > 0 ? 4 : 1) : side > 0 ? 2 : 8;
      if ((mask >> 4) & bit) {
        for (const end of [-1, 1]) curvedShoulder(b, ew ? end : side, ew ? side : end);
      } else {
        b.patch(ew ? 0 : side * 0.417, ew ? side * 0.417 : 0, ew ? 1 : 0.014, ew ? 0.014 : 1, 0.304, C.white);
      }
    }
  }
  for (const [dx, dz, bit] of arms) {
    if (mask & bit) {
      for (const at of straight ? [0.125, 0.375] : [0.375]) {
        for (const lane of [-0.23, 0.23])
          b.patch(dx * at + dz * lane, dz * at + dx * lane, dx ? 0.123 : 0.016, dx ? 0.016 : 0.123, 0.304, C.white);
      }
    } else {
      // Where a ramp arrives, the barrier only fills the gap between its two lanes.
      const length = (mask >> 4) & bit ? 0.48 : 1;
      b.box({
        x: dx * 0.485,
        y: 0.3,
        z: dz * 0.485,
        w: dx ? 0.03 : length,
        d: dx ? length : 0.03,
        h: 0.078,
        wall: plain(C.concrete),
        roof: C.white,
      });
    }
  }
  return b;
}

/** Turn the white shoulder stripe into a slip road, leaving the merge open. */
function curvedShoulder(b: Builder, sx: number, sz: number): void {
  const corner = (step: number, radius: number) => {
    const angle = (step * Math.PI) / 10;
    return [sx * (0.5 - radius * Math.cos(angle)), 0.304, sz * (0.5 - radius * Math.sin(angle))] as const;
  };
  for (let i = 0; i < 5; i++) {
    const [l, r] = sx === sz ? [i, i + 1] : [i + 1, i];
    b.quad(corner(l, 0.076), corner(r, 0.076), corner(r, 0.09), corner(l, 0.09), plain(C.white));
  }
}

export const OUTER_LANE = 0.32;
export const TURN_LENGTH = ((0.5 - OUTER_LANE) * Math.PI) / 2;

/** Distance from the surface road centre and height along a slip road, measured uphill. */
export function rampProfile(t: number) {
  const shift = OUTER_LANE - 0.115;
  const turn = Math.min(1, t * 2);
  const rise = Math.max(0, (t - 0.2) / 0.8);
  return {
    lane: 0.115 + shift * turn * turn * (3 - 2 * turn),
    height: 0.3 * rise * rise * (3 - 2 * rise),
    steer: shift * 12 * turn * (1 - turn),
    grade: (0.3 * 6 * rise * (1 - rise)) / 0.8,
  };
}

/** A pair of slip roads climbing along +x. The road passes between them. */
function slipRoad(): Builder {
  const b = new ModelBuilder();
  const lit = { color: C.cream, facade: Facade.lamp };
  for (const side of [-1, 1]) {
    const section = (t: number) => {
      const { lane, height } = rampProfile(t);
      const x = t - 0.5;
      const y = 0.004 * (1 - t) + height;
      const inner = Math.max(0.17, lane - 0.1);
      const outer = lane + 0.15;
      const low = Math.max(0, y - 0.08);
      const top = y + 0.078 * Math.min(1, t * 2);
      const lip = y + 0.078 * Math.max(0, (t - 0.4) / 0.6);
      const at = (z: number, h = y) => [x, h, side * z] as const;
      return {
        inner: at(inner),
        foot: at(inner, low),
        rim: at(inner, lip),
        lip: at(inner + 0.02, lip),
        lane: at(inner + 0.02),
        outer: at(outer),
        base: at(outer + 0.03, low),
        rail: at(outer, top),
        cap: at(outer + 0.03, top),
        stripe: at(lane + 0.09, y + 0.003),
        edge: at(lane + 0.104, y + 0.003),
      };
    };
    for (let i = 0; i < 10; i++) {
      const l = section((side > 0 ? i : i + 1) / 10);
      const r = section((side > 0 ? i + 1 : i) / 10);
      b.quad(l.outer, r.outer, r.inner, l.inner, plain(C.asphalt));
      b.quad(r.foot, l.foot, l.rim, r.rim, plain(C.concreteDark));
      if (i >= 4) {
        b.quad(l.lane, r.lane, r.lip, l.lip, plain(C.concrete));
        b.quad(l.lip, r.lip, r.rim, l.rim, plain(C.white));
      }
      b.quad(l.base, r.base, r.cap, l.cap, plain(C.concrete), 0, 0, 0.7, 1);
      b.quad(r.outer, l.outer, l.rail, r.rail, plain(C.concrete));
      b.quad(l.cap, r.cap, r.rail, l.rail, plain(C.white));
      b.quad(l.edge, r.edge, r.stripe, l.stripe, plain(C.white));
    }
    const end = section(1);
    const [left, right] = side > 0 ? [end.rail, end.base] : [end.base, end.rail];
    b.quad(end.outer, left, end.cap, right, plain(C.concrete));
    b.slab(0.25, side * 0.35, 0.09, 0.14, 0, 0.18, C.concreteDark);
    b.props(() => {
      // Recessed markers follow the slope of the outer parapet.
      for (const i of [3, 5, 7, 9]) {
        const l = section((i + (side > 0 ? 0.25 : 0.75)) / 10);
        const r = section((i + (side > 0 ? 0.75 : 0.25)) / 10);
        const lamp = ([x, y, z]: readonly number[]) => [x, y + 0.005, z] as const;
        b.quad(lamp(l.cap), lamp(r.cap), lamp(r.rail), lamp(l.rail), lit);
      }
      // One-way arrows on the straight part of each slope.
      const paint = (along: number, across: number) => {
        const t = 0.65 + side * along;
        return [t - 0.5, rampProfile(t).height + 0.007, side * (OUTER_LANE + across)] as const;
      };
      b.quad(paint(-0.1, 0.012), paint(0.02, 0.012), paint(0.02, -0.012), paint(-0.1, -0.012), plain(C.white));
      b.tri(paint(0.02, 0.05), paint(0.1, 0), paint(0.02, -0.05), plain(C.white));
    });
  }
  // Mount the direction board on the parapet above the underpass.
  b.slab(0.49, 0, 0.03, 0.32, 0.32, 0.13, 0x236955);
  b.props(() => {
    for (const y of [0.37, 0.4]) b.box({ x: 0.47, z: -0.05, w: 0.01, d: 0.14, y, h: 0.012, wall: lit });
    for (const s of [-1, 1]) {
      const y = 0.39 + s * 0.035;
      b.quad([0.47, 0.4, 0.12], [0.47, y + 0.01, 0.08], [0.47, y - 0.01, 0.08], [0.47, 0.38, 0.12], lit);
    }
  });
  return b;
}

function wheeled(color: number, kind: "car" | "bus" | "truck"): Builder {
  const b = new ModelBuilder();
  // Vehicles point along +x.
  if (kind === "car") {
    b.box({ y: 0.015, w: 0.15, d: 0.075, h: 0.04, wall: { color, tint: true } });
    b.slab(-0.008, 0, 0.092, 0.066, 0.055, 0.025, 0x293d4c);
    b.box({ x: -0.01, y: 0.08, w: 0.061, d: 0.064, h: 0.006, wall: { color, tint: true } });
  } else if (kind === "bus") {
    b.slab(0, 0, 0.27, 0.085, 0.015, 0.05, C.orange);
    b.slab(0, 0, 0.268, 0.084, 0.065, 0.045, C.dark);
    b.slab(0, 0, 0.27, 0.085, 0.11, 0.013, C.white);
    for (const x of [-0.11, -0.05, 0.01, 0.07, 0.114]) b.slab(x, 0, 0.007, 0.087, 0.065, 0.045, C.cream);
  } else {
    b.box({ x: -0.04, y: 0.02, w: 0.19, d: 0.085, h: 0.11, wall: { color, tint: true } });
    b.slab(0.09, 0, 0.07, 0.08, 0.02, 0.08, C.white);
    b.slab(0.104, 0, 0.046, 0.081, 0.063, 0.027, C.dark);
  }
  for (const side of [-1, 1]) {
    const x = side * (kind === "car" ? 0.047 : 0.088);
    b.slab(x, 0, 0.029, kind === "car" ? 0.079 : 0.09, 0.002, 0.032, 0x262933);
    const nose = kind === "car" ? 0.075 : kind === "bus" ? 0.135 : 0.127;
    b.box({
      x: nose,
      y: 0.035,
      z: side * 0.026,
      w: 0.005,
      d: 0.018,
      h: 0.013,
      wall: { color: 0xffe6aa, facade: Facade.lamp },
    });
  }
  return b;
}

/** Power distribution on timber poles, or steel brackets hung from the verge. */
function pylon(verge: boolean, junction: boolean): Builder {
  const b = new ModelBuilder();
  const z = verge ? 0.334 : 0;
  const x = verge && junction ? z : 0;
  const post = verge ? C.steelDark : C.timber;
  b.cylinder({ x, z, r: 0.03, top: 0.019, h: 0.691, sides: 5, wall: plain(post) });
  b.slab(0, 0, 0.038, 0.302, 0.63, 0.036, post);
  if (junction) b.slab(0, 0, 0.302, 0.038, 0.627, 0.036, post);
  if (verge) {
    rod(b, [x, 0.65, z], [0, 0.65, 0], 0.022, 0.022, post, 4);
    rod(b, [x, 0.48, z], [0, 0.65, 0], 0.012, 0.012, post, 4);
  }
  for (const side of [-0.09, 0.09]) {
    b.slab(0, side, 0.039, 0.039, 0.665, 0.05, 0xb7e1dc);
    if (junction) b.slab(side, 0, 0.039, 0.039, 0.662, 0.053, 0xb7e1dc);
    if (!verge) rod(b, [0, 0.53, 0], [0, 0.64, side], 0.011, 0.011, C.steelDark, 4);
  }
  return b;
}

/** Suspended cable pair. The renderer shears the whole span for unequal pole heights. */
function wires(): Builder {
  const b = new ModelBuilder();
  const paint = plain(0x414758);
  const sag = (x: number) => -0.18 * x * (1 - x);
  for (const z of [-0.09, 0.09]) {
    for (let i = 0; i < 4; i++) {
      const a = i / 4,
        c = (i + 1) / 4;
      const y = sag(a),
        h = sag(c);
      // Three faces form a continuous triangular section, with no caps between segments.
      b.quad(
        [a, y + 0.006, z + 0.007],
        [c, h + 0.006, z + 0.007],
        [c, h + 0.006, z - 0.007],
        [a, y + 0.006, z - 0.007],
        paint,
      );
      for (const s of [-1, 1]) {
        const [left, right] = s > 0 ? [a, c] : [c, a];
        b.quad(
          [left, sag(left) - 0.008, z],
          [right, sag(right) - 0.008, z],
          [right, sag(right) + 0.006, z + s * 0.007],
          [left, sag(left) + 0.006, z + s * 0.007],
          paint,
        );
      }
    }
  }
  return b;
}

export const structures: Record<string, (v: number) => Builder> = {
  site: (v) => scaffold(v),
  /** Lowest bit: rail instead of road; next two: ends on a bank. */
  deck: (v) => deck(v & 1 ? "rail" : "road", v >> 1),
  highway,
  slip: slipRoad,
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
    b.slab(0, 0, 0.215, 0.42, 0, 0.16, C.concreteDark);
    b.slab(0, 0, 0.135, 0.285, 0.16, 0.69, C.concrete);
    b.slab(0, 0, 0.185, 0.432, 0.85, 0.15, C.concreteDark);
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
    for (const side of [-1, 1]) {
      b.slab(side * 0.35, 0.125, 0.067, 0.013, 0.03, 0.32, C.dark);
      for (let i = 0; i < 3; i++) {
        const x = side * 0.35,
          y = 0.045 + i * 0.098;
        b.quad(
          [x - 0.033, y, 0.134],
          [x + 0.033, y + 0.041, 0.134],
          [x + 0.033, y + 0.085, 0.134],
          [x - 0.033, y + 0.044, 0.134],
          plain(C.yellow),
        );
      }
    }
    return b;
  },
  pylon: (v) => pylon(false, v === 1),
  bracket: (v) => pylon(true, v === 1),
  wire: wires,
  streetlight: () => {
    const b = new ModelBuilder();
    b.slab(0, 0.331, 0.03, 0.03, 0, 0.417, C.steelDark);
    b.slab(0, 0.266, 0.025, 0.144, 0.4, 0.019, C.steelDark);
    const wall = { color: 0x9b9d9c, facade: Facade.streetLamp };
    b.box({ z: 0.196, y: 0.374, w: 0.062, d: 0.1, h: 0.05, wall, roof: C.steel });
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
  /** One car of a railway or subway train. */
  carriage: () => {
    const b = new ModelBuilder();
    b.box({ y: 0.03, w: 0.48, d: 0.13, h: 0.15, wall: plain(C.red), roof: C.steel });
    b.box({ y: 0.09, w: 0.44, d: 0.135, h: 0.05, wall: plain(C.dark), roof: C.dark });
    b.slab(0, 0, 0.48, 0.134, 0.068, 0.018, C.white);
    b.slab(0, 0, 0.205, 0.09, 0.18, 0.023, C.steelDark);
    for (const x of [-0.156, 0.156]) b.slab(x, 0, 0.105, 0.123, 0.01, 0.035, C.dark);
    for (const x of [-0.15, -0.05, 0.05, 0.15]) b.slab(x, 0, 0.016, 0.14, 0.09, 0.05, C.red);
    return b;
  },
  plane: () => {
    const b = new ModelBuilder();
    airliner(b, 0, 0, 0, C.red, 1.5);
    return b;
  },
  /** All ships, SHIP_GAP apart, so that one draw call is enough. The shader picks a freighter, motor or sailing boat. */
  fleet: () => {
    const b = new ModelBuilder();
    freighter(b);
    for (const sails of [0, 1]) boat(b, SHIP_GAP * (1 + sails), sails === 1);
    return b;
  },
  /** A broken slab, one unit wide, for pieces of buildings. Its top was the wall or roof. */
  piece: () => {
    const b = new ModelBuilder();
    const inside = { color: C.concrete, tint: true };
    const at = (i: number, y: number) => {
      const [r, a] = [0.6, 0, 0.36, 0.8, 0.56, 2.3, 0.5, 3.4, 0.34, 4.9].slice(2 * (i % 5));
      return [(r + 0.07 * y) * Math.cos(a), y, -(r + 0.07 * y) * Math.sin(a)] as const;
    };
    b.quad(at(0, 0.5), at(1, 0.5), at(2, 0.5), at(3, 0.5), { color: C.tintable, tint: true }, 2, 2, 0.8, 0.8);
    b.tri(at(0, 0.5), at(3, 0.5), at(4, 0.5), { color: C.tintable, tint: true }, undefined, [0.8, 0.8, 0.8]);
    b.quad(at(3, -0.5), at(2, -0.5), at(1, -0.5), at(0, -0.5), inside);
    b.tri(at(4, -0.5), at(3, -0.5), at(0, -0.5), inside);
    for (let i = 0; i < 5; i++) b.quad(at(i, -0.5), at(i + 1, -0.5), at(i + 1, 0.5), at(i, 0.5), inside);
    return b;
  },
  fireCrew: () => crewVehicle("engine"),
  policeCrew: () => crewVehicle("patrol"),
  monster: crab,
  crabLeg,
  crabClaw,
};
