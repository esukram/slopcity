import { describe, expect, test } from "bun:test";
import { kindOf, Phase } from "../src/sim/city.ts";
import { step } from "../src/sim/step.ts";
import { ignore } from "./helpers.ts";
import { Mayor } from "./mayor.ts";

const people = (tax: number, years: number): number[] => {
  const out: number[] = [];
  new Mayor(5, { tax }).play(years, (c) => out.push(c.stats.people));
  return out;
};

describe("balance", () => {
  test("a well-run city follows the expected curve without collapses", () => {
    const p = people(7, 20);
    expect(p[0]).toBeWithin(600, 1000);
    expect(p[2]).toBeWithin(1500, 2500);
    expect(p[9]).toBeWithin(3000, 6000);
    for (let y = 3; y < p.length; y++) expect(p[y]).toBeGreaterThan(p[y - 1] * 0.9);
  }, 60_000);

  test("empty buildings do not drag whole districts down", () => {
    const m = new Mayor(9, { natural: true });
    m.play(22);
    const zoned = m.city.buildings.filter((b) => b && kindOf(b).zone);
    const empty = zoned.filter((b) => b?.phase === Phase.abandoned);
    expect(empty.length).toBeLessThan(zoned.length * 0.1);
  }, 60_000);

  test("high taxes hold a city back", () => {
    expect(people(12, 8)[7]).toBeLessThan(people(7, 8)[7] * 0.6);
  });

  test("a city without electricity empties and comes back with it", () => {
    const m = new Mayor(5);
    m.play(3);
    const before = m.city.stats.people;
    const plant = m.city.buildings.find((b) => b && b.type === 12);
    expect(plant).toBeTruthy();
    const { x, y } = plant!;
    expect(m.do({ type: "bulldoze", ax: x, ay: y, bx: x, by: y })).toBe(true);
    for (let i = 0; i < 400; i++) step(m.city, ignore);
    expect(m.city.stats.people).toBeLessThan(before * 0.75);
    m.city.funds = 20000;
    expect(m.do({ type: "place", key: "coal", x, y })).toBe(true);
    m.play(3);
    expect(m.city.stats.people).toBeGreaterThan(before * 0.9);
  });
});
