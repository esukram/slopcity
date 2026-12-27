import { dayOfMonth } from "../src/sim/city.ts";
import { step } from "../src/sim/step.ts";
import { Mayor } from "../test/mayor.ts";

/** Prints the slowest simulation days of the month for a grown city. */
const mayor = new Mayor(5);
mayor.play(Number(process.argv[2] ?? 30));
const worst = new Map<number, number>();
for (let i = 0; i < 100; i++) {
  const t = performance.now();
  step(mayor.city, () => {});
  const ms = performance.now() - t;
  const d = dayOfMonth(mayor.city);
  worst.set(d, Math.max(worst.get(d) ?? 0, ms));
}
console.log(`people ${mayor.city.stats.people}`);
for (const [d, ms] of [...worst].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`day ${d}: ${ms.toFixed(1)} ms`);
