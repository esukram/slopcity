import { expect, test } from "bun:test";
import { CrewLight } from "../src/render/crew-light.ts";
import { createUniforms } from "../src/render/uniforms.ts";
import { SIZE } from "../src/sim/grid.ts";

const bar = (x: number, z: number) => ({ x: x + 0.5, y: 4, z: z + 0.5 });

/** Runs for some seconds and returns the most light that each point of the map got on the way. */
function setUp() {
  const shared = createUniforms();
  shared.uNight.value = 1;
  const light = new CrewLight(shared);
  const run = (seconds: number) => {
    const most = new Uint8Array(SIZE * SIZE * 4);
    for (let i = 0; i < seconds * 30; i++) {
      shared.uTime.value += 1 / 30;
      light.update(1 / 30, 0, 50);
      const data = shared.tCrew.value.image.data as Uint8ClampedArray;
      most.forEach((m, t) => {
        most[t] = Math.max(m, data[t * 4 + 3]);
      });
    }
    return (x: number, z: number) => most[Math.floor(x * 2) + Math.floor(z * 2) * SIZE * 2];
  };
  return { shared, light, run };
}

test("the beam of a crew reaches all sides, but not what lies behind the first building", () => {
  const { light, run } = setUp();
  light.place([bar(50, 50)], (tile) => (tile === 52 + 50 * SIZE ? 6 : 0));
  const at = run(3);
  expect(at(48, 50.5)).toBeGreaterThan(40);
  expect(at(52.2, 50.5)).toBeGreaterThan(40);
  expect(at(53.7, 50.5)).toBeLessThan(5);
  expect(at(47.2, 50.5)).toBeGreaterThan(20);
  expect(at(56, 50.5)).toBe(0);
});

test("the light eases in and out, and leaves nothing behind", () => {
  const { shared, light, run } = setUp();
  light.place([bar(50, 50)], () => 0);
  const first = run(1 / 30)(49.2, 50.5);
  expect(first).toBeLessThan(0.4 * run(3)(49.2, 50.5));
  light.place([], () => 0);
  run(4);
  expect(shared.uCrew.value).toBe(0);
  expect((shared.tCrew.value.image.data as Uint8ClampedArray).every((v, i) => i % 4 !== 3 || v === 0)).toBe(true);
});

test("data overlays hide the light at once and bring it back", () => {
  const { shared, light, run } = setUp();
  light.place([bar(0, SIZE - 1)], () => 0);
  run(1);
  expect(shared.uCrew.value).toBeGreaterThan(0);
  shared.uFlatten.value = 0.5;
  run(1 / 30);
  expect(shared.uCrew.value).toBe(0);
  expect(light.glow.geometry.drawRange.count).toBe(0);
  shared.uFlatten.value = 0;
  run(1 / 30);
  expect(shared.uCrew.value).toBeGreaterThan(0);
  // A crew that leaves meanwhile is forgotten.
  shared.uFlatten.value = 1;
  light.place([], () => 0);
  run(4);
  shared.uFlatten.value = 0;
  run(1 / 30);
  expect(shared.uCrew.value).toBe(0);
});

test("the height of a parked crew stays the same while its beam turns", () => {
  const { shared, light, run } = setUp();
  light.place([{ x: 50.769, y: 9 * 0.42 + 0.37, z: 50.5 }], () => 0);
  const data = shared.tCrew.value.image.data as Uint8ClampedArray;
  const seen = new Set<number>();
  for (let i = 0; i < 180; i++) {
    run(1 / 30);
    seen.add(data[(103 + 101 * SIZE * 2) * 4 + 2]);
  }
  expect(seen.size).toBe(1);
});
