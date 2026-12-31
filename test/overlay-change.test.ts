import { expect, test } from "bun:test";
import { Glide } from "../src/render/glide.ts";
import { keepColours } from "../src/render/overlays.ts";

const run = (g: Glide, target: number, seconds: number, rate = 60): number[] =>
  Array.from({ length: Math.round(seconds * rate) }, () => g.towards(target, 1 / rate));

test("a change can be read after a quarter of a second and really arrives", () => {
  const way = run(new Glide({ value: 0 }), 1, 0.7);
  expect(way[14]).toBeGreaterThan(0.89);
  expect(way.at(-1)).toBe(1);
  expect(way.every((v, i) => i === 0 || v >= way[i - 1])).toBe(true);
  expect(run(new Glide({ value: 1 }), 0, 0.7).at(-1)).toBe(0);
});

test("a change goes the same way at every frame rate", () => {
  const at = (rate: number) => run(new Glide({ value: 0 }), 1, 0.2, rate).at(-1);
  expect(at(20)).toBeCloseTo(at(200)!, 9);
});

test("a change turns around on the way without a jump and stays within its bounds", () => {
  const g = new Glide({ value: 0 });
  let last = 0;
  for (let i = 0; i < 40; i++) {
    for (const v of run(g, i % 2 ? 0 : 1, 0.05 + 0.01 * (i % 7))) {
      expect(Math.abs(v - last)).toBeLessThan(0.12);
      expect(v).toBeWithin(0, 1 + 1e-9);
      last = v;
    }
  }
});

test("a new overlay starts from the colours on screen, also in the middle of a change", () => {
  const before = Float32Array.from([0, 0, 0, 0, 0.4, 0.4, 0.4, 0.8]);
  // The highest value of one overlay, the lowest of another, and a tile without data.
  const power = Uint8Array.from([255, 2, 0, 0, 0, 0, 0, 0]);
  const cover = Uint8Array.from([0, 3, 0, 0, 0, 0, 0, 0]);
  keepColours(before, power, 0.5);
  expect(before[1]).toBeCloseTo(0.5 * 0.52 * 0.78, 5);
  expect(before[3]).toBeCloseTo(0.5 * 0.78, 5);
  keepColours(before, cover, 0.25);
  expect(before[1]).toBeCloseTo((0.75 * 0.5 * 0.52 + 0.25 * 0.2) * 0.78, 5);
  // Half and then a quarter of the way back to plain ground.
  expect(before[7]).toBeCloseTo(0.8 * 0.5 * 0.75, 5);
});
