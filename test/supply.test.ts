import { describe, expect, test } from "bun:test";
import { typeIndex } from "../src/sim/catalogue.ts";
import { type Building, type City, placeBuilding } from "../src/sim/city.ts";
import { tileAt } from "../src/sim/grid.ts";
import { distribute } from "../src/sim/supply.ts";
import { flatCity, line, must } from "./helpers.ts";

/** Homes in a row on a power line, `need` in megawatts each, nearest first. */
function grid(needs: number[]): { c: City; plant: Building; homes: Building[] } {
  const c = flatCity();
  const plant = placeBuilding(c, typeIndex("wind"), 10, 10);
  must(c, line("line", 11, 10, 11 + needs.length * 2, 10));
  const homes = needs.map((mw, i) =>
    placeBuilding(c, typeIndex("R1"), 12 + i * 2, 11, { occupancy: Math.round((mw - 0.05) / 0.02) }),
  );
  return { c, plant, homes };
}

const run = (c: City, days: number) => {
  for (let i = 0; i < days; i++) distribute(c, "power");
};

describe("power supply", () => {
  test("sheds the furthest consumer and does not flicker", () => {
    const { c, homes } = grid([2, 2.4, 1]);
    run(c, 1);
    const first = homes.map((h) => h.powered);
    expect(first).toEqual([true, true, false]);
    for (let i = 0; i < 80; i++) {
      run(c, 1);
      expect(homes.map((h) => h.powered)).toEqual(first);
    }
  });

  test("a consumer returns after a while when the grid is exactly full", () => {
    const { c, homes } = grid([3.01, 1.99]);
    const guest = placeBuilding(c, typeIndex("R1"), 11, 9, { occupancy: 20 });
    run(c, 1);
    expect(homes[1].powered).toBe(false);
    c.buildings[guest.id] = null;
    c.building[9 * 128 + 11] = 0;
    run(c, 5);
    expect(homes[1].powered).toBe(false);
    run(c, 40);
    expect(homes[1].powered).toBe(true);
  });

  test("occupied homes without a connection are reported", () => {
    const { c, homes } = grid([2, 1]);
    must(c, { type: "bulldoze", ax: 13, ay: 10, bx: 13, by: 10 });
    const report = distribute(c, "power");
    expect(report.offGrid).toEqual([homes[1]]);
    expect(report.cutOff).toEqual([]);
  });

  test("a new line works at once, without waiting for the next day", () => {
    const { c } = grid([1]);
    must(c, { type: "zone", zone: 2, ax: 20, ay: 10, bx: 24, by: 12 });
    expect(c.power[tileAt(22, 11)]).toBe(0);
    must(c, line("line", 13, 10, 20, 10));
    expect(c.power[tileAt(22, 11)]).toBe(2);
    must(c, { type: "bulldoze", ax: 16, ay: 10, bx: 16, by: 10 });
    expect(c.power[tileAt(22, 11)]).toBe(0);
  });

  test("separate grids do not share, and pumps come first", () => {
    const { c, homes } = grid([3, 1.9]);
    const island = placeBuilding(c, typeIndex("R1"), 60, 60, { occupancy: 10 });
    const pump = placeBuilding(c, typeIndex("pump"), 15, 11);
    run(c, 1);
    expect(island.powered).toBe(false);
    expect(pump.powered).toBe(true);
    expect(homes.map((h) => h.powered)).toEqual([true, false]);
  });
});
