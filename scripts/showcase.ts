import { gzipSync } from "node:zlib";
import { CATALOGUE } from "../src/sim/catalogue.ts";
import { createCity } from "../src/sim/city.ts";
import { apply, COST, type Command, plan } from "../src/sim/commands.ts";
import { generateLand } from "../src/sim/generator.ts";
import { SIZE } from "../src/sim/grid.ts";
import { serialise } from "../src/sim/save.ts";
import { step } from "../src/sim/step.ts";

/**
 * Usage: bun scripts/showcase.ts out.slopcity [seed]. Builds a city file that contains every building
 * and every kind of structure, and prints where they are.
 */
const [out = "shots/showcase.slopcity", seed = "4"] = process.argv.slice(2);
const c = createCity(
  { name: "Musterstadt", difficulty: "easy", startYear: 2050, seed: 1 },
  generateLand({ seed: Number(seed), hills: 0.75, water: 0.45, trees: 0.5 }),
);
c.rewardsAnnounced = CATALOGUE.filter((t) => t.unlock).map((t) => t.key);
c.disasters = false;
const where: Record<string, string> = {};
const run = (cmd: Command) => {
  const p = apply(c, cmd, () => {});
  if (!p.ok) console.log(`refused: ${JSON.stringify(cmd)}: ${p.reason}`);
  return p.ok;
};
run({ type: "level", ax: 36, ay: 40, bx: 92, by: 84 });
run({ type: "found" });
c.funds = 5e6;

/** First place where a command is possible. */
function find(
  name: string,
  make: (x: number, y: number) => Command,
  accept: (tiles: number, cost: number) => boolean = () => true,
): boolean {
  for (let y = 2; y < SIZE - 14; y++) {
    for (let x = 2; x < SIZE - 14; x++) {
      const cmd = make(x, y);
      const p = plan(c, cmd);
      if (!p.ok || !accept(p.tiles.length, p.cost)) continue;
      where[name] = `${x},${y}`;
      return run(cmd);
    }
  }
  console.log(`no site for ${name}`);
  return false;
}

// All placeable buildings in rows on the plain.
let x = 38;
let y = 42;
let row = 0;
for (const t of CATALOGUE.filter((b) => !b.zone && b.siting === "level" && b.key !== "metro").sort(
  (a, b) => b.size - a.size,
)) {
  if (x + t.size > 90) {
    x = 38;
    y += row + 1;
    row = 0;
  }
  run({ type: "place", key: t.key, x, y });
  where[t.key] = `${x},${y}`;
  x += t.size + 1;
  row = Math.max(row, t.size);
}
y += row + 1;
const line = (
  net: "road" | "rail" | "highway" | "line" | "pipe" | "subway",
  ax: number,
  ay: number,
  bx: number,
  by: number,
) => run({ type: "line", net, ax, ay, bx, by });
where.networks = `60,${y + 4}`;
line("highway", 40, y + 3, 88, y + 3);
line("highway", 64, y + 3, 64, y + 9);
line("road", 40, y + 5, 88, y + 5);
line("road", 50, y, 50, y + 9);
line("road", 53, y + 4, 53, y + 5);
run({ type: "ramp", x: 53, y: y + 4 });
line("rail", 40, y + 7, 88, y + 7);
run({ type: "place", key: "station", x: 58, y: y + 8 });
line("subway", 42, y + 1, 70, y + 1);
line("subway", 56, y + 1, 56, y + 6);
run({ type: "place", key: "metro", x: 45, y: y + 1 });
line("pipe", 40, y + 2, 74, y + 2);
line("line", 38, y + 1, 38, y + 10);
line("line", 38, y + 10, 90, y + 10);
run({ type: "zone", zone: 1, ax: 66, ay: y + 8, bx: 71, by: y + 9 });
run({ type: "zone", zone: 6, ax: 73, ay: y + 8, bx: 80, by: y + 9 });
run({ type: "sign", x: 60, y: y + 3, text: "Ringautobahn" });

for (const net of ["road", "rail", "highway"] as const)
  find(
    `tunnel ${net}`,
    (tx, ty) => ({ type: "tunnel", net, x: tx, y: ty }),
    (n) => n >= 5,
  );
for (const net of ["road", "rail", "highway"] as const) {
  find(
    `bridge ${net}`,
    (bx, by) => ({ type: "line", net, ax: bx, ay: by, bx: bx + 10, by }),
    (_, cost) => cost > COST[net] * 32 && cost < COST[net] * 60,
  );
}
for (const key of ["hydro", "seaport", "marina"]) find(key, (px, py) => ({ type: "place", key, x: px, y: py }));
for (let i = 0; i < 150; i++) step(c, () => {});
console.log(JSON.stringify(where));
await Bun.write(out, gzipSync(serialise(c)));
