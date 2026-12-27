import {
  type Building,
  buildingAt,
  type City,
  HIGHWAY,
  isDense,
  kindOf,
  NETWORKS,
  Phase,
  PIPE,
  RAIL,
  ROAD,
  SUBWAY,
  TripProblem,
  zoneKind,
} from "../sim/city.ts";
import { SEA_LEVEL, tileAt, xOf, yOf } from "../sim/grid.ts";
import { quality } from "../sim/growth.ts";
import { powerOutput, waterOutput } from "../sim/supply.ts";
import { highest, isFlat, isWet, slopeDirection } from "../sim/terrain.ts";
import { CAPACITY, nearestRoad, upkeepOf } from "../sim/traffic.ts";
import { count, percent } from "./dom.ts";

export interface Report {
  title: string;
  /** The most important thing to know, if something is wrong. */
  problem: string | null;
  facts: [string, string][];
  note?: string;
}

const ZONES = ["", "residential zone", "commercial zone", "industrial zone"];
const share = (n: number) => percent(n / 255);

/** Explains one tile: what it is, how it is doing and what holds it back. */
export function inspect(c: City, tile: number): Report {
  const b = buildingAt(c, tile);
  if (b) return aboutBuilding(c, b);
  const x = xOf(tile);
  const y = yOf(tile);
  const s = c.surface[tile];
  const surroundings: [string, string][] = [
    ["Land value", share(c.landValue[tile])],
    ["Pollution", share(c.pollution[tile])],
    ["Crime", share(c.crime[tile])],
    ["Height", `${highest(c.height, x, y) - SEA_LEVEL} above the sea`],
  ];
  if (c.under[tile] & PIPE) surroundings.push(["Below", c.water[tile] === 2 ? "Pipe with water" : "Dry pipe"]);
  if (c.under[tile] & SUBWAY) surroundings.push(["Subway", `${count(c.loadSubway[tile])} trips a month`]);
  if (s & NETWORKS) {
    const state = upkeepOf(c);
    const facts: [string, string][] = [];
    if (s & ROAD) facts.push(["Road traffic", loadText(c.loadRoad[tile], CAPACITY[0] * state)]);
    if (s & RAIL) facts.push(["Rail traffic", loadText(c.loadRail[tile], CAPACITY[1] * state)]);
    if (s & HIGHWAY) facts.push(["Highway traffic", loadText(c.loadHighway[tile], CAPACITY[2] * state)]);
    const jammed = s & ROAD && c.loadRoad[tile] > CAPACITY[0] * state;
    return {
      title: s & HIGHWAY ? "Highway" : s & RAIL ? "Railway" : "Road",
      problem: jammed ? "More traffic than this road can take" : null,
      facts,
    };
  }
  if (c.zone[tile]) return aboutZone(c, tile, surroundings);
  const title = isWet(c.height, x, y)
    ? "Water"
    : c.stream[tile]
      ? slopeDirection(c.height, x, y)
        ? "Waterfall"
        : "Stream"
      : c.rubble[tile]
        ? "Rubble"
        : c.trees[tile]
          ? "Trees"
          : "Open land";
  return {
    title,
    problem: null,
    facts: surroundings,
    note: title === "Waterfall" ? "A hydro power plant can go here." : undefined,
  };
}

const loadText = (load: number, capacity: number) => `${count(load)} of ${count(capacity)} trips`;

