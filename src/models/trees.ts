import { Facade, ModelBuilder } from "./kit.ts";
import { C } from "./palette.ts";

type Point = [number, number, number];

/** A stand of trees uses just three meshes at a distance. Each has 6 trunk and 18 crown triangles. */
export function forestTree(kind: number): ModelBuilder {
  const b = new ModelBuilder();
  b.cylinder({ y: -0.065, r: 0.048, top: 0.027, h: 0.48, sides: 3, wall: { color: C.trunk }, cap: null });
  const pine = kind === 2;
  const sway = { foot: 0, give: pine ? 0.55 : 1, rhythm: 0 };
  const leaf = (color: number) => ({ color, tint: true, facade: Facade.foliage, sway });
  if (pine) {
    // Offset the three whorls. Up close, the dark inner branches break up the straight edges.
    for (let i = 0; i < 3; i++) {
      const radius = 0.308 - 0.061 * i;
      const y = 0.245 + 0.207 * i;
      const tip: Point = [0.009 * i, y + 0.435 - 0.009 * i, 0];
      const needles = leaf([0x356950, 0x40805b, 0x649958][i]);
      const branch = (n: number, reach: number, lift: number): Point => {
        const a = i * 0.52 - (n * Math.PI) / 3;
        return [Math.cos(a) * radius * reach, y + lift, Math.sin(a) * radius * reach];
      };
      for (let j = 0; j < 6; j++) {
        const a = branch(j, 1, 0.07 * (j % 2));
        const c = branch(j + 1, 1, 0.07 * ((j + 1) % 2));
        b.tri(a, c, tip, needles, undefined, [0.58, 0.85, 1.3]);
        b.props(() => {
          const out = branch(j + 0.5, 1.11, -0.016);
          const inner = branch(j + 0.5, 0.38, 0.265);
          b.tri(a, out, inner, needles, undefined, [0.58, 1.13, 0.66]);
          b.tri(out, c, inner, needles, undefined, [1.13, 0.67, 0.89]);
        });
      }
    }
  } else {
    const tall = kind === 1;
    const paint = leaf(tall ? 0x94af54 : 0x6a9c51);
    const radius = tall ? 0.27 : 0.35;
    const tip: Point = [0.034, tall ? 1.01 : 0.84, -0.034];
    const ring = (j: number, high: boolean): Point => {
      const a = (-j * Math.PI) / 3 + (high ? 0.35 : 0);
      const r = radius * (high ? 0.8 : 1) * (j % 2 ? 0.94 : 1.04);
      return [Math.cos(a) * r, (high ? tip[1] - 0.18 : 0.33) + 0.053 * (j % 2), Math.sin(a) * r];
    };
    for (let j = 0; j < 6; j++) {
      const lo = ring(j, false);
      const hi = ring(j, true);
      const next = ring(j + 1, true);
      b.tri(lo, ring(j + 1, false), next, paint, undefined, [0.44, 0.6, 1.02]);
      b.tri(lo, next, hi, paint, undefined, [0.44, 1.02, 0.84]);
      b.tri(hi, next, tip, paint, undefined, [0.89, 1.09, 1.34]);
    }
    b.props(() => {
      for (let j = 0; j < 3; j++) {
        const a = 2.1 * j;
        const x = 0.68 * radius * Math.cos(a);
        const z = 0.68 * radius * Math.sin(a);
        const y = 0.295 + 0.09 * j;
        const r = radius * (0.67 - 0.064 * j);
        b.cylinder({ x, y, z, r: r * 0.59, top: r, h: 0.16, sides: 5, wall: paint, cap: null });
        b.cylinder({ x, y: y + 0.16, z, r, top: 0, h: 0.145, sides: 5, wall: paint });
      }
    });
  }
  return b;
}
