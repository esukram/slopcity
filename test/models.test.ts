import { expect, test } from "bun:test";
import { modelFor, shapeOf } from "../src/models/catalogue.ts";
import { civic } from "../src/models/civic.ts";
import { structures } from "../src/models/structures.ts";
import { CATALOGUE } from "../src/sim/catalogue.ts";

const LIMIT: Record<string, number> = { RL: 150, CL: 220, IL: 220 };

test("every building has a model that fits its footprint and the triangle budget", () => {
  for (const type of CATALOGUE) {
    const variants = type.zone ? [...new Set(Array.from({ length: 12 }, (_, v) => shapeOf(type.key, v)))] : [0, 1];
    for (const v of variants) {
      const { main } = modelFor(`${type.key}:${v}`);
      main.computeBoundingBox();
      const box = main.boundingBox!;
      const reach = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
      expect(reach, `${type.key}:${v} footprint`).toBeLessThanOrEqual(type.size / 2 + 0.01);
      const triangles = main.getAttribute("position").count / 3;
      expect(triangles, `${type.key}:${v} triangles`).toBeLessThanOrEqual(type.zone ? (LIMIT[type.key] ?? 600) : 1500);
    }
  }
});

test("no structure hides a building of the same name", () => {
  expect(Object.keys(structures).filter((key) => key in civic)).toEqual([]);
});
