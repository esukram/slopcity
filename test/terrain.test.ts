import { describe, expect, test } from "bun:test";
import { generateLand } from "../src/sim/generator.ts";
import { clamp, SIZE, tileAt, vertexAt, xOf, yOf } from "../src/sim/grid.ts";
import { type Rng, random, randomInt } from "../src/sim/rng.ts";
import { corners, findBrokenTile, isWet, levelled, lowered, raised } from "../src/sim/terrain.ts";

const land = (seed: number) => generateLand({ seed, hills: 0.7, water: 0.5, trees: 0.5 });

describe("terrain rules", () => {
  test("hold for generated land", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const hills = (seed % 4) / 3;
      const { height } = generateLand({ seed, hills, water: (seed % 3) / 2, trees: 0.5 });
      expect(findBrokenTile(height)).toBe(-1);
    }
  });

  test("hold after 600 random edits, and each edit reaches its target", () => {
    const rng: Rng = { seed: 42 };
    let h: Uint8Array = land(3).height;
    for (let i = 0; i < 600; i++) {
      const x0 = randomInt(rng, SIZE);
      const y0 = randomInt(rng, SIZE);
      const r = {
        x0,
        y0,
        x1: clamp(x0 + randomInt(rng, 5), 0, SIZE - 1),
        y1: clamp(y0 + randomInt(rng, 5), 0, SIZE - 1),
      };
      const kind = random(rng);
      if (kind < 0.35) h = raised(h, r);
      else if (kind < 0.7) h = lowered(h, r);
      else {
        const target = h[vertexAt(x0, y0)];
        h = levelled(h, r, target);
        for (let y = r.y0; y <= r.y1; y++)
          for (let x = r.x0; x <= r.x1; x++) expect(corners(h, x, y)).toEqual([target, target, target, target]);
      }
      expect(findBrokenTile(h)).toBe(-1);
    }
  });

  test("raising is symmetric under a half turn", () => {
    const flat: Uint8Array = new Uint8Array((SIZE + 1) ** 2).fill(12);
    let a = flat;
    for (const [x, y] of [
      [60, 60],
      [61, 61],
      [63, 60],
    ] as const)
      a = raised(a, { x0: x, y0: y, x1: x, y1: y });
    let b = flat;
    const m = SIZE - 1;
    for (const [x, y] of [
      [60, 60],
      [61, 61],
      [63, 60],
    ] as const)
      b = raised(b, { x0: m - x, y0: m - y, x1: m - x, y1: m - y });
    expect(a).toEqual(b.slice().reverse());
  });
});

test("the generator is deterministic and rivers reach open water", () => {
  const a = land(9);
  const b = land(9);
  expect(a).toEqual(b);
  let streams = 0;
  for (let t = 0; t < a.stream.length; t++) {
    if (!a.stream[t]) continue;
    streams++;
    const x = xOf(t);
    const y = yOf(t);
    const next = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ].filter(([dx, dy]) => {
      const nx = x + dx;
      const ny = y + dy;
      return nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE && (a.stream[tileAt(nx, ny)] || isWet(a.height, nx, ny));
    });
    expect(next.length).toBeGreaterThan(0);
  }
  expect(streams).toBeGreaterThan(10);
});
