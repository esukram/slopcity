import type { Service } from "./catalogue.ts";
import { activeBuildings, type City, capacityOf, centreOf, footprintOf, kindOf, Phase } from "./city.ts";
import { clamp, SEA_LEVEL, SIZE, TILES, tileAt, xOf, yOf } from "./grid.ts";
import { has } from "./ordinances.ts";
import { highest, isWet } from "./terrain.ts";
import { CAPACITY } from "./traffic.ts";

const scratch = new Float32Array(TILES);

/** Box blur in both directions; two passes come close to a Gaussian. */
function blur(field: Float32Array, radius: number, passes = 2): void {
  const width = radius * 2 + 1;
  for (let p = 0; p < passes; p++) {
    for (const [step, line] of [
      [1, SIZE],
      [SIZE, 1],
    ]) {
      for (let l = 0; l < SIZE; l++) {
        const start = l * line;
        const at = (i: number) => field[start + clamp(i, 0, SIZE - 1) * step];
        let sum = 0;
        for (let i = -radius; i <= radius; i++) sum += at(i);
        for (let i = 0; i < SIZE; i++) {
          scratch[start + i * step] = sum / width;
          sum += at(i + radius + 1) - at(i - radius);
        }
      }
      field.set(scratch);
    }
  }
}

const store = (field: Float32Array, out: Uint8Array) => {
  for (let t = 0; t < TILES; t++) out[t] = Math.round(clamp(field[t], 0, 1) * 255);
};

export const COVER: Record<Service, "coverPolice" | "coverFire" | "coverHealth" | "coverEducation" | "coverLeisure"> = {
  police: "coverPolice",
  fire: "coverFire",
  health: "coverHealth",
  education: "coverEducation",
  leisure: "coverLeisure",
};

export function updateCoverage(c: City): void {
  const fields: Record<Service, Float32Array> = {
    police: new Float32Array(TILES),
    fire: new Float32Array(TILES),
    health: new Float32Array(TILES),
    education: new Float32Array(TILES),
    leisure: new Float32Array(TILES),
  };
  for (const b of activeBuildings(c)) {
    const type = kindOf(b);
    const service = type.service;
    if (!service || b.phase !== Phase.active) continue;
    const funding = type.department ? c.policy.funding[type.department] / 100 : 1;
    const strength = service.strength * funding * (type.powerUse === 0 || b.powered ? 1 : 0.25);
    const { x, y } = centreOf(b);
    const r = service.radius;
    const field = fields[service.kind];
    for (let ty = Math.max(0, Math.floor(y - r)); ty < Math.min(SIZE, y + r); ty++) {
      for (let tx = Math.max(0, Math.floor(x - r)); tx < Math.min(SIZE, x + r); tx++) {
        const d = Math.sqrt((tx + 0.5 - x) * (tx + 0.5 - x) + (ty + 0.5 - y) * (ty + 0.5 - y)) / r;
        if (d >= 1) continue;
        // Full effect in the inner half, then fading.
        field[tileAt(tx, ty)] += strength * Math.min(1, (1 - d) * 2);
      }
    }
  }
  if (has(c, "clinics")) for (let t = 0; t < TILES; t++) fields.health[t] += 0.2;
  if (has(c, "reading")) for (let t = 0; t < TILES; t++) fields.education[t] += 0.15;
  for (const [kind, field] of Object.entries(fields) as [Service, Float32Array][]) store(field, c[COVER[kind]]);
}

