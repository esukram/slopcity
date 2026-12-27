import { civic } from "./civic.ts";
import { type Model, ModelBuilder } from "./kit.ts";
import { C } from "./palette.ts";
import { structures } from "./structures.ts";
import * as zones from "./zones.ts";

/** Number of distinct shapes per zoned family. */
export const SHAPES = 12;

type Recipe = (variant: number) => ModelBuilder;

const recipes: Record<string, Recipe> = {
  ...civic,
  ...structures,
  RL: zones.lightResidential,
  R1: (v) => zones.denseResidential(1, v),
  R2: (v) => zones.denseResidential(2, v),
  R3: (v) => zones.denseResidential(3, v),
  CL: zones.lightCommercial,
  C1: (v) => zones.denseCommercial(1, v),
  C2: (v) => zones.denseCommercial(2, v),
  C3: (v) => zones.denseCommercial(3, v),
  IL: zones.lightIndustrial,
  I1: (v) => zones.denseIndustrial(1, v),
  I2: (v) => zones.denseIndustrial(2, v),
  I3: (v) => zones.denseIndustrial(3, v),
  tree: (v) => {
    const b = new ModelBuilder();
    if (v === 0) b.crown(0, 0.03, 0, 0.62, C.leaf);
    else if (v === 1) b.crown(0, 0.03, 0, 0.55, C.leafLight);
    else b.tree(0, 0, 0.62, -0.04, "pine");
    return b;
  },
};

/** How many shapes each zoned family really has, to keep the number of draw calls low. */
const shapes: Record<string, number> = {
  RL: 12,
  CL: 12,
  IL: 3,
  R1: 6,
  R2: 6,
  R3: 4,
  C1: 6,
  C2: 12,
  C3: 4,
  I1: 2,
  I2: 2,
  I3: 2,
};
export const shapeOf = (family: string, variant: number): number => variant % (shapes[family] ?? 1);

const built = new Map<string, Model>();

/** Model for a key like `RL:3`. Geometry is generated once and cached. */
export function modelFor(key: string): Model {
  let model = built.get(key);
  if (!model) {
    const [family, variant = "0"] = key.split(":");
    const recipe = recipes[family];
    if (!recipe) throw new Error(`no model for ${key}`);
    model = recipe(Number(variant)).build();
    built.set(key, model);
  }
  return model;
}

export const hasModel = (key: string): boolean => key in recipes;
