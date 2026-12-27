import { type City, createCity } from "../src/sim/city.ts";
import { apply, type Command, type Plan, plan } from "../src/sim/commands.ts";
import { VSIZE, vertexAt } from "../src/sim/grid.ts";

export const ignore = () => {};

/** A flat, empty, founded city. `shape` may raise single vertices before the start. */
export function flatCity(level = 10, shape?: (x: number, y: number) => number): City {
  const height = new Uint8Array(VSIZE * VSIZE).fill(level);
  if (shape) for (let y = 0; y < VSIZE; y++) for (let x = 0; x < VSIZE; x++) height[vertexAt(x, y)] = shape(x, y);
  const c = createCity(
    { name: "Test", difficulty: "easy", startYear: 1950, seed: 1 },
    { height, trees: new Uint8Array(128 * 128), stream: new Uint8Array(128 * 128) },
  );
  c.founded = true;
  c.funds = 1e6;
  c.disasters = false;
  return c;
}

export function must(c: City, cmd: Command): Plan {
  const p = apply(c, cmd, ignore);
  if (!p.ok) throw new Error(`${JSON.stringify(cmd)}: ${p.reason}`);
  return p;
}

export const line = (
  net: "road" | "rail" | "highway" | "line" | "pipe" | "subway",
  ax: number,
  ay: number,
  bx: number,
  by: number,
): Command => ({
  type: "line",
  net,
  ax,
  ay,
  bx,
  by,
});

export const reasonFor = (c: City, cmd: Command): string => plan(c, cmd).reason ?? "ok";
