import { MathUtils } from "three";
import { type City, HIGHWAY, NETWORKS, RAIL, ROAD } from "../sim/city.ts";
import { TILES } from "../sim/grid.ts";
import type { PowerSurvey } from "../sim/supply.ts";
import { CAPACITY, upkeepOf } from "../sim/traffic.ts";

export type OverlayKey =
  | "none"
  | "power"
  | "water"
  | "traffic"
  | "pollution"
  | "crime"
  | "landValue"
  | "police"
  | "fire"
  | "health"
  | "education"
  | "leisure";

/** 1 low is good, 2 low is bad, 3 neutral amount. The ground shader picks the colours. */
type Ramp = 1 | 2 | 3;

/** Colours of the ground for a low, a middle and a high value, in linear light. */
export const RAMPS: Record<Ramp, readonly number[]> = {
  1: [0.93, 0.9, 0.72, 0.93, 0.5, 0.14, 0.55, 0.05, 0.12],
  2: [0.72, 0.16, 0.13, 0.93, 0.78, 0.32, 0.1, 0.52, 0.28],
  3: [0.16, 0.2, 0.26, 0.12, 0.42, 0.62, 0.35, 0.9, 0.86],
};

export interface Overlay {
  key: OverlayKey;
  name: string;
  ramp: Ramp;
  low: string;
  high: string;
  /** 0..255, or -1 to leave the tile alone. */
  value(c: City, tile: number): number;
}

const supplyValue = (status: number, relevant: boolean): number =>
  status === 2 ? 255 : status === 1 ? 110 : relevant ? 0 : -1;

export const OVERLAYS: readonly Overlay[] = [
  {
    key: "power",
    name: "Power",
    ramp: 2,
    low: "Cut off",
    high: "Supplied",
    value: (c, t) => supplyValue(c.power[t], c.building[t] !== 0 || c.zone[t] !== 0),
  },
  {
    key: "water",
    name: "Water",
    ramp: 2,
    low: "Dry",
    high: "Supplied",
    value: (c, t) => supplyValue(c.water[t], c.building[t] !== 0),
  },
  {
    key: "traffic",
    name: "Traffic",
    ramp: 1,
    low: "Free",
    high: "Jammed",
    value: (c, t) => {
      const s = c.surface[t];
      if (!(s & NETWORKS)) return -1;
      const load = Math.max(
        s & ROAD ? c.loadRoad[t] / CAPACITY[0] : 0,
        s & RAIL ? c.loadRail[t] / CAPACITY[1] : 0,
        s & HIGHWAY ? c.loadHighway[t] / CAPACITY[2] : 0,
      );
      return Math.min(255, Math.round((load / upkeepOf(c)) * 210) + 20);
    },
  },
  { key: "pollution", name: "Pollution", ramp: 1, low: "Clean", high: "Dirty", value: (c, t) => c.pollution[t] },
  { key: "crime", name: "Crime", ramp: 1, low: "Safe", high: "Dangerous", value: (c, t) => c.crime[t] },
  { key: "landValue", name: "Land value", ramp: 2, low: "Cheap", high: "Expensive", value: (c, t) => c.landValue[t] },
  { key: "police", name: "Police cover", ramp: 3, low: "None", high: "Full", value: (c, t) => c.coverPolice[t] },
  { key: "fire", name: "Fire cover", ramp: 3, low: "None", high: "Full", value: (c, t) => c.coverFire[t] },
  { key: "health", name: "Health care", ramp: 3, low: "None", high: "Full", value: (c, t) => c.coverHealth[t] },
  { key: "education", name: "Schools", ramp: 3, low: "None", high: "Full", value: (c, t) => c.coverEducation[t] },
  { key: "leisure", name: "Parks and leisure", ramp: 3, low: "None", high: "Full", value: (c, t) => c.coverLeisure[t] },
];

/** Colour on the power map for a grid that nobody uses, on the neutral ramp. */
export const IDLE = { ramp: 3, value: 128 } as const;

export function paintOverlay(c: City, key: OverlayKey, power: PowerSurvey, out: Uint8Array): void {
  const overlay = OVERLAYS.find((o) => o.key === key);
  for (let t = 0; t < TILES; t++) {
    const idle = key === "power" && power.at(t)?.idle;
    const v = idle ? IDLE.value : overlay ? overlay.value(c, t) : -1;
    out[t * 4] = Math.max(0, v);
    out[t * 4 + 1] = v < 0 || !overlay ? 0 : idle ? IDLE.ramp : overlay.ramp;
  }
}

/**
 * Moves the colours in `before` a `share` of the way to those of the `present` overlay, like the ground shader does.
 * They are multiplied by their strength, which is 0 where nothing is painted.
 */
export function keepColours(before: Float32Array, present: Uint8Array, share: number): void {
  for (let i = 0; i < before.length; i += 4) {
    const v = present[i] / 255;
    const kind = present[i + 1] as Ramp | 0;
    const strength = kind === 0 ? 0 : kind === 1 ? 0.25 + 0.6 * MathUtils.smoothstep(v, 0, 0.25) : 0.78;
    const step = v < 0.5 ? 0 : 3;
    const ramp = RAMPS[kind || 1];
    for (let k = 0; k < 4; k++) {
      const colour = k < 3 ? MathUtils.lerp(ramp[step + k], ramp[step + 3 + k], 2 * v - step / 3) : 1;
      before[i + k] += (colour * strength - before[i + k]) * share;
    }
  }
}
