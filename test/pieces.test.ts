import { expect, test } from "bun:test";
import { Matrix4, Vector3 } from "three";
import { modelFor } from "../src/models/catalogue.ts";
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

test("pieces lie on the ground in the end, also on a slope", () => {
  const { position } = modelFor("piece").main.attributes;
  const slope = (x: number) => 0.42 * x - 3;
  for (const { path, flat, size } of shatter(slope)) {
    const place = new Matrix4().compose(path[3], flat, size);
    const corners = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(place),
    );
    const gap = Math.min(...corners.map((c) => c.y - slope(c.x)));
    expect(Math.abs(gap)).toBeLessThan(0.12 * size.x);
  }
});

test("pieces bounce, small bits more than slabs", () => {
  const hop = (isSlab: boolean) => {
    const all = shatter(() => 0).filter((p) => p.isSlab === isSlab);
    const long = all.filter((p) => p.times[2] - p.times[1] > 0.1);
    return long.length / all.length;
  };
  expect(hop(false)).toBeGreaterThan(0.9);
  expect(hop(true)).toBeGreaterThan(0.6);
});

test("pieces never fly over the buildings next door", () => {
  const isFree = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < 1.6;
  for (const { path } of shatter((x, z) => (isFree(x, z) ? 0 : Number.NaN)))
    for (const { x, z } of path) expect(isFree(x, z)).toBe(true);
});

test("pieces that fall into water sink at once", () => {
  for (const { times, sinksAt } of shatter(() => WATER_Y)) expect(sinksAt).toBe(times[3]);
});