export function updatePollution(c: City): void {
  const f = new Float32Array(TILES);
  for (const b of activeBuildings(c)) {
    const type = kindOf(b);
    if (type.pollution === 0 || b.phase !== Phase.active) continue;
    const capacity = type.zone ? capacityOf(type) : 0;
    const activity = capacity > 0 ? b.occupancy / capacity : 1;
    for (const t of footprintOf(b)) f[t] += type.pollution * activity;
  }
  for (let t = 0; t < TILES; t++) {
    f[t] += 0.32 * Math.min(1.5, c.loadRoad[t] / CAPACITY[0]) + 0.3 * Math.min(1.5, c.loadHighway[t] / CAPACITY[2]);
    if (c.burning[t]) f[t] += 0.8;
    f[t] -= c.trees[t] * 0.035;
  }
  blur(f, 2);
  const cut = has(c, "cleanair") ? 0.8 : 1;
  for (let t = 0; t < TILES; t++) f[t] *= 1.35 * cut;
  store(f, c.pollution);
}

/** Uses last month's land value, so the coupling is damped. */
export function updateCrime(c: City): void {
  const f = new Float32Array(TILES);
  for (const b of activeBuildings(c)) {
    if (b.phase === Phase.abandoned) {
      for (const t of footprintOf(b)) f[t] += 0.3;
      continue;
    }
    const size = kindOf(b).size;
    const density = b.occupancy / (size * size) / 60;
    for (const t of footprintOf(b)) f[t] += 0.14 + density * 0.62;
  }
  blur(f, 2);
  const watch = (has(c, "watch") ? 0.85 : 1) * (has(c, "casino") ? 1.2 : 1);
  for (let t = 0; t < TILES; t++) {
    const poor = 1.25 - 0.6 * (c.landValue[t] / 255);
    f[t] *= poor * watch * (1 - 0.85 * (c.coverPolice[t] / 255)) * (1.1 - 0.3 * c.education);
  }
  store(f, c.crime);
}

export function updateLandValue(c: City): void {
  const view = new Float32Array(TILES);
  const appeal = new Float32Array(TILES);
  for (let t = 0; t < TILES; t++) {
    const x = xOf(t);
    const y = yOf(t);
    view[t] = isWet(c.height, x, y) || c.stream[t] ? 1 : 0;
    appeal[t] = c.trees[t] * 0.045 - (c.rubble[t] ? 0.2 : 0);
  }
  blur(view, 2);
  for (const b of activeBuildings(c)) {
    const type = kindOf(b);
    if (b.phase === Phase.abandoned) for (const t of footprintOf(b)) appeal[t] -= 0.12;
    else if (type.appeal !== 0) for (const t of footprintOf(b)) appeal[t] += type.appeal * 1.6;
  }
  blur(appeal, 3);
  for (let t = 0; t < TILES; t++) {
    if (view[t] === 1) continue;
    const height = clamp((highest(c.height, xOf(t), yOf(t)) - SEA_LEVEL) / 14, 0, 1);
    const value =
      0.34 +
      0.3 * Math.min(1, view[t] * 2.2) +
      0.14 * height +
      appeal[t] * 1.5 +
      0.1 * (c.coverLeisure[t] / 255) +
      0.07 * (c.coverEducation[t] / 255) +
      0.05 * (c.coverHealth[t] / 255) -
      0.42 * (c.pollution[t] / 255) -
      0.3 * (c.crime[t] / 255);
    appeal[t] = 0.6 * (c.landValue[t] / 255) + 0.4 * value;
  }
  store(appeal, c.landValue);
}

/** Education and health follow their coverage slowly, weighted by where people live. */
export function updateWellbeing(c: City): void {
  let people = 0;
  let taught = 0;
  let cared = 0;
  for (const b of activeBuildings(c)) {
    if (kindOf(b).people === 0 || b.occupancy === 0) continue;
    const t = tileAt(b.x, b.y);
    people += b.occupancy;
    taught += (b.occupancy * c.coverEducation[t]) / 255;
    cared += b.occupancy * (c.coverHealth[t] / 255 - 0.5 * (c.pollution[t] / 255));
  }
  if (people === 0) return;
  c.education += 0.02 * (clamp(0.12 + taught / people, 0, 1) - c.education);
  c.health += 0.03 * (clamp(0.35 + (0.65 * cared) / people, 0, 1) - c.health);
}