function aboutZone(c: City, tile: number, facts: [string, string][]): Report {
  const kind = zoneKind(c.zone[tile]);
  const dense = isDense(c.zone[tile]);
  const x = xOf(tile);
  const y = yOf(tile);
  let problem: string | null = null;
  if (c.power[tile] === 0) problem = "Not connected to a power plant";
  else if (c.power[tile] === 1) problem = "The grid has no power to spare";
  else if (!nearestRoad(c, x, y, 1)) problem = "No road within 3 tiles";
  else if (dense && ![tile, tile + 1, tile - 1, tile + 128, tile - 128].some((t) => c.water[t] === 2))
    problem = "Dense zones need water, and there is none here";
  else if (c.demand[kind - 1] <= 0) problem = "Nobody wants to build here at the moment";
  else if (0.6 * c.demand[kind - 1] + 0.4 * quality(c, tile, kind, 1) <= 0.1)
    problem = "The location is not attractive enough";
  const note = problem
    ? undefined
    : isFlat(c.height, x, y) || !dense
      ? "Ready to be built on."
      : "Ready for a small building. Larger ones need flat ground.";
  return { title: `${dense ? "Dense" : "Light"} ${ZONES[kind]}`, problem, facts, note };
}

function aboutBuilding(c: City, b: Building): Report {
  const type = kindOf(b);
  const tile = tileAt(b.x, b.y);
  const facts: [string, string][] = [];
  const capacity = type.people || type.jobs;
  if (type.zone || type.group === "arcology")
    facts.push([type.people ? "Residents" : "Jobs", `${count(b.occupancy)} of ${count(capacity)}`]);
  if (type.powerOut) facts.push(["Output", `${powerOutput(c, b).toFixed(0)} MW`]);
  if (type.waterOut) facts.push(["Output", `${waterOutput(c, b).toFixed(0)} units of water`]);
  if (type.life) facts.push(["Age", `${Math.floor((c.day - b.built) / 300)} of ${type.life} years`]);
  if (type.upkeep) facts.push(["Upkeep", `$${count(type.upkeep)} a year`]);
  if (!type.powerOut) facts.push(["Power", b.powered ? "Supplied" : "None"]);
  if (type.dense) facts.push(["Water", b.watered ? "Supplied" : "None"]);
  if (type.zone && b.occupancy > 0)
    facts.push([
      type.zone === 1 ? "Trips to work and shops" : type.zone === 3 ? "Goods delivered" : "Reachable",
      percent(b.trips),
    ]);
  facts.push(
    ["Land value", share(c.landValue[tile])],
    ["Pollution", share(c.pollution[tile])],
    ["Crime", share(c.crime[tile])],
  );

  let problem: string | null = null;
  if (b.phase === Phase.construction)
    return {
      title: `${type.name}, under construction`,
      problem,
      facts: [["Ready in", `${Math.max(0, b.ready - c.day)} days`]],
    };
  if (!b.powered && !type.powerOut && (type.powerUse || type.zone))
    problem = c.power[tile] === 0 ? "Not connected to a power plant" : "The grid cannot supply this building";
  else if (type.dense && !b.watered) problem = "No water";
  else if (type.zone && b.problem === TripProblem.noRoad) problem = "No road or station within 3 tiles";
  else if (type.zone && b.problem === TripProblem.tooFar)
    problem = "No route to work or shops within a reasonable time";
  else if (type.zone && b.problem === TripProblem.noGoal) problem = "The city has no shops yet";
  else if (type.zone && b.problem === TripProblem.full) problem = "No free jobs or shops within reach";
  else if (type.key === "pump" && waterOutput(c, b) < 40) problem = "Yields little. Pumps belong next to water";
  else if (type.key === "station" && !nearRail(c, b)) problem = "No railway next to the station";
  else if (type.zone && b.bad > 0) problem = "The location is losing its appeal";
  const note = b.phase === Phase.abandoned ? "Tenants return when conditions improve." : type.blurb || undefined;
  return { title: b.phase === Phase.abandoned ? `${type.name}, abandoned` : type.name, problem, facts, note };
}

function nearRail(c: City, b: Building): boolean {
  for (let i = -1; i <= 2; i++) {
    for (const [x, y] of [
      [b.x + i, b.y - 1],
      [b.x + i, b.y + 2],
      [b.x - 1, b.y + i],
      [b.x + 2, b.y + i],
    ]) {
      if (x >= 0 && y >= 0 && x < 128 && y < 128 && c.surface[tileAt(x, y)] & RAIL) return true;
    }
  }
  return false;
}
