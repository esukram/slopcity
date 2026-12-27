import { bookMonth, checkMilestones, closeYear } from "./budget.ts";
import { activeBuildings, type City, DAYS_PER_YEAR, dayOfMonth, kindOf, removeBuilding } from "./city.ts";
import { emergencyTick, rollDisaster } from "./disasters.ts";
import type { Emit } from "./events.ts";
import { updateCoverage, updateCrime, updateLandValue, updatePollution, updateWellbeing } from "./fields.ts";
import {
  census,
  construct,
  decline,
  finishConstruction,
  jobsOutside,
  moveIn,
  regrow,
  updateDemand,
  upgrade,
} from "./growth.ts";
import { distribute } from "./supply.ts";
import { runTraffic } from "./traffic.ts";

/** Advances one day, or one emergency tick while a disaster is active. */
export function step(c: City, emit: Emit): void {
  c.steps++;
  if (c.emergency) {
    emergencyTick(c, emit);
    return;
  }
  c.day++;
  finishConstruction(c, emit);
  updateSupply(c, emit);
  monthlyPhase(c, dayOfMonth(c), emit);
}

/** Each phase starts and ends on its own day, so a save on any day is complete. */
function monthlyPhase(c: City, day: number, emit: Emit): void {
  switch (day) {
    case 1:
      census(c);
      break;
    case 2:
      runTraffic(c, jobsOutside(c));
      break;
    case 3:
      updateCoverage(c);
      break;
    case 4:
      updatePollution(c);
      break;
    case 5:
      updateCrime(c);
      break;
    case 6:
      updateLandValue(c);
      break;
    case 7:
      updateWellbeing(c);
      updateDemand(c);
      break;
    case 8:
    case 9:
    case 10:
      moveIn(c, day - 7);
      break;
    case 11:
    case 12:
    case 13:
      construct(c, day - 10, emit);
      break;
    case 14:
    case 15:
    case 16:
      upgrade(c, day - 13, emit);
      break;
    case 17:
      decline(c, emit);
      break;
    case 18:
      census(c);
      checkMilestones(c, emit);
      break;
    case 19:
    case 20:
    case 21:
      construct(c, day - 18, emit);
      break;
    case 22:
      agePlants(c, emit);
      break;
    case 23:
      regrow(c);
      break;
    case 24:
      rollDisaster(c, emit);
      break;
    case 0:
      bookMonth(c, emit);
      if (c.day % DAYS_PER_YEAR === 0) closeYear(c, emit);
      break;
  }
}

export function updateSupply(c: City, emit: Emit): void {
  const power = distribute(c, "power");
  const water = distribute(c, "water");
  c.stats.powerSupply = power.supply;
  c.stats.powerDemand = power.demand;
  c.stats.waterSupply = water.supply;
  c.stats.waterDemand = water.demand;
  c.stats.offGrid = power.offGrid.length;
  const unlit = [...power.cutOff, ...power.offGrid];
  const dark = unlit.length > 0;
  if (dark && !c.alerts.dark) emit({ type: "blackout", x: unlit[0].x, y: unlit[0].y, buildings: unlit.length });
  if (!dark && c.alerts.dark) emit({ type: "powerRestored" });
  c.alerts.dark = dark;
  const tight = power.supply > 0 && power.demand > power.supply * 0.85;
  if (tight && !c.alerts.tight && !dark) emit({ type: "powerTight" });
  c.alerts.tight = tight;
  const dry = water.cutOff.length + water.offGrid.length > 0;
  if (dry && !c.alerts.dry) emit({ type: "waterShort" });
  c.alerts.dry = dry;
}

/** Warns five years before a plant reaches the end of its life, then retires it. */
function agePlants(c: City, emit: Emit): void {
  for (const b of [...activeBuildings(c)]) {
    const type = kindOf(b);
    if (type.life === 0) continue;
    const months = Math.floor((c.day - b.built) / 25);
    const left = type.life * 12 - months;
    if (left <= 0) {
      removeBuilding(c, b, true);
      emit({ type: "plantRetired", name: type.name, x: b.x, y: b.y });
    } else if (left === 60 || left === 24 || left === 6) {
      emit({ type: "plantAgeing", name: type.name, x: b.x, y: b.y, yearsLeft: Math.ceil(left / 12) });
    }
  }
}
