import { describe, expect, test } from "bun:test";
import { typeIndex } from "../src/sim/catalogue.ts";
import { type Building, type City, placeBuilding } from "../src/sim/city.ts";
import { tileAt } from "../src/sim/grid.ts";
import { updateSupply } from "../src/sim/step.ts";
import { distribute, surveyPower } from "../src/sim/supply.ts";
import { advise } from "../src/ui/advisors.ts";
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

  test("a plant has no consumers until a line reaches them", () => {
    const { c, homes } = grid([1]);
    const far = placeBuilding(c, typeIndex("wind"), 10, 20);
    const gridOf = (b: Building) => surveyPower(c).at(tileAt(b.x, b.y));
    expect(gridOf(far)).toMatchObject({ supply: 5, demand: 0, plants: [far], short: false, idle: true });
    must(c, line("line", 10, 11, 10, 19));
    expect(gridOf(far)?.demand).toBeCloseTo(1, 1);
    expect(gridOf(far)?.plants).toHaveLength(2);
    expect(gridOf(homes[0])).toMatchObject({ supply: 10, short: false, idle: false });
  });

  test("a plant beside an empty zone counts as connected", () => {
    const c = flatCity();
    const plant = placeBuilding(c, typeIndex("wind"), 10, 10);
    must(c, { type: "zone", zone: 1, ax: 11, ay: 10, bx: 13, by: 11 });
    expect(surveyPower(c).at(tileAt(plant.x, plant.y))).toMatchObject({ demand: 0, idle: false });
  });

  test("street lamps go out where the power is gone", () => {
    const { c } = grid([1, 1]);
    // Lamps beside the plant, the first home and the second home, and far from everything.
    const lamps = () => [tileAt(9, 10), tileAt(12, 12), tileAt(15, 12), tileAt(60, 60)].map(surveyPower(c).lit);
    expect(lamps()).toEqual([true, true, true, true]);
    must(c, { type: "bulldoze", ax: 13, ay: 10, bx: 13, by: 10 });
    expect(lamps()).toEqual([true, true, false, true]);
    must(c, line("line", 13, 10, 13, 10));
    expect(lamps()).toEqual([true, true, true, true]);
    // The plant is still there, but nobody uses it.
    must(c, { type: "bulldoze", ax: 12, ay: 10, bx: 12, by: 10 });
    expect(lamps()).toEqual([false, false, false, false]);
  });

  test("spare output on another grid does not hide that power is tight", () => {
    const { c, homes } = grid([2.5, 2]);
    placeBuilding(c, typeIndex("coal"), 60, 60);
    const events: string[] = [];
    updateSupply(c, (e) => events.push(e.type));
    expect(homes.every((h) => h.powered)).toBe(true);
    expect(events).toContain("powerTight");

    // A second grid gets its own warning while the first is still tight.
    placeBuilding(c, typeIndex("wind"), 60, 20);
    placeBuilding(c, typeIndex("R1"), 61, 20, { occupancy: 220 });
    for (const expected of [true, false]) {
      events.length = 0;
      updateSupply(c, (e) => events.push(e.type));
      expect(events.includes("powerTight")).toBe(expected);
    }
  });

  test("the advisor names the grid with the blackout, not a busier one that copes", () => {
    const { c, homes } = grid([3.01, 1.82]);
    // Twice the size, and full to 99%.
    for (const y of [60, 61]) placeBuilding(c, typeIndex("wind"), 60, y);
    const busy = [0, 1, 2].map((i) => placeBuilding(c, typeIndex("R1"), 61, 60 + i, { occupancy: 162, powered: true }));
    run(c, 1);
    expect(homes.map((h) => h.powered)).toEqual([true, false]);
    expect(busy.every((h) => h.powered)).toBe(true);
    const advice = advise(c).find((a) => a.role === "Utilities");
    expect(advice?.text).toContain("needs 4.84 MW and has 5 MW.");
  });
});
