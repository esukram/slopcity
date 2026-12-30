import { expect, test } from "bun:test";
import { Vector3 } from "three";
import { WATER_Y } from "../src/render/constants.ts";
import { Pieces } from "../src/render/pieces.ts";

const tower = { x: 0, y: 0, z: 0, turn: 0, tint: [1, 1, 1], seed: 0, powered: 1, abandoned: 0, occupancy: 1 } as const;
/** Lets pieces break off a tower of three by three tiles. */
function shatter(floor: (x: number, z: number) => number) {
  const pieces = new Pieces(floor);
  for (let i = 0; i < 4000; i++) pieces.breakOff(5, "C3:0", tower, true, new Vector3(0.5, 0, 0), () => {});
  expect(pieces.live.length).toBeGreaterThan(50);
  return pieces.live;
}

test("pieces of a building come to rest on the ground, also on a slope", () => {
  const slope = (x: number) => 0.42 * x - 3;
  for (const { path, times, size } of shatter(slope)) {
    const above = path[3].y - slope(path[3].x);
    expect(above).toBeGreaterThan(0);
    expect(above).toBeLessThan(size.x);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[3] - times[0]).toBeLessThan(4);
  }
});

test("pieces never fly into the buildings next door", () => {
  const isFree = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < 1.6;
  for (const { path } of shatter((x, z) => (isFree(x, z) ? 0 : Number.NaN)))
    for (const { x, z } of path) expect(isFree(x, z)).toBe(true);
});

test("pieces that fall into water sink at once", () => {
  for (const { times, sinksAt } of shatter(() => WATER_Y)) expect(sinksAt).toBe(times[3]);
});
