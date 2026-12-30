import { type BuildingType, CATALOGUE } from "../sim/catalogue.ts";
import { COST, type Command, type NetKey } from "../sim/commands.ts";
import type { IconName } from "./icons.ts";

export interface Tile {
  x: number;
  y: number;
}

/** How a tool uses the pointer: a rectangle, a path, or a single tile. */
export type Gesture = "area" | "path" | "point";

export interface Tool {
  key: string;
  name: string;
  hint: string;
  price: string;
  gesture: Gesture;
  /** Shows the underground view while active. */
  underground?: boolean;
  /** Building placed by this tool. */
  building?: BuildingType;
  color?: string;
  /** Null for tools that only look. */
  command: ((from: Tile, to: Tile) => Command) | null;
}

export interface ToolGroup {
  key: string;
  name: string;
  icon: IconName;
  hotkey: string;
  tools: Tool[];
}

const dollars = (n: number, per = ""): string => `$${n.toLocaleString("en")}${per}`;
const drag = (a: Tile, b: Tile) => ({ ax: a.x, ay: a.y, bx: b.x, by: b.y });

const place = (key: string): Tool => {
  const type = CATALOGUE.find((t) => t.key === key)!;
  const half = Math.floor((type.size - 1) / 2);
  const upkeep = type.upkeep ? `, ${dollars(type.upkeep)} a year` : "";
  const output = type.powerOut ? ` ${type.powerOut} MW.` : "";
  return {
    key,
    name: type.name,
    hint: `${type.blurb}${output}`,
    price: type.cost ? `${dollars(type.cost)}${upkeep}` : "Free",
    gesture: "point",
    building: type,
    command: (_, at) => ({ type: "place", key, x: at.x - half, y: at.y - half }),
  };
};

const net = (key: NetKey, name: string, cost: number, hint: string): Tool => ({
  key,
  name,
  hint,
  price: dollars(cost, " a tile"),
  gesture: "path",
  underground: key === "pipe" || key === "subway",
  command: (a, b) => ({ type: "line", net: key, ...drag(a, b) }),
});

const zone = (id: number, name: string, color: string, hint: string): Tool => ({
  key: `zone${id}`,
  name,
  hint,
  color,
  price: dollars(id > 3 ? COST.zoneDense : COST.zoneLight, " a tile"),
  gesture: "area",
  command: (a, b) => ({ type: "zone", zone: id, ...drag(a, b) }),
});

const land = (key: "raise" | "lower" | "level", name: string, hint: string): Tool => ({
  key,
  name,
  hint,
  price: `${dollars(COST.vertex)} a corner`,
  gesture: "area",
  command: (a, b) => ({ type: key, ...drag(a, b) }),
});

const tunnel = (key: "road" | "rail" | "highway", name: string): Tool => ({
  key: `tunnel-${key}`,
  name,
  hint: "Select a straight slope. The tunnel comes out at the matching slope on the other side.",
  price: dollars(COST.tunnelTile, " a tile"),
  gesture: "point",
  command: (_, at) => ({ type: "tunnel", net: key, x: at.x, y: at.y }),
});

export const QUERY: Tool = {
  key: "query",
  name: "Look around",
  hint: "Select anything to see how it is doing and why.",
  price: "",
  gesture: "point",
  command: null,
};

export const SIGN: Tool = {
  key: "sign",
  name: "Sign",
  hint: "Name a place. An empty text removes the sign.",
  price: "Free",
  gesture: "point",
  command: null,
};

