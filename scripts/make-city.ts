import { gzipSync } from "node:zlib";
import { serialise } from "../src/sim/save.ts";
import { Mayor } from "../test/mayor.ts";

/** Usage: bun scripts/make-city.ts out.slopcity [years] [seed]. Lets the scripted mayor build a city file. */
const [out = "shots/city.slopcity", years = "25", seed = "4"] = process.argv.slice(2);
const mayor = new Mayor(Number(seed), { natural: true });
mayor.city.name = "Isoburg";
mayor.play(Number(years));
console.log(
  `${mayor.city.stats.people} people, ${Math.round(mayor.city.funds)} dollars, ${mayor.city.buildings.filter(Boolean).length} buildings`,
);
await Bun.write(out, gzipSync(serialise(mayor.city)));
