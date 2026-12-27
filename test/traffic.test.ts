import { describe, expect, test } from "bun:test";
import { typeIndex } from "../src/sim/catalogue.ts";
import { type Building, type City, placeBuilding } from "../src/sim/city.ts";
import { TILES, tileAt } from "../src/sim/grid.ts";
import { highwayAccess } from "../src/sim/links.ts";
import { type Rng, randomInt } from "../src/sim/rng.ts";
import { assign, buildGraph, exits, origin, type Purpose, runTraffic, settle, target } from "../src/sim/traffic.ts";
import { flatCity, line, must } from "./helpers.ts";

const home = (c: City, x: number, y: number) =>
  placeBuilding(c, typeIndex("R1"), x, y, { occupancy: 20, powered: true });
const work = (c: City, x: number, y: number) =>
  placeBuilding(c, typeIndex("I1"), x, y, { occupancy: 20, powered: true });

function send(c: City, from: [Building, number][], to: [Building, number][]): { p: Purpose; load: Float64Array } {
  const g = buildGraph(c);
  const p: Purpose = {
    origins: from.map(([b, n]) => origin(c, g, b, n)),
    targets: to.map(([b, n]) => target(c, g, b, n)),
  };
  const load = new Float64Array(TILES * 4);
  assign(g, p, load);
  return { p, load };
}

