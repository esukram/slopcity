import { expect, test } from "bun:test";
import { modelFor, shapeOf } from "../src/models/catalogue.ts";
import { civic } from "../src/models/civic.ts";
import { Facade } from "../src/models/kit.ts";
import { structures } from "../src/models/structures.ts";
import { bytesOf, createTileTextures, shadeCanopy } from "../src/render/tile-textures.ts";
import { CATALOGUE } from "../src/sim/catalogue.ts";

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
      expect(triangles, `${type.key}:${v} triangles`).toBeLessThanOrEqual(type.zone ? (type.dense ? 600 : 150) : 1500);
      if (type.powerOut) {
        const wall = main.getAttribute("wall");
        const lamp = Array.from({ length: wall.count }, (_, i) => wall.getZ(i)).includes(Facade.lamp);
        expect(lamp, `${type.key}:${v} lamp`).toBe(true);
      }
    }
  }
});

test("distant trees retain tinted foliage and a trunk within the 24-triangle budget", () => {
  for (const kind of [0, 1, 2]) {
    const { main, props } = modelFor(`tree:${kind}`);
    const wall = main.getAttribute("wall");
    expect(wall.count / 3).toBeLessThanOrEqual(24);
    const leaves = Array.from({ length: wall.count }, (_, i) => wall.getZ(i) === Facade.foliage && wall.getW(i) === 1);
    expect(leaves).toContain(true);
    expect(leaves).toContain(false);
    expect(props).not.toBeNull();
  }
});

test("overlapping crowns darken the ground without wrapping across map edges", () => {
  const { canopy } = createTileTextures();
  const data = bytesOf(canopy);
  shadeCanopy(canopy, 0.25, 0.25, 1);
  const edge = data[0];
  expect(edge).toBeGreaterThan(0);
  shadeCanopy(canopy, 0.25, 0.25, 1);
  expect(data[0]).toBeGreaterThan(edge);
  expect(data[canopy.image.width - 1]).toBe(0);
  expect(data.at(-1)).toBe(0);
});

test("both power lines droop between level attachment points a tile apart", () => {
  const points = modelFor("wire").main.getAttribute("position");
  for (const side of [-1, 1]) {
    const heights = (x: number) =>
      Array.from({ length: points.count }, (_, i) => i)
        .filter((i) => points.getX(i) === x && Math.sign(points.getZ(i)) === side)
        .map((i) => points.getY(i));
    const start = heights(0);
    expect(start.length).toBeGreaterThan(0);
    expect(Math.max(...start)).toEqual(Math.max(...heights(1)));
    const middle = heights(0.5);
    expect(middle.length).toBeGreaterThan(0);
    expect(Math.max(...middle)).toBeLessThan(Math.min(...start));
  }
});

test("no structure hides a building of the same name", () => {
  expect(Object.keys(structures).filter((key) => key in civic)).toEqual([]);
});

test("a power plant fire starts on the main roof, below the stacks", () => {
  const { roof, height } = modelFor("coal");
  expect(roof.y).toBeLessThan(height);
  expect(roof.x).toBeLessThan(0);
  expect(roof.z).toBeLessThan(0);
  expect(roof.radius).toBeGreaterThan(0.5);
});
