import { CATALOGUE, DEPARTMENTS } from "./catalogue.ts";
import {
  activeBuildings,
  BRIDGE,
  type City,
  DAYS_PER_YEAR,
  emptyLedger,
  HIGHWAY,
  kindOf,
  type Ledger,
  type LedgerKey,
  Phase,
  PIPE,
  type Policy,
  RAIL,
  ROAD,
  SUBWAY,
  yearOf,
} from "./city.ts";
import type { Emit } from "./events.ts";
import { TILES, tileAt } from "./grid.ts";
import { ORDINANCES, ordinanceCost } from "./ordinances.ts";

const cents = (n: number): number => Math.round(n * 100) / 100;

/** Yearly upkeep of all networks at full funding. */
export function streetCosts(c: City): number {
  let sum = 0;
  for (let t = 0; t < TILES; t++) {
    const s = c.surface[t];
    const u = c.under[t];
    if (!s && !u) continue;
    const factor = s & BRIDGE ? 3 : 1;
    if (s & ROAD) sum += 0.5 * factor;
    if (s & RAIL) sum += 0.8 * factor;
    if (s & HIGHWAY) sum += 2 * factor;
    if (u & SUBWAY) sum += 1.5;
    if (u & PIPE) sum += 0.1;
  }
  return sum;
}

/** Income (positive) and expenses (negative) for a whole year. The forecast uses what the player has planned. */
export function yearlyBudget(c: City, policy: Policy = c.planned): Ledger {
  const l = emptyLedger();
  for (const b of activeBuildings(c)) {
    const type = kindOf(b);
    if (type.zone || type.group === "arcology") {
      const factor = 0.6 + c.landValue[tileAt(b.x, b.y)] / 255;
      const base = b.occupancy * 6.5 * factor;
      if (type.zone === 2) l.taxC += (base * policy.tax[1]) / 100;
      else if (type.zone === 3) l.taxI += (base * policy.tax[2]) / 100;
      else l.taxR += (base * policy.tax[0]) / 100;
    }
    if (type.department && b.phase === Phase.active)
      l[type.department] -= (type.upkeep * policy.funding[type.department]) / 100;
  }
  l.streets = -(streetCosts(c) * policy.funding.streets) / 100;
  for (const o of ORDINANCES) if (policy.ordinances.includes(o.key)) l.ordinances -= ordinanceCost(c, o);
  for (const bond of c.bonds) l.bonds -= (bond.principal * bond.rate) / 100;
  return l;
}

export const total = (l: Ledger): number => Object.values(l).reduce((a, b) => a + b, 0);

export function bookMonth(c: City, emit: Emit): void {
  const year = yearlyBudget(c, c.policy);
  for (const key of Object.keys(year) as LedgerKey[]) {
    const amount = cents(year[key] / 12);
    c.ledger[key] = cents(c.ledger[key] + amount);
    c.funds = cents(c.funds + amount);
  }
  if (c.funds < 0) {
    c.broke++;
    if (c.broke === 1 || c.broke % 6 === 0) emit({ type: "broke", months: c.broke });
  } else c.broke = 0;
  c.policy = structuredClone(c.planned);
  emit({ type: "monthEnded" });
}

export function closeYear(c: City, emit: Emit): void {
  const year = c.startYear + Math.round(c.day / DAYS_PER_YEAR) - 1;
  c.lastLedger = c.ledger;
  c.ledger = emptyLedger();
  c.externalJobs *= 1.04;
  const s = c.stats;
  c.history.push({
    year,
    people: s.people,
    jobsC: s.jobsC,
    jobsI: s.jobsI,
    funds: c.funds,
    pollution: s.pollution,
    crime: s.crime,
    landValue: s.landValue,
    traffic: s.traffic,
    education: c.education,
    health: c.health,
  });
  emit({ type: "yearEnded", year });
  for (const t of CATALOGUE)
    if (t.from === yearOf(c) && t.from > c.startYear) emit({ type: "available", name: t.name, year: t.from });
}

export function checkMilestones(c: City, emit: Emit): void {
  for (const t of CATALOGUE) {
    if (t.unlock === undefined || c.stats.people < t.unlock || c.rewardsAnnounced.includes(t.key)) continue;
    c.rewardsAnnounced.push(t.key);
    emit({ type: "milestone", key: t.key, name: t.name, population: t.unlock });
  }
}

export { DEPARTMENTS };
