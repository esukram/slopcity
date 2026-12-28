import type { OverlayKey } from "../render/overlays.ts";
import { total, yearlyBudget } from "../sim/budget.ts";
import { activeBuildings, type City, kindOf, Phase } from "../sim/city.ts";
import { gaps } from "../sim/growth.ts";
import { busiest, loadOf, surveyPower, TIGHT } from "../sim/supply.ts";
import { count, megawatts, money, percent } from "./dom.ts";

export interface Advice {
  who: string;
  role: string;
  /** 0 fine, 1 worth a look, 2 urgent. */
  level: 0 | 1 | 2;
  text: string;
  overlay?: OverlayKey;
}

/** One statement per advisor, derived from the actual state of the city. */
export function advise(c: City): Advice[] {
  return [treasurer(c), utilities(c), transport(c), safety(c), planner(c), welfare(c)].sort(
    (a, b) => b.level - a.level,
  );
}

function treasurer(c: City): Advice {
  const base = { who: "Hedda Pfennig", role: "Treasurer" };
  const net = total(yearlyBudget(c));
  if (c.funds < 0)
    return {
      ...base,
      level: 2,
      text: "We are in debt. Raise taxes, cut funding or take out a bond. I have stopped buying biscuits.",
    };
  if (net < 0 && c.funds < -net * 2)
    return {
      ...base,
      level: 2,
      text: `We lose ${money(-net)} a year and have ${money(c.funds)}. That is not a plan, that is a countdown.`,
    };
  if (net < 0)
    return {
      ...base,
      level: 1,
      text: `We spend ${money(-net)} more than we earn each year. The reserves can take it for a while.`,
    };
  if (Math.max(...c.planned.tax) > 9)
    return {
      ...base,
      level: 1,
      text: `A tax rate of ${Math.max(...c.planned.tax)}% drives people away. Above 9% I start getting letters.`,
    };
  if (c.funds > 60000)
    return { ...base, level: 1, text: `${money(c.funds)} is resting in the vault. Money likes to work.` };
  return { ...base, level: 0, text: `We earn ${money(net)} a year. I am almost smiling.` };
}

function utilities(c: City): Advice {
  const base = { who: "Bruno Kabel", role: "Utilities" };
  const { waterSupply, waterDemand } = c.stats;
  const { grids } = surveyPower(c);
  if (grids.length === 0 && c.stats.people + c.day > 0)
    return {
      ...base,
      level: 2,
      text: "There is no power plant on the grid. Nothing grows in the dark.",
      overlay: "power",
    };
  if (c.stats.offGrid > 0)
    return {
      ...base,
      level: 2,
      text: `${count(c.stats.offGrid)} ${c.stats.offGrid === 1 ? "building has" : "buildings have"} no connection to a power plant. Somebody cut the wrong wire.`,
      overlay: "power",
    };
  const short = busiest(grids.filter((g) => g.short));
  if (short)
    return {
      ...base,
      level: 2,
      text: `${grids.length > 1 ? "One of our grids" : "The grid"} needs ${megawatts(short.demand)} and has ${megawatts(short.supply)}. The far end sits in the dark.`,
      overlay: "power",
    };
  if (c.alerts.dry)
    return {
      ...base,
      level: 2,
      text: "Some dense buildings get no water. Check the pipes and the pumps before the tenants leave.",
      overlay: "water",
    };
  const top = busiest(grids);
  if (top && loadOf(top) > TIGHT)
    return {
      ...base,
      level: 1,
      text: `${percent(loadOf(top))} of ${grids.length > 1 ? "the electricity on one of our grids" : "our electricity"} is in use. Order the next plant before the lights do.`,
      overlay: "power",
    };
  const old = [...activeBuildings(c)].find((b) => kindOf(b).life > 0 && c.day - b.built > (kindOf(b).life - 5) * 300);
  if (old)
    return {
      ...base,
      level: 1,
      text: `Our ${kindOf(old).name.toLowerCase()} is nearly at the end of its life. Plan a replacement.`,
      overlay: "power",
    };
  if (waterSupply === 0 && c.stats.people > 400)
    return {
      ...base,
      level: 1,
      text: "Dense zones need water. Put a pump at the shore, give it power and lay pipes.",
      overlay: "water",
    };
  if (waterDemand > waterSupply * 0.85 && waterSupply > 0)
    return { ...base, level: 1, text: "Water is getting tight. One more pump would calm me down.", overlay: "water" };
  return { ...base, level: 0, text: "Everything hums. That is the good kind of hum." };
}

