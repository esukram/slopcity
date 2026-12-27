import { expect, test } from "bun:test";
import { findCourses } from "../src/render/streams.ts";
import { generateLand } from "../src/sim/generator.ts";
import { SEA_LEVEL, SIZE, tileAt } from "../src/sim/grid.ts";
import { surfaceHeight } from "../src/sim/terrain.ts";

const covered = (courses: ReturnType<typeof findCourses>): number => courses.reduce((n, c) => n + c.stream, 0);

test("generated rivers cover all their tiles once and reach the sea or another river", () => {
  for (const seed of [4, 9, 21, 77]) {
    const { height, stream } = generateLand({ seed, hills: 0.8, water: 0.5, trees: 0 });
    const courses = findCourses(height, stream);
    expect(covered(courses)).toBe(stream.reduce((n, s) => n + s, 0));
    for (const { points, joins } of courses) {
      const [x, y] = points[points.length - 1];
      if (!joins) expect(surfaceHeight(height, x, y)).toBeLessThan(SEA_LEVEL);
    }
  }
});

test("loops and ponds drawn by the player end somewhere", () => {
  const height = new Uint8Array(129 * 129).fill(12);
  const stream = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < 6; i++)
    for (const [x, y] of [
      [40 + i, 40],
      [40 + i, 45],
      [40, 40 + i],
      [45, 40 + i],
    ])
      stream[tileAt(x, y)] = 1;
  stream[tileAt(80, 80)] = 1;
  const courses = findCourses(height, stream);
  expect(covered(courses)).toBe(21);
  for (const { points } of courses) expect(points.length).toBeGreaterThan(1);
});
