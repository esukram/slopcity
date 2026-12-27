import type { DisasterKind } from "./city.ts";

/** Everything the simulation tells the outside world. Sound, news and alerts live from these. */
export type CityEvent =
  | { type: "terrain" }
  | { type: "built"; what: string; x: number; y: number }
  | { type: "started"; x: number; y: number }
  | { type: "grown"; key: string; x: number; y: number }
  | { type: "demolished"; x: number; y: number; tiles: number }
  | { type: "abandoned"; key: string; x: number; y: number }
  | { type: "blackout"; x: number; y: number; buildings: number }
  | { type: "powerRestored" }
  | { type: "powerTight" }
  | { type: "waterShort" }
  | { type: "plantAgeing"; name: string; x: number; y: number; yearsLeft: number }
  | { type: "plantRetired"; name: string; x: number; y: number }
  | { type: "yearEnded"; year: number }
  | { type: "monthEnded" }
  | { type: "broke"; months: number }
  | { type: "milestone"; key: string; name: string; population: number }
  | { type: "available"; name: string; year: number }
  | { type: "disasterStarted"; kind: DisasterKind; x: number; y: number }
  | { type: "disasterEnded"; kind: DisasterKind; lost: number }
  | { type: "fireSpread"; x: number; y: number };

export type Emit = (e: CityEvent) => void;
