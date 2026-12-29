import { Box3, type DataTexture, type Frustum, Group, type Material, Sphere, Vector3 } from "three";
import { modelFor } from "../models/catalogue.ts";
import type { City } from "../sim/city.ts";
import { clamp, MAX_HEIGHT, SEA_LEVEL, SIZE, TILES, vertexAt, xOf, yOf } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import { surfaceHeight } from "../sim/terrain.ts";
import { STEP } from "./constants.ts";
import { Instances } from "./instances.ts";
import type { Stone } from "./streams.ts";
import { bytesOf, shadeCanopy } from "./tile-textures.ts";

const SIDE = 32;
const ROW = SIZE / SIDE;

/** Trees and stream banks in bounded groups, so a close view can skip most of the forest. */
export class Forest {
  readonly group = new Group();
  private readonly chunks: Instances[];
  private readonly boxes: Box3[] = [];
  constructor(
    material: Material,
    shadow: Material,
    private readonly canopy: DataTexture,
  ) {
    this.chunks = Array.from({ length: ROW * ROW }, (_, i) => {
      const x = ((i % ROW) + 0.5) * SIDE;
      const z = (Math.floor(i / ROW) + 0.5) * SIDE;
      // The bounds include crown overhang and the full height range of the terrain.
      const mid = (MAX_HEIGHT * STEP) / 2;
      const bounds = new Sphere(new Vector3(x, mid, z), Math.hypot(SIDE / 2 + 1, SIDE / 2 + 1, mid + 2));
      this.boxes.push(new Box3().setFromCenterAndSize(bounds.center, new Vector3(SIDE + 2, 2 * mid + 4, SIDE + 2)));
      const chunk = new Instances(material, modelFor, bounds, shadow);
      this.group.add(chunk.group);
      return chunk;
    });
  }

  /** Only stands in `light` cast shadows. The lower the sun, the more their bounding spheres would let in for nothing. */
  shade(light: Frustum): void {
    this.chunks.forEach((chunk, i) => {
      const casts = light.intersectsBox(this.boxes[i]);
      for (const mesh of chunk.group.children) mesh.castShadow = casts;
    });
  }

  private at(x: number, z: number): Instances {
    const index = (v: number) => clamp(Math.floor(v / SIDE), 0, ROW - 1);
    return this.chunks[index(z) * ROW + index(x)];
  }

  showProps(visible: boolean): void {
    for (const chunk of this.chunks) chunk.showProps(visible);
  }

  update(c: City, stones: readonly Stone[]): void {
    for (const chunk of this.chunks) chunk.begin();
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
        this.at(x, z).add(`tree:${pine ? 2 : hash2(t, i, 4) > 0.5 ? 1 : 0}`, {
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
      this.at(stone.x, stone.z).add("rock", {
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
    for (const chunk of this.chunks) chunk.end();
    this.canopy.needsUpdate = true;
  }
}