describe("traffic", () => {
  test("splits evenly between two equal roads", () => {
    const c = flatCity();
    must(c, line("road", 20, 30, 40, 30));
    must(c, line("road", 20, 30, 20, 24));
    must(c, line("road", 20, 24, 40, 24));
    must(c, line("road", 40, 24, 40, 36));
    must(c, line("road", 20, 30, 20, 36));
    must(c, line("road", 20, 36, 40, 36));
    must(c, { type: "bulldoze", ax: 25, ay: 30, bx: 35, by: 30 });
    const { load, p } = send(c, [[home(c, 19, 30), 40]], [[work(c, 41, 30), 500]]);
    expect(load[tileAt(30, 24)]).toBeCloseTo(20, 6);
    expect(load[tileAt(30, 36)]).toBeCloseTo(20, 6);
    expect(p.origins[0].done).toBeCloseTo(40, 6);
  });

  test("a full employer passes workers on to the next one", () => {
    const c = flatCity();
    must(c, line("road", 20, 30, 50, 30));
    const { p } = send(
      c,
      [[home(c, 20, 31), 10]],
      [
        [work(c, 25, 31), 3],
        [work(c, 35, 31), 4],
        [work(c, 45, 31), 100],
      ],
    );
    expect(p.origins[0].done).toBeCloseTo(10, 6);
    expect(p.targets.map((t) => Math.round(t.amount))).toEqual([0, 0, 97]);
  });

  test("a cut bridge stops trips, a rail link with stations carries them", () => {
    const c = flatCity(8, (x) => (x >= 50 && x <= 53 ? 7 : 8));
    const a = home(c, 44, 41);
    const b = work(c, 60, 41);
    must(c, line("road", 40, 40, 64, 40));
    expect(send(c, [[a, 10]], [[b, 50]]).p.origins[0].done).toBeCloseTo(10, 6);
    must(c, { type: "bulldoze", ax: 51, ay: 40, bx: 51, by: 40 });
    const cut = send(c, [[a, 10]], [[b, 50]]).p.origins[0];
    expect(cut.done).toBe(0);
    expect(cut.reached).toBe(false);
    must(c, line("rail", 40, 44, 64, 44));
    for (const x of [44, 60]) placeBuilding(c, typeIndex("station"), x, 42, { powered: true });
    const { p, load } = send(c, [[a, 10]], [[b, 50]]);
    expect(p.origins[0].done).toBeCloseTo(10, 6);
    expect(load[TILES + tileAt(52, 44)]).toBeCloseTo(10, 6);
  });

  test("a highway needs two places with ramps, or the map edge", () => {
    const c = flatCity();
    must(c, line("highway", 0, 50, 62, 50));
    for (const x of [40, 60]) must(c, line("road", x, 44, x, 56));
    const a = home(c, 41, 45);
    const b = work(c, 61, 45);
    must(c, { type: "ramp", x: 40, y: 49 });
    expect(highwayAccess(c, tileAt(50, 50))).toBe(2);
    expect(send(c, [[a, 5]], [[b, 50]]).p.origins[0].done).toBe(0);

    // Without a way off, commuters can still drive to the neighbours.
    const g = buildGraph(c);
    const out: Purpose = { origins: [origin(c, g, a, 5)], targets: exits(g, 20) };
    const load = new Float64Array(TILES * 4);
    assign(g, out, load);
    expect(out.origins[0].done).toBeCloseTo(5, 6);
    expect(load[TILES * 2 + tileAt(10, 50)]).toBeCloseTo(5, 6);

    must(c, { type: "ramp", x: 60, y: 49 });
    const both = send(c, [[a, 5]], [[b, 50]]);
    expect(both.p.origins[0].done).toBeCloseTo(5, 6);
    expect(both.load[TILES * 2 + tileAt(50, 50)]).toBeCloseTo(5, 6);
    expect(highwayAccess(c, tileAt(50, 50))).toBe(3);
  });

  test("stations count their passengers, and one station alone has none", () => {
    const c = flatCity();
    must(c, line("road", 28, 50, 48, 50));
    must(c, line("subway", 28, 53, 48, 53));
    must(c, { type: "place", key: "metro", x: 30, y: 53 });
    const first = c.buildings[c.building[tileAt(30, 53)]]!;
    first.powered = true;
    for (let i = 0; i < 3; i++) {
      home(c, 29 + i, 52);
      work(c, 44 + i, 52);
    }
    for (let i = 0; i < 8; i++) runTraffic(c, 0);
    expect(first.riders).toBe(0);
    must(c, { type: "place", key: "metro", x: 45, y: 53 });
    const second = c.buildings[c.building[tileAt(45, 53)]]!;
    for (const b of [first, second]) b.powered = true;
    for (let i = 0; i < 12; i++) runTraffic(c, 0);
    // Three homes send three workers a month; everyone gets on at one end and off at the other.
    expect(first.riders).toBeCloseTo(3, 1);
    expect(second.riders).toBeCloseTo(3, 1);
  });

  test("no trip is lost or invented", () => {
    const rng: Rng = { seed: 5 };
    for (let round = 0; round < 12; round++) {
      const c = flatCity();
      for (let i = 0; i <= 4; i++) {
        must(c, line("road", 20, 20 + i * 7, 48, 20 + i * 7));
        must(c, line("road", 20 + i * 7, 20, 20 + i * 7, 48));
      }
      const homes: [Building, number][] = [];
      const jobs: [Building, number][] = [];
      for (let i = 0; i < 120; i++) {
        const x = 20 + randomInt(rng, 34);
        const y = 20 + randomInt(rng, 34);
        if (c.surface[tileAt(x, y)] || c.building[tileAt(x, y)]) continue;
        if (i % 2) homes.push([home(c, x, y), 1 + randomInt(rng, 30) / 10]);
        else jobs.push([work(c, x, y), randomInt(rng, 40) / 10]);
      }
      const room = jobs.reduce((n, j) => n + j[1], 0);
      const { p } = send(c, homes, jobs);
      const used = room - p.targets.reduce((n, t) => n + t.amount, 0);
      const r = settle(p, 2);
      expect(r.accepted).toBeCloseTo(used, 6);
      expect(r.accepted + r.external + r.failed).toBeCloseTo(r.generated, 6);
      const near = p.origins.filter((o) => o.nodes.length > 0).reduce((n, o) => n + o.total, 0);
      // Everyone with a free job in reach finds one, up to the round limit.
      const possible = Math.min(near, reachable(p, room));
      expect(r.accepted).toBeLessThanOrEqual(possible + 1e-6);
      expect(r.accepted).toBeGreaterThan(possible * 0.97);
    }
  });
});

const reachable = (p: Purpose, room: number): number => {
  const cut = p.targets.filter((t) => t.nodes.length === 0).reduce((n, t) => n + t.amount, 0);
  return room - cut;
};