export const GROUPS: readonly ToolGroup[] = [
  { key: "query", name: "Look around", icon: "query", hotkey: "i", tools: [QUERY] },
  {
    key: "clear",
    name: "Clear",
    icon: "bulldoze",
    hotkey: "b",
    tools: [
      {
        key: "bulldoze",
        name: "Bulldoze",
        hint: "Clears buildings, roads, trees and rubble.",
        price: "From $1 a tile",
        gesture: "area",
        command: (a, b) => ({ type: "bulldoze", ...drag(a, b) }),
      },
      {
        key: "dezone",
        name: "Remove zones",
        hint: "Clears empty zones. Buildings stay.",
        price: dollars(COST.dezone, " a tile"),
        gesture: "area",
        command: (a, b) => ({ type: "zone", zone: 0, ...drag(a, b) }),
      },
      {
        key: "dig",
        name: "Dig up",
        hint: "Removes pipes and subway tunnels.",
        price: dollars(COST.bulldoze, " a tile"),
        gesture: "area",
        underground: true,
        command: (a, b) => ({ type: "dig", ...drag(a, b) }),
      },
    ],
  },
  {
    key: "land",
    name: "Landscape",
    icon: "land",
    hotkey: "l",
    tools: [
      land("raise", "Raise land", "Lifts the marked area by one step."),
      land("lower", "Lower land", "Digs the marked area down by one step. Below sea level it floods."),
      land("level", "Level land", "Brings the area to the height of the tile you start on."),
      {
        key: "trees",
        name: "Plant trees",
        hint: "Trees raise land value and clean the air.",
        price: dollars(COST.tree, " a tile"),
        gesture: "area",
        command: (a, b) => ({ type: "trees", ...drag(a, b) }),
      },
      {
        key: "stream",
        name: "Stream",
        hint: "Water that follows the ground. On a slope it becomes a waterfall, ready for hydro power.",
        price: dollars(COST.stream, " a tile"),
        gesture: "path",
        command: (a, b) => ({ type: "stream", ...drag(a, b) }),
      },
    ],
  },
  {
    key: "zones",
    name: "Zones",
    icon: "zones",
    hotkey: "z",
    tools: [
      zone(1, "Light residential", "#4fae5b", "Houses. Needs power and a road within 3 tiles."),
      zone(4, "Dense residential", "#23803a", "Apartments and towers. Also needs water."),
      zone(2, "Light commercial", "#5b94dc", "Shops. They live from residents nearby."),
      zone(5, "Dense commercial", "#2459a8", "Offices and skyscrapers. Also needs water."),
      zone(3, "Light industrial", "#e8b04a", "Workshops. Jobs, and some smoke."),
      zone(6, "Dense industrial", "#c17f14", "Factories. Many jobs, a lot of smoke. Also needs water."),
    ],
  },
  {
    key: "roads",
    name: "Roads",
    icon: "road",
    hotkey: "r",
    tools: [
      net("road", "Road", COST.road, "Cuts through uneven ground and bridges water between level banks."),
      net("highway", "Highway", COST.highway, "Four times the capacity of a road. Only ramps connect the two."),
      {
        key: "ramp",
        name: "Highway ramp",
        hint: "Select a road tile next to a highway. Cars need at least two places with ramps: one to get on, one to get off.",
        price: dollars(COST.ramp),
        gesture: "point",
        command: (_, at) => ({ type: "ramp", x: at.x, y: at.y }),
      },
      tunnel("road", "Road tunnel"),
      tunnel("highway", "Highway tunnel"),
      place("bus"),
    ],
  },
  {
    key: "rail",
    name: "Rail",
    icon: "rail",
    hotkey: "t",
    tools: [
      net("rail", "Railway", COST.rail, "Carries three times as much as a road. Needs stations."),
      place("station"),
      tunnel("rail", "Railway tunnel"),
      net(
        "subway",
        "Subway tunnel",
        COST.subway,
        "Runs under everything. Needs at least two stations on top, each within 3 tiles of homes or jobs.",
      ),
      { ...place("metro"), underground: true },
    ],
  },
  {
    key: "power",
    name: "Power",
    icon: "power",
    hotkey: "p",
    tools: [
      net("line", "Power line", COST.line, "Zones and buildings also pass electricity on. Roads do not."),
      ...["coal", "hydro", "gas", "nuclear", "wind", "solar", "fusion"].map(place),
    ],
  },
  {
    key: "water",
    name: "Water",
    icon: "water",
    hotkey: "u",
    tools: [
      net("pipe", "Water pipe", COST.pipe, "Reaches buildings next to it. Buildings pass water on."),
      { ...place("pump") },
      place("tower"),
    ],
  },
  { key: "safety", name: "Safety", icon: "safety", hotkey: "f", tools: ["police", "fire", "prison"].map(place) },
  {
    key: "civic",
    name: "Health and schools",
    icon: "civic",
    hotkey: "h",
    tools: ["hospital", "school", "college", "library", "museum"].map(place),
  },
  {
    key: "leisure",
    name: "Parks and leisure",
    icon: "park",
    hotkey: "k",
    tools: ["park", "bigpark", "zoo", "stadium", "marina"].map(place),
  },
  {
    key: "special",
    name: "Ports and landmarks",
    icon: "special",
    hotkey: "o",
    tools: [
      ...["seaport", "airport", "mansion", "cityhall", "statue", "observatory", "terrace", "spire"].map(place),
      SIGN,
    ],
  },
];

export const SCULPT_GROUPS = ["query", "land"];
