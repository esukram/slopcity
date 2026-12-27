import { describe, expect, test } from "bun:test";
import { total } from "../src/sim/budget.ts";
import type { City } from "../src/sim/city.ts";
import { apply } from "../src/sim/commands.ts";
import { deserialise, hashCity, serialise } from "../src/sim/save.ts";
import { step } from "../src/sim/step.ts";
import { ignore, must } from "./helpers.ts";
import { Mayor } from "./mayor.ts";

describe("state", () => {
  test("money moves exactly by what the ledger says", () => {
    const m = new Mayor(5);
    m.play(2);
    for (let i = m.city.day % 25; i < 25; i++) step(m.city, ignore);
    const { funds } = m.city;
    const booked = total(m.city.ledger);
    for (let i = 0; i < 25; i++) step(m.city, ignore);
    expect(m.city.funds - funds).toBeCloseTo(total(m.city.ledger) - booked, 2);
  });

  test("saving and resuming equals playing on, on any day and in an emergency", () => {
    const m = new Mayor(5);
    m.play(2);
    apply(m.city, { type: "disaster", kind: "fire" }, ignore);
    let copy = deserialise(serialise(m.city));
    for (let i = 0; i < 330; i++) {
      step(m.city, ignore);
      step(copy, ignore);
      if (i % 7 === 0) copy = deserialise(serialise(copy));
    }
    expect(hashCity(copy)).toBe(hashCity(m.city));
  });

  test("the command log replays to the same city", () => {
    const a = new Mayor(5);
    a.play(4);
    const b = new Mayor(5);
    let i = b.log.length;
    while (b.city.steps < a.city.steps) {
      for (; i < a.log.length && a.log[i].step === b.city.steps; i++) apply(b.city, a.log[i].cmd, ignore);
      step(b.city, ignore);
    }
    expect(hashCity(b.city)).toBe(hashCity(a.city));
  });

  test("settings changed and restored within a month have no effect", () => {
    const m = new Mayor(5);
    m.play(2);
    for (let i = m.city.day % 25; i < 10; i++) step(m.city, ignore);
    const copy = deserialise(serialise(m.city));
    apply(copy, { type: "tax", zone: 0, rate: 20 }, ignore);
    apply(copy, { type: "fund", department: "police", percent: 0 }, ignore);
    for (let i = 0; i < 10; i++) step(copy, ignore);
    apply(copy, { type: "tax", zone: 0, rate: 7 }, ignore);
    apply(copy, { type: "fund", department: "police", percent: 100 }, ignore);
    for (let i = 0; i < 40; i++) step(copy, ignore);
    for (let i = 0; i < 50; i++) step(m.city, ignore);
    copy.revision = m.city.revision;
    expect(hashCity(copy)).toBe(hashCity(m.city));
  });

  test("incomplete files are completed, damaged and foreign ones rejected", () => {
    const { city } = new Mayor(5);
    const bare = deserialise(serialise({ ...city, policy: {}, stats: { people: 7 } } as unknown as City));
    expect(bare.policy).toEqual(city.policy);
    expect(bare.stats).toEqual({ ...city.stats, people: 7 });
    must(city, { type: "place", key: "police", x: 60, y: 60 });
    const broken = (change: (c: City) => void) => {
      const c = deserialise(serialise(city));
      change(c);
      return serialise(c);
    };
    expect(() => deserialise(broken((c) => (c.buildings[1]!.type = 999)))).toThrow("damaged");
    expect(() => deserialise(broken((c) => (c.building[5] = 40)))).toThrow("damaged");
    expect(() => deserialise(broken((c) => c.tunnels.push({ net: 1, a: 5, b: 300 })))).toThrow("damaged");
    const bytes = serialise(new Mayor(5).city);
    expect(() => deserialise(bytes.slice(0, bytes.length - 40))).toThrow("damaged");
    expect(() => deserialise(new Uint8Array(100))).toThrow("not a Slop City file");
  });
});
