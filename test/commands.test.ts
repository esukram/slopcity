import { describe, expect, test } from "bun:test";
import { AXIS_EW, BRIDGE, buildingAt, type City, RAIL, ROAD, TUNNEL } from "../src/sim/city.ts";
import { apply, type Command, plan } from "../src/sim/commands.ts";
import { generateLand } from "../src/sim/generator.ts";
import { SIZE, tileAt, vertexAt, xOf, yOf } from "../src/sim/grid.ts";
import { surfaceLinks } from "../src/sim/links.ts";
import { type Rng, randomInt } from "../src/sim/rng.ts";
import { hashCity } from "../src/sim/save.ts";
import { corners, findBrokenTile, isFlat, isWet, slopeDirection } from "../src/sim/terrain.ts";
import { flatCity, ignore, line, must, reasonFor } from "./helpers.ts";

const drag = (
  type: "raise" | "lower" | "level" | "bulldoze" | "stream",
  ax: number,
  ay: number,
  bx = ax,
  by = ay,
): Command => ({ type, ax, ay, bx, by });

describe("terraforming", () => {
  test("is refused under buildings and names the tile", () => {
    const c = flatCity();
    must(c, { type: "place", key: "police", x: 40, y: 40 });
    const p = plan(c, drag("raise", 39, 41));
    expect(p.ok).toBe(false);
    expect(p.refused).toContain(tileAt(40, 41));
  });

  test("clears zones and streams that go under water", () => {
    const c = flatCity(8);
    must(c, { type: "zone", zone: 1, ax: 50, ay: 50, bx: 52, by: 52 });
    must(c, drag("lower", 51, 51));
    expect(isWet(c.height, 51, 51)).toBe(true);
    expect(c.zone[tileAt(51, 51)]).toBe(0);
  });
});

describe("roads", () => {
  test("cut through a crooked slope and stay on legal ground", () => {
    // A hillside that falls diagonally, so a straight road meets corner slopes.
    const c = flatCity(10, (x, y) => 10 + Math.min(6, Math.max(0, Math.floor((x + y - 100) / 3))));
    expect(findBrokenTile(c.height)).toBe(-1);
    const p = must(c, line("road", 40, 55, 70, 55));
    expect(p.heights).toBeDefined();
    expect(findBrokenTile(c.height)).toBe(-1);
    for (let x = 40; x <= 70; x++) {
      const slope = slopeDirection(c.height, x, 55);
      expect(isFlat(c.height, x, 55) || slope === 2 || slope === 8).toBe(true);
      if (x < 70) expect(surfaceLinks(c, tileAt(x, 55), ROAD) & 2).toBe(2);
    }
  });

  test("cross rails only at right angles", () => {
    const c = flatCity();
    must(c, line("rail", 50, 40, 50, 60));
    must(c, line("road", 45, 50, 55, 50));
    const t = tileAt(50, 50);
    expect(c.surface[t] & (ROAD | RAIL)).toBe(ROAD | RAIL);
    expect(surfaceLinks(c, t, ROAD)).toBe(2 | 8);
    expect(surfaceLinks(c, t, RAIL)).toBe(1 | 4);
    expect(plan(c, line("road", 50, 44, 50, 47)).ok).toBe(false);
  });

  test("bridge water between level banks only", () => {
    const strait = (right: number) => (x: number) => (x < 50 ? 8 : x <= 55 ? 7 : right);
    const c = flatCity(8, strait(8));
    must(c, line("road", 45, 60, 60, 60));
    expect(c.surface[tileAt(52, 60)]).toBe(ROAD | BRIDGE | AXIS_EW);
    expect(surfaceLinks(c, tileAt(49, 60), ROAD)).toBe(2 | 8);
    expect(reasonFor(c, line("road", 45, 70, 52, 70))).toContain("both ends");
    // Taking one tile away removes the whole bridge.
    must(c, drag("bulldoze", 52, 60));
    for (let x = 49; x <= 55; x++) expect(c.surface[tileAt(x, 60)] & BRIDGE).toBe(0);
  });

  test("do not connect sideways on a slope", () => {
    const c = flatCity(10, (x) => (x <= 50 ? 10 : 11));
    must(c, line("road", 45, 60, 55, 60));
    expect(plan(c, line("road", 50, 55, 50, 60)).ok).toBe(false);
  });
});

describe("tunnels", () => {
  const ridge = (dip: boolean) => (x: number) => {
    const h = 10 + Math.max(0, Math.min(3, x - 40, 60 - x));
    return dip && x >= 49 && x <= 51 ? Math.min(h, 13 - (x === 50 ? 2 : 1)) : h;
  };

  test("join facing slopes and carry the road through", () => {
    const c = flatCity(10, ridge(false));
    const p = must(c, { type: "tunnel", net: "road", x: 40, y: 64 });
    expect(p.tiles.length).toBe(20);
    expect(c.surface[tileAt(40, 64)]).toBe(ROAD | TUNNEL);
    expect(c.surface[tileAt(59, 64)]).toBe(ROAD | TUNNEL);
    expect(plan(c, drag("lower", 50, 64)).ok).toBe(true);
    for (let i = 0; i < 2; i++) apply(c, drag("lower", 50, 64), ignore);
    expect(plan(c, drag("lower", 50, 64)).ok).toBe(false);
  });

  test("never cross open air", () => {
    const deep = flatCity(
      10,
      (x) => 10 + Math.max(0, Math.min(3, x - 40, 46 - x)) + Math.max(0, Math.min(3, x - 54, 60 - x)),
    );
    const p = must(deep, { type: "tunnel", net: "road", x: 40, y: 64 });
    expect(deep.surface[tileAt(45, 64)] & TUNNEL).toBe(TUNNEL);
    expect(p.tiles.length).toBe(6);
  });
});

