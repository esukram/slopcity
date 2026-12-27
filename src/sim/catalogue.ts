/**
 * Every building in the game is one row here. The simulation only knows the generic effects, so a
 * new building needs a row and a model, but no new code.
 */

export type Siting = "level" | "waterfall" | "shore";
export type Service = "police" | "fire" | "health" | "education" | "leisure";
export type Department = "police" | "fire" | "health" | "education" | "leisure" | "transit" | "utilities";
export type Group =
  "zone" | "power" | "water" | "transit" | "safety" | "civic" | "leisure" | "port" | "reward" | "arcology";

export const SERVICES: readonly Service[] = ["police", "fire", "health", "education", "leisure"];
export const DEPARTMENTS: readonly Department[] = [
  "police",
  "fire",
  "health",
  "education",
  "leisure",
  "transit",
  "utilities",
];

export interface BuildingType {
  key: string;
  name: string;
  group: Group;
  size: number;
  cost: number;
  /** Dollars per year. */
  upkeep: number;
  department?: Department;
  siting: Siting;
  /** Capacity of the whole building. */
  people: number;
  jobs: number;
  /** Megawatts produced and used, independent of occupancy. */
  powerOut: number;
  powerUse: number;
  waterOut: number;
  /** Pollution emitted when fully occupied, 0..1 per tile. */
  pollution: number;
  service?: { kind: Service; radius: number; strength: number };
  /** Change in land value nearby, -1..1. */
  appeal: number;
  /** First year it can be built. */
  from: number;
  /** Years until it must be replaced, 0 = never. */
  life: number;
  /** Population that unlocks it, for rewards. Each reward can be placed once. */
  unlock?: number;
  /** 1 residential, 2 commercial, 3 industrial. */
  zone?: number;
  dense?: boolean;
  /** Extra external jobs from a working port. */
  trade?: number;
  blurb: string;
}

type Row = Partial<BuildingType> & Pick<BuildingType, "key" | "name" | "group" | "size" | "blurb">;

const row = (r: Row): BuildingType => ({
  cost: 0,
  upkeep: 0,
  siting: "level",
  people: 0,
  jobs: 0,
  powerOut: 0,
  powerUse: 0,
  waterOut: 0,
  pollution: 0,
  appeal: 0,
  from: 1900,
  life: 0,
  ...r,
});

function zoned(
  key: string,
  name: string,
  zone: number,
  size: number,
  dense: boolean,
  perTile: number,
  pollution: number,
): BuildingType {
  const capacity = perTile * size * size;
  return row({
    key,
    name,
    group: "zone",
    size,
    zone,
    dense,
    people: zone === 1 ? capacity : 0,
    jobs: zone === 1 ? 0 : capacity,
    pollution,
    blurb: "",
  });
}

const plant = (
  key: string,
  name: string,
  cost: number,
  mw: number,
  upkeep: number,
  pollution: number,
  from: number,
  blurb: string,
  extra: Partial<BuildingType> = {},
): BuildingType =>
  row({
    key,
    name,
    group: "power",
    size: 4,
    cost,
    powerOut: mw,
    upkeep,
    pollution,
    from,
    life: 50,
    department: "utilities",
    appeal: -0.35,
    blurb,
    ...extra,
  });

