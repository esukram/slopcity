import { total, yearlyBudget } from "../src/sim/budget.ts";
import { type City, yearOf } from "../src/sim/city.ts";
import { Mayor } from "../test/mayor.ts";

/** Usage: bun scripts/playtest.ts [years] [tax]. Prints one line per year of the scripted city. */
const years = Number(process.argv[2] ?? 30);
const tax = Number(process.argv[3] ?? 7);
const mayor = new Mayor(5, { tax });
const pct = (n: number) => `${Math.round(n * 100)}`.padStart(3);
console.log(
  "year people jobsC jobsI  funds  net  dR    dC    dI   poll crime lv traf edu  MW        water     bldg aband ms/day",
);
let mark = performance.now();
let markDay = 0;
mayor.play(years, (c: City) => {
  const now = performance.now();
  const s = c.stats;
  const year = yearOf(c) - c.startYear;
  if (year > 12 && year % 5 !== 0) return;
  const all = c.buildings.filter((b) => b !== null);
  const net = Math.round(total(yearlyBudget(c)));
  console.log(
    `${String(year).padStart(3)} ${String(s.people).padStart(6)} ${String(s.jobsC).padStart(5)} ${String(s.jobsI).padStart(5)} ${String(Math.round(c.funds)).padStart(6)} ${String(net).padStart(5)} ` +
      `${c.demand.map((d) => d.toFixed(2).padStart(5)).join(" ")} ${pct(s.pollution)} ${pct(s.crime)} ${pct(s.landValue)} ${pct(s.traffic)} ${pct(c.education)} ` +
      `${s.powerDemand.toFixed(0)}/${s.powerSupply.toFixed(0)} ${s.waterDemand.toFixed(0)}/${s.waterSupply.toFixed(0)} ${all.length} ${all.filter((b) => b.phase === 2).length} ${((now - mark) / (c.day - markDay)).toFixed(2)}`,
  );
  mark = performance.now();
  markDay = c.day;
});
const counts = new Map<string, number>();
for (const e of mayor.events) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
console.log([...counts].map(([k, n]) => `${k}:${n}`).join("  "));
