import type { DataTexture, Material } from "three";
import { modelFor } from "../models/catalogue.ts";
import type { City } from "../sim/city.ts";
import { SEA_LEVEL, TILES, vertexAt, xOf, yOf } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import { surfaceHeight } from "../sim/terrain.ts";
import { STEP } from "./constants.ts";
import { Instances } from "./instances.ts";
import type { Stone } from "./streams.ts";
import { bytesOf, shadeCanopy } from "./tile-textures.ts";

/** Trees and the stones on the banks of streams. */
export class Forest extends Instances {
  constructor(
    material: Material,
    shadow: Material,
    private readonly canopy: DataTexture,
  ) {
    super(material, modelFor, shadow, true);
  }

  plant(c: City, stones: readonly Stone[]): void {
    this.begin();
    bytesOf(this.canopy).fill(0);
    for (let t = 0; t < TILES; t++) {
      const x0 = xOf(t);
      const y0 = yOf(t);
      for (let i = 0; i < c.trees[t]; i++) {
        const angle = hash2(t, 0, 1) * Math.PI * 2 + i * 2.4;
        const spread = 0.21 + 0.17 * hash2(t, i, 2);
        const x = x0 + 0.5 + spread * Math.cos(angle);
        const z = y0 + 0.5 + spread * Math.sin(angle);
        const elevation = c.height[vertexAt(x0, y0)] - SEA_LEVEL;
        const pine = hash2(t, i, 3) < Math.min(0.87, 0.17 + elevation * 0.066);
        const shade = 0.75 + 0.58 * hash2(t, i, 5);
        const warmth = hash2(t, i, 8) - 0.5;
        const scale = 0.7 + 0.49 * hash2(t, i, 7);
        shadeCanopy(this.canopy, x, z, scale);
        this.add(`tree:${pine ? 2 : hash2(t, i, 4) > 0.5 ? 1 : 0}`, {
          x,
          y: surfaceHeight(c.height, x, z) * STEP,
          z,
          turn: hash2(t, i, 6) * 6,
          scale,
          tall: 0.84 + 0.3 * hash2(t, i, 9),
          tint: [shade * (1 + warmth * 0.7), shade, shade * (1 - warmth * 0.7)],
          seed: hash2(t, i, 10),
          powered: 0,
          abandoned: 0,
          occupancy: 0,
        });
      }
    }
    for (const stone of stones) {
      this.add("rock", {
        x: stone.x,
        y: surfaceHeight(c.height, stone.x, stone.z) * STEP,
        z: stone.z,
        turn: stone.turn,
        scale: stone.size,
        tint: [1, 1, 1],
        seed: 0,
        powered: 0,
        abandoned: 0,
        occupancy: 0,
      });
    }
    this.end();
    this.canopy.needsUpdate = true;
  }
}