function transport(c: City): Advice {
  const base = { who: "Trudi Gleis", role: "Transport" };
  let stranded = 0;
  let far = 0;
  let homes = 0;
  for (const b of activeBuildings(c)) {
    if (kindOf(b).zone !== 1 || b.occupancy === 0) continue;
    homes++;
    if (b.problem === 1) stranded++;
    if (b.problem === 2) far++;
  }
  if (homes && stranded > homes * 0.05)
    return {
      ...base,
      level: 2,
      text: "Some homes have no road within reach. People do not commute by wishing.",
      overlay: "traffic",
    };
  if (homes && far > homes * 0.1)
    return {
      ...base,
      level: 1,
      text: "For many people the way to work is too long. Bring jobs closer or build something faster.",
      overlay: "traffic",
    };
  if (c.stats.traffic > 0.45)
    return {
      ...base,
      level: 1,
      text: "The main roads are crawling. A parallel road, a bus depot or a railway would help.",
      overlay: "traffic",
    };
  if (c.stats.links === 0 && c.stats.people > 800)
    return { ...base, level: 1, text: "Take a road to the edge of the map. Neighbours bring trade." };
  return { ...base, level: 0, text: "Traffic flows. I have nothing to do but polish the signals.", overlay: "traffic" };
}

function safety(c: City): Advice {
  const base = { who: "Konrad Wacht", role: "Safety" };
  if (c.emergency) return { ...base, level: 2, text: "We have an emergency! Send the crews to where it burns." };
  const has = (key: string) => [...activeBuildings(c)].some((b) => kindOf(b).key === key);
  if (c.stats.crime > 0.3)
    return {
      ...base,
      level: 2,
      text: `Crime is at ${percent(c.stats.crime)}. My officers cannot be everywhere, because there are too few of them.`,
      overlay: "crime",
    };
  if (!has("fire") && c.stats.people > 1200)
    return { ...base, level: 1, text: "We have no fire station. At present the plan is a bucket.", overlay: "fire" };
  if (!has("police") && c.stats.people > 900)
    return {
      ...base,
      level: 1,
      text: "There is no police station yet. The honour system has its limits.",
      overlay: "police",
    };
  return { ...base, level: 0, text: "Quiet streets. Suspiciously quiet, but I will take it.", overlay: "crime" };
}

function planner(c: City): Advice {
  const base = { who: "Lina Linde", role: "City planning" };
  const names = ["homes", "shops", "industry"];
  const gap = gaps(c);
  let most = 0;
  for (let i = 1; i < 3; i++) if (c.demand[i] > c.demand[most]) most = i;
  const free = [0, 0, 0];
  for (let t = 0; t < c.zone.length; t++) if (c.zone[t] && !c.building[t]) free[(c.zone[t] - 1) % 3]++;
  if (c.demand[most] > 0.1 && free[most] < 8 && gap[most] > 0)
    return { ...base, level: 1, text: `People ask for ${names[most]}, and there is hardly any land zoned for it.` };
  const left = [...activeBuildings(c)].filter((b) => b.phase === Phase.abandoned).length;
  if (left > 4)
    return {
      ...base,
      level: 1,
      text: `${count(left)} buildings stand empty. Find out what drove the tenants away.`,
      overlay: "landValue",
    };
  if (c.stats.pollution > 0.2)
    return {
      ...base,
      level: 1,
      text: "The air is thick. Move industry away from homes, or plant trees between them.",
      overlay: "pollution",
    };
  return {
    ...base,
    level: 0,
    text: "Land value follows water, hills, trees and quiet. We have a nice city here.",
    overlay: "landValue",
  };
}

function welfare(c: City): Advice {
  const base = { who: "Dr. Emil Sorge", role: "Health and schools" };
  if (c.stats.people < 1000)
    return { ...base, level: 0, text: "We are still small. Everybody knows the doctor, and the doctor is me." };
  if (c.education < 0.25)
    return {
      ...base,
      level: 1,
      text: `Education stands at ${percent(c.education)}. Schools attract better jobs in the long run.`,
      overlay: "education",
    };
  if (c.health < 0.4)
    return {
      ...base,
      level: 1,
      text: `Public health is at ${percent(c.health)}. A hospital would do us good.`,
      overlay: "health",
    };
  return {
    ...base,
    level: 0,
    text: `Health ${percent(c.health)}, education ${percent(c.education)}. Keep the funding up and nobody gets hurt.`,
    overlay: "health",
  };
}