describe("placing buildings", () => {
  test("levels the site and stays level", () => {
    const land = generateLand({ seed: 6, hills: 0.8, water: 0.2, trees: 0.5 });
    const c = flatCity();
    c.height.set(land.height);
    let placed = 0;
    for (let y = 10; y < 110; y += 13) {
      for (let x = 10; x < 110; x += 13) {
        if (!apply(c, { type: "place", key: "hospital", x, y }, ignore).ok) continue;
        placed++;
        const level = c.height[vertexAt(x, y)];
        for (let i = 0; i < 9; i++)
          expect(corners(c.height, x + (i % 3), y + Math.floor(i / 3))).toEqual([level, level, level, level]);
      }
    }
    expect(placed).toBeGreaterThan(20);
    expect(findBrokenTile(c.height)).toBe(-1);
  });

  test("hydro keeps its waterfall, ports need a shore", () => {
    const c = flatCity(8, (x) => (x < 30 ? 7 : x <= 60 ? 8 : 9));
    must(c, drag("stream", 55, 40, 65, 40));
    expect(reasonFor(c, { type: "place", key: "hydro", x: 57, y: 40 })).toContain("waterfall");
    must(c, { type: "place", key: "hydro", x: 60, y: 40 });
    expect(slopeDirection(c.height, 60, 40)).toBe(2);
    expect(c.stream[tileAt(60, 40)]).toBe(1);
    expect(plan(c, { type: "place", key: "seaport", x: 40, y: 80 }).ok).toBe(false);
    must(c, { type: "place", key: "seaport", x: 27, y: 80 });
    expect(buildingAt(c, tileAt(30, 80))?.turn).toBe(1);
  });
});

test("a plan changes nothing, and applying it does exactly what it announced", () => {
  const rng: Rng = { seed: 77 };
  const land = generateLand({ seed: 12, hills: 0.6, water: 0.4, trees: 0.5 });
  const c: City = flatCity();
  c.height.set(land.height);
  c.stream.set(land.stream);
  c.trees.set(land.trees);
  const nets = ["road", "rail", "highway", "line", "pipe", "subway"] as const;
  const keys = ["police", "park", "coal", "pump", "station"] as const;
  let applied = 0;
  let hash = hashCity(c);
  for (let i = 0; i < 400; i++) {
    const ax = randomInt(rng, SIZE);
    const ay = randomInt(rng, SIZE);
    const bx = Math.min(SIZE - 1, ax + randomInt(rng, 12));
    const by = Math.min(SIZE - 1, ay + randomInt(rng, 12));
    const pick = randomInt(rng, 7);
    const cmd: Command =
      pick < 3
        ? line(nets[randomInt(rng, nets.length)], ax, ay, bx, by)
        : pick === 3
          ? { type: "place", key: keys[randomInt(rng, keys.length)], x: ax, y: ay }
          : pick === 4
            ? { type: "zone", zone: 1 + randomInt(rng, 6), ax, ay, bx, by }
            : drag(
                (["raise", "lower", "level", "bulldoze"] as const)[randomInt(rng, 4)],
                ax,
                ay,
                Math.min(ax + 3, bx),
                Math.min(ay + 3, by),
              );
    const p = plan(c, cmd);
    expect(hashCity(c)).toBe(hash);
    const funds = c.funds;
    const heights = c.height.slice();
    const surface = c.surface.slice();
    const result = apply(c, cmd, ignore);
    const before = hash;
    hash = hashCity(c);
    if (!result.ok) {
      expect(hash).toBe(before);
      continue;
    }
    applied++;
    expect(funds - c.funds).toBeCloseTo(p.cost, 5);
    const announced = new Set(p.tiles);
    expect(surface.findIndex((s, t) => s !== c.surface[t] && !announced.has(t))).toBe(-1);
    if (p.heights) expect(c.height).toEqual(p.heights);
    else expect(c.height).toEqual(heights);
    expect(findBrokenTile(c.height)).toBe(-1);
    // Whatever stands on the ground is legal there.
    const illegal = c.surface.findIndex((s, t) => {
      if (s & BRIDGE || !(s & 7)) return false;
      const [x, y] = [xOf(t), yOf(t)];
      return isWet(c.height, x, y) || (!isFlat(c.height, x, y) && slopeDirection(c.height, x, y) === 0);
    });
    expect(illegal).toBe(-1);
  }
  expect(applied).toBeGreaterThan(100);
}, 20_000);
