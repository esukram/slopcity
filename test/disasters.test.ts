import { describe, expect, test } from "bun:test";
import { type DisasterKind, Phase, yearOf } from "../src/sim/city.ts";
import { apply } from "../src/sim/commands.ts";
import type { CityEvent } from "../src/sim/events.ts";
import { deserialise, serialise } from "../src/sim/save.ts";
import { step } from "../src/sim/step.ts";
import { Mayor } from "./mayor.ts";

describe("disasters", () => {
  const mayor = new Mayor(5);
  mayor.play(3);
  const grown = serialise(mayor.city);

  const kinds: DisasterKind[] = ["fire", "flood", "tornado", "earthquake", "riot", "monster"];
  test.each(kinds)("%s runs, stops the calendar and ends", (kind) => {
    const c = deserialise(grown);
    const events: CityEvent[] = [];
    const day = c.day;
    expect(apply(c, { type: "disaster", kind }, (e) => events.push(e)).ok).toBe(true);
    let ticks = 0;
    while (c.emergency && ticks < 400) {
      step(c, (e) => events.push(e));
      ticks++;
    }
    expect(c.emergency).toBeNull();
    expect(c.day).toBe(day);
    expect(events.some((e) => e.type === "disasterEnded")).toBe(true);
    // No building may be left half destroyed.
    for (let t = 0; t < c.building.length; t++) if (c.building[t]) expect(c.buildings[c.building[t]]).toBeTruthy();
    expect(c.buildings.some((b) => b?.phase === Phase.active)).toBe(true);
    expect(yearOf(c)).toBe(1953);
  });
});