export const CATALOGUE: readonly BuildingType[] = [
  zoned("RL", "Houses", 1, 1, false, 12, 0),
  zoned("R1", "Apartments", 1, 1, true, 20, 0),
  zoned("R2", "Residential block", 1, 2, true, 35, 0),
  zoned("R3", "Residential towers", 1, 3, true, 60, 0),
  zoned("CL", "Shops", 2, 1, false, 9, 0.02),
  zoned("C1", "Offices", 2, 1, true, 15, 0.02),
  zoned("C2", "Office block", 2, 2, true, 30, 0.03),
  zoned("C3", "Skyscraper", 2, 3, true, 50, 0.04),
  zoned("IL", "Workshops", 3, 1, false, 9, 0.3),
  zoned("I1", "Factory", 3, 1, true, 15, 0.42),
  zoned("I2", "Works", 3, 2, true, 30, 0.5),
  zoned("I3", "Industrial complex", 3, 3, true, 50, 0.6),

  plant("coal", "Coal power plant", 4000, 200, 200, 1, 1900, "Cheap, dirty and honest about it."),
  plant("gas", "Gas power plant", 3200, 120, 160, 0.4, 1950, "Cleaner than coal. The bar was low."),
  plant(
    "nuclear",
    "Nuclear power plant",
    15000,
    500,
    700,
    0.05,
    1955,
    "No smoke at all. Please keep the fire station funded.",
  ),
  plant("solar", "Solar farm", 4500, 60, 60, 0, 1990, "Works best when the brochure photographer visits.", {
    appeal: -0.05,
  }),
  plant("fusion", "Fusion power plant", 40000, 2500, 1500, 0, 2050, "Has been thirty years away for a hundred years.", {
    appeal: -0.1,
  }),
  plant("wind", "Wind turbine", 250, 5, 6, 0, 1980, "Turns weather into electricity and neighbours into activists.", {
    size: 1,
    life: 60,
    appeal: -0.08,
  }),
  plant("hydro", "Hydro power plant", 600, 25, 15, 0, 1900, "Needs a waterfall. The river does the rest for free.", {
    size: 1,
    life: 0,
    siting: "waterfall",
    appeal: 0,
  }),

  row({
    key: "pump",
    name: "Water pump",
    group: "water",
    size: 1,
    cost: 100,
    upkeep: 15,
    department: "utilities",
    powerUse: 1,
    waterOut: 24,
    blurb: "Yields far more next to open water or a stream.",
  }),
  row({
    key: "tower",
    name: "Water tower",
    group: "water",
    size: 2,
    cost: 400,
    upkeep: 20,
    department: "utilities",
    waterOut: 60,
    blurb: "Works without electricity. Gravity never sends a bill.",
  }),

  row({
    key: "station",
    name: "Railway station",
    group: "transit",
    size: 2,
    cost: 500,
    upkeep: 40,
    department: "transit",
    powerUse: 1,
    blurb: "Put it next to a rail line and close to homes or jobs.",
  }),
  row({
    key: "metro",
    name: "Subway station",
    group: "transit",
    size: 1,
    cost: 250,
    upkeep: 30,
    department: "transit",
    powerUse: 1,
    appeal: 0.05,
    blurb: "Goes on top of a subway tunnel.",
  }),
  row({
    key: "bus",
    name: "Bus depot",
    group: "transit",
    size: 2,
    cost: 300,
    upkeep: 100,
    department: "transit",
    powerUse: 1,
    blurb: "Takes cars off the roads within 12 tiles.",
  }),

  row({
    key: "police",
    name: "Police station",
    group: "safety",
    size: 3,
    cost: 500,
    upkeep: 250,
    department: "police",
    powerUse: 2,
    service: { kind: "police", radius: 16, strength: 1 },
    blurb: "Lowers crime nearby. Raises doughnut sales.",
  }),
  row({
    key: "fire",
    name: "Fire station",
    group: "safety",
    size: 3,
    cost: 500,
    upkeep: 250,
    department: "fire",
    powerUse: 2,
    service: { kind: "fire", radius: 16, strength: 1 },
    appeal: 0.03,
    blurb: "Nobody complains about the cost while something is burning.",
  }),
  row({
    key: "prison",
    name: "Prison",
    group: "safety",
    size: 4,
    cost: 3000,
    upkeep: 350,
    department: "police",
    powerUse: 5,
    service: { kind: "police", radius: 34, strength: 0.45 },
    appeal: -0.4,
    blurb: "Lowers crime across half the map. Popular everywhere except next door.",
  }),

  row({
    key: "hospital",
    name: "Hospital",
    group: "civic",
    size: 3,
    cost: 800,
    upkeep: 300,
    department: "health",
    powerUse: 4,
    service: { kind: "health", radius: 20, strength: 1 },
    appeal: 0.05,
    blurb: "Healthy citizens live longer and pay taxes for longer.",
  }),
  row({
    key: "school",
    name: "School",
    group: "civic",
    size: 3,
    cost: 400,
    upkeep: 150,
    department: "education",
    powerUse: 2,
    service: { kind: "education", radius: 15, strength: 0.75 },
    appeal: 0.06,
    blurb: "Educated citizens attract better jobs.",
  }),
  row({
    key: "college",
    name: "College",
    group: "civic",
    size: 4,
    cost: 1500,
    upkeep: 400,
    department: "education",
    powerUse: 5,
    service: { kind: "education", radius: 32, strength: 0.5 },
    appeal: 0.1,
    blurb: "Produces graduates, research and very long meetings.",
  }),
  row({
    key: "library",
    name: "Library",
    group: "civic",
    size: 2,
    cost: 400,
    upkeep: 80,
    department: "education",
    powerUse: 1,
    service: { kind: "education", radius: 14, strength: 0.35 },
    appeal: 0.08,
    blurb: "Quiet, please.",
  }),
  row({
    key: "museum",
    name: "Museum",
    group: "civic",
    size: 3,
    cost: 1200,
    upkeep: 140,
    department: "education",
    powerUse: 2,
    service: { kind: "education", radius: 26, strength: 0.25 },
    appeal: 0.15,
    blurb: "The gift shop finances the dinosaurs.",
  }),

  row({
    key: "park",
    name: "Small park",
    group: "leisure",
    size: 1,
    cost: 25,
    upkeep: 3,
    department: "leisure",
    service: { kind: "leisure", radius: 6, strength: 0.3 },
    appeal: 0.16,
    blurb: "One bench, one tree, several pigeons.",
  }),
  row({
    key: "bigpark",
    name: "City park",
    group: "leisure",
    size: 3,
    cost: 220,
    upkeep: 20,
    department: "leisure",
    service: { kind: "leisure", radius: 12, strength: 0.6 },
    appeal: 0.28,
    blurb: "Raises land value and the number of joggers.",
  }),
  row({
    key: "zoo",
    name: "Zoo",
    group: "leisure",
    size: 4,
    cost: 3000,
    upkeep: 200,
    department: "leisure",
    powerUse: 3,
    service: { kind: "leisure", radius: 26, strength: 0.6 },
    appeal: 0.15,
    blurb: "The penguins have a union.",
  }),
  row({
    key: "stadium",
    name: "Stadium",
    group: "leisure",
    size: 4,
    cost: 5000,
    upkeep: 300,
    department: "leisure",
    powerUse: 8,
    service: { kind: "leisure", radius: 40, strength: 0.7 },
    appeal: 0.05,
    blurb: "Home of a team that is rebuilding this season. Every season.",
  }),
  row({
    key: "marina",
    name: "Marina",
    group: "leisure",
    size: 3,
    cost: 1000,
    upkeep: 60,
    department: "leisure",
    siting: "shore",
    powerUse: 1,
    service: { kind: "leisure", radius: 16, strength: 0.5 },
    appeal: 0.25,
    blurb: "A place where boats wait for the weekend.",
  }),

  row({
    key: "seaport",
    name: "Seaport",
    group: "port",
    size: 4,
    cost: 6000,
    upkeep: 350,
    department: "transit",
    siting: "shore",
    jobs: 200,
    powerUse: 10,
    pollution: 0.35,
    appeal: -0.15,
    trade: 260,
    blurb: "Exports goods. Imports stories.",
  }),
  row({
    key: "airport",
    name: "Airport",
    group: "port",
    size: 6,
    cost: 14000,
    upkeep: 800,
    department: "transit",
    jobs: 300,
    powerUse: 20,
    pollution: 0.35,
    appeal: -0.25,
    from: 1930,
    trade: 420,
    blurb: "Needs a lot of flat land and very patient neighbours.",
  }),

  row({
    key: "mansion",
    name: "Mayor's house",
    group: "reward",
    size: 2,
    unlock: 2000,
    appeal: 0.25,
    powerUse: 1,
    blurb: "A modest home for a modest mayor.",
  }),
  row({
    key: "cityhall",
    name: "City hall",
    group: "reward",
    size: 3,
    unlock: 10000,
    appeal: 0.3,
    powerUse: 3,
    blurb: "Forms in triplicate, clock tower included.",
  }),
  row({
    key: "statue",
    name: "Statue",
    group: "reward",
    size: 1,
    unlock: 25000,
    appeal: 0.35,
    blurb: "The likeness is debated. The pigeons are not.",
  }),
  row({
    key: "observatory",
    name: "Observatory",
    group: "reward",
    size: 3,
    unlock: 60000,
    appeal: 0.35,
    powerUse: 2,
    service: { kind: "education", radius: 40, strength: 0.3 },
    blurb: "Best placed on a hill, far away from your street lamps.",
  }),

  row({
    key: "terrace",
    name: "Terrace arcology",
    group: "arcology",
    size: 4,
    cost: 80000,
    upkeep: 0,
    from: 2000,
    people: 9000,
    jobs: 1500,
    powerUse: 40,
    blurb: "A whole suburb, stacked. Mind the stairs.",
  }),
  row({
    key: "spire",
    name: "Spire arcology",
    group: "arcology",
    size: 4,
    cost: 160000,
    upkeep: 0,
    from: 2050,
    people: 18000,
    jobs: 4000,
    powerUse: 80,
    blurb: "Residents of the top floors report their own weather.",
  }),
];

const indexByKey = new Map(CATALOGUE.map((t, i) => [t.key, i]));

export function typeIndex(key: string): number {
  const i = indexByKey.get(key);
  if (i === undefined) throw new Error(`unknown building ${key}`);
  return i;
}

export const typeOf = (key: string): BuildingType => CATALOGUE[typeIndex(key)];

/** Key of the zoned building for a zone kind, size and density. */
export function zonedKey(kind: number, dense: boolean, size: number): string {
  return `${"RCI"[kind - 1]}${dense ? size : "L"}`;
}
