import { expect, test } from "bun:test";
import { Fleet } from "../src/render/fleet.ts";
import { BOAT, FREIGHTER, fits, type Hull, openWater, type Pose, wayFrom as search } from "../src/render/seaways.ts";
import type { City } from "../src/sim/city.ts";
import { TILES, tileAt } from "../src/sim/grid.ts";
import { hashCity } from "../src/sim/save.ts";
import { flatCity, line, must } from "./helpers.ts";

/** Land at 8 with water in a rectangle of vertices, whose bed falls by one step per tile. */
const lake = (x0: number, y0: number, x1: number, y1: number): City =>
  flatCity(8, (x, y) => 8 - Math.max(0, Math.min(4, x - x0, x1 - x, y - y0, y1 - y)));

const START: Pose = [50.5, 50.5, 1, 0];

/** Runs a search to its end. */
function wayFrom(...args: Parameters<typeof search>): Pose[] | null {
  const steps = search(...args);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

function expectClear(c: City, hull: Hull, way: Pose[] | null): void {
  expect(way).not.toBeNull();
  const water = openWater(c);
  expect(way!.filter((p) => !fits(water, hull, ...p))).toEqual([]);
}

test("a round trip on a lake stays on the water, turns in curves and ends at the berth", () => {
  const c = lake(40, 40, 70, 65);
  for (const hull of [FREIGHTER, BOAT])
    for (let seed = 0; seed < 5; seed++) {
      const way = wayFrom(openWater(c), hull, START, seed)!;
      expectClear(c, hull, way);
      const end = way[way.length - 1];
      expect(Math.hypot(end[0] - START[0], end[1] - START[1])).toBeLessThan(1e-6);
      expect(Math.abs(end[2])).toBeCloseTo(1);
      way.slice(1).forEach((p, i) => {
        const [x, z, dx, dz] = way[i];
        expect(p[2] * dx + p[3] * dz).toBeGreaterThan(0.99);
        // A step without length would count as a change of direction.
        expect(Math.hypot(p[0] - x, p[1] - z)).toBeGreaterThan(0.01);
        // It moves the way it points, ahead or astern, and never sideways.
        expect(Math.abs((p[0] - x) * dz - (p[1] - z) * dx)).toBeLessThan(0.02);
      });
    }
});

test("the same water and seed give the same way", () => {
  const water = openWater(lake(40, 40, 70, 65));
  expect(wayFrom(water, FREIGHTER, START, 3)).toEqual(wayFrom(water, FREIGHTER, START, 3));
});

test("a pond has no way for a freighter", () => {
  expect(wayFrom(openWater(lake(46, 46, 56, 55)), FREIGHTER, START, 1)).toBeNull();
});

test("ships leave over the edge of the map and come in from there, but boats stay", () => {
  const c = lake(40, 40, 160, 65);
  const water = openWater(c);
  const out = wayFrom(water, FREIGHTER, START, 1)!;
  expectClear(c, FREIGHTER, out);
  expect(out[out.length - 1][0]).toBeGreaterThan(128 + FREIGHTER.length / 2);
  const back = wayFrom(water, FREIGHTER, START, 1, true)!;
  expectClear(c, FREIGHTER, back);
  expect(back[0][0]).toBeGreaterThan(128 + FREIGHTER.length / 2);
  expect(back[back.length - 1][0]).toBeCloseTo(START[0]);
  expect(Math.max(...wayFrom(water, BOAT, START, 1)!.map((p) => p[0]))).toBeLessThan(128);
});

test("a ship at the closed end of a channel leaves astern, and comes in there", () => {
  const water = new Uint8Array(TILES);
  for (let y = 0; y < 7; y++) water[tileAt(50, y)] = 1;
  const berth: Pose = [50.5, 5.5, 0, 1];
  const out = wayFrom(water, FREIGHTER, berth, 1)!;
  expect(out[out.length - 1][1]).toBeLessThan(-FREIGHTER.length / 2);
  expect(out.every((p) => p[3] === 1)).toBe(true);
  expect(wayFrom(water, FREIGHTER, berth, 1, true)).not.toBeNull();
});

test("a bridge closes the way to the edge", () => {
  const c = lake(40, 40, 160, 65);
  must(c, line("road", 80, 39, 80, 66));
  const way = wayFrom(openWater(c), FREIGHTER, START, 1);
  expectClear(c, FREIGHTER, way);
  expect(Math.max(...way!.map((p) => p[0]))).toBeLessThan(80);
});

/** A lake with a seaport on its south shore, whose ship is under way. */
function sailing(): { c: City; fleet: Fleet } {
  const c = lake(40, 40, 72, 66);
  must(c, { type: "place", key: "seaport", x: 54, y: 63 });
  c.buildings[1]!.powered = true;
  const fleet = new Fleet();
  fleet.sync(c);
  for (let t = 0; t < 60; t += 0.1) fleet.advance(c, 0.1);
  expect(fleet.ships[0].way).not.toBeNull();
  return { c, fleet };
}

test("a freighter sails, docks where it was and never touches the city", () => {
  const { c, fleet } = sailing();
  const before = hashCity(c);
  const [ship] = fleet.ships;
  const water = openWater(c);
  for (const t of ship.own) water[t] ||= 1;
  for (let t = 0; t < 300 && ship.way; t += 0.1) {
    const last = ship.pose;
    expect(fits(water, { ...ship.hull, length: 2.3, width: 0.3 }, ...ship.pose)).toBe(true);
    fleet.advance(c, 0.1);
    expect(Math.hypot(ship.pose[0] - last[0], ship.pose[1] - last[1])).toBeLessThan(0.07);
  }
  expect(ship.way).toBeNull();
  expect(Math.hypot(ship.pose[0] - ship.berth[0], ship.pose[1] - ship.berth[1])).toBeLessThan(1e-6);
  expect(hashCity(c)).toBe(before);
});

test("a ship halts and vanishes when its way is closed or its port is gone or dark", () => {
  const pass = (fleet: Fleet, c: City) => {
    for (let t = 0; t < 3; t += 0.1) fleet.advance(c, 0.1);
  };
  const filled = sailing();
  // Everything but the tiles of the port itself becomes land.
  filled.c.height.fill(8);
  filled.c.revision++;
  filled.fleet.sync(filled.c);
  pass(filled.fleet, filled.c);
  expect(filled.fleet.ships[0].way).toBeNull();
  expect(filled.fleet.ships[0].pose).toEqual(filled.fleet.ships[0].berth);

  const dark = sailing();
  dark.c.buildings[1]!.powered = false;
  const [ship] = dark.fleet.ships;
  dark.fleet.advance(dark.c, 0.1);
  const { pose, shown } = ship;
  // In a pause it stays as it is.
  dark.fleet.advance(dark.c, 0, 5);
  expect([ship.pose, ship.shown]).toEqual([pose, shown]);
  pass(dark.fleet, dark.c);
  for (let t = 0; t < 200; t += 0.1) dark.fleet.advance(dark.c, 0.1);
  expect([ship.way, ship.plan]).toEqual([null, null]);

  const gone = sailing();
  must(gone.c, { type: "bulldoze", ax: 54, ay: 63, bx: 54, by: 63 });
  gone.fleet.sync(gone.c);
  pass(gone.fleet, gone.c);
  expect(gone.fleet.ships).toEqual([]);
});

test("building elsewhere leaves ships alone", () => {
  const c = lake(40, 40, 55, 66);
  must(c, { type: "place", key: "seaport", x: 49, y: 63 });
  c.buildings[1]!.powered = true;
  const fleet = new Fleet();
  fleet.sync(c);
  for (let t = 0; t < 75; t += 0.1) fleet.advance(c, 0.1);
  expect(fleet.ships[0].way).not.toBeNull();
  must(c, line("road", 2, 3, 6, 3));
  c.buildings[1]!.powered = true;
  fleet.sync(c);
  fleet.advance(c, 0.1);
  expect(fleet.ships[0].lost).toBe(false);
});

test("a bridge beside the quay stops a ship that comes home", () => {
  const { c, fleet } = sailing();
  const [ship] = fleet.ships;
  while (ship.at < ship.way!.length - 40) fleet.advance(c, 0.1);
  const side = ship.pose[0] < ship.berth[0] ? 53 : 58;
  must(c, line("road", side, 39, side, 66));
  c.buildings[1]!.powered = true;
  fleet.sync(c);
  expect(ship.lost).toBe(true);
});

test("a ship does not cross a dry ridge at its berth", () => {
  const c = flatCity(8, (x, y) =>
    Math.max(
      8 - Math.max(0, Math.min(4, x - 40, 59 - x, y - 40, 66 - y)),
      8 - Math.max(Math.abs(x - 55), 63 - y, y - 65),
    ),
  );
  must(c, { type: "place", key: "seaport", x: 54, y: 63 });
  c.buildings[1]!.powered = true;
  const fleet = new Fleet();
  fleet.sync(c);
  for (let t = 0; t < 60; t += 0.1) fleet.advance(c, 0.1);
  expect(fleet.ships[0].way).toBeNull();
});

test("boats of a marina go out and come back past the piers, and never more than two at once", () => {
  const c = lake(40, 40, 72, 66);
  must(c, { type: "place", key: "marina", x: 54, y: 64 });
  c.buildings[1]!.powered = true;
  const fleet = new Fleet();
  fleet.sync(c);
  expect(fleet.ships.length).toBe(18);
  const been = new Set<number>();
  for (let t = 0; t < 400; t += 0.1) {
    fleet.advance(c, 0.1);
    const out = fleet.ships.filter((s) => s.way);
    expect(out.length).toBeLessThanOrEqual(2);
    for (const s of out) {
      been.add(s.seed);
      const [x, z] = s.pose;
      for (const pier of [54.5, 55.5, 56.5]) expect(z > 64.4 && Math.abs(x - pier) < 0.1).toBe(false);
    }
  }
  expect(been.size).toBeGreaterThan(3);
});
