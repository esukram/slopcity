import { clamp, DX, DY, inMap, SEA_LEVEL, SIZE, TILES, tileAt, VSIZE, vertexAt, xOf, yOf } from "./grid.ts";
import { fractalNoise, hash2, type Rng, randomInt, valueNoise } from "./rng.ts";
import { highest, isWet, lowest, settleAll } from "./terrain.ts";

export interface LandOptions {
  seed: number;
  /** All three are 0..1. */
  hills: number;
  water: number;
  trees: number;
}

export interface Land {
  height: Uint8Array;
  /** Tree density 0..3 per tile. */
  trees: Uint8Array;
  stream: Uint8Array;
}

/** Limits slopes to one step per vertex in all eight directions (a chamfer distance transform). */
function limitSlopes(h: Float64Array): void {
  const at = (x: number, y: number) => h[vertexAt(x, y)];
  for (let y = 0; y < VSIZE; y++) {
    for (let x = 0; x < VSIZE; x++) {
      let v = at(x, y);
      if (x > 0) v = Math.min(v, at(x - 1, y) + 1);
      if (y > 0) {
        v = Math.min(v, at(x, y - 1) + 1);
        if (x > 0) v = Math.min(v, at(x - 1, y - 1) + 1);
        if (x < SIZE) v = Math.min(v, at(x + 1, y - 1) + 1);
      }
      h[vertexAt(x, y)] = v;
    }
  }
  for (let y = SIZE; y >= 0; y--) {
    for (let x = SIZE; x >= 0; x--) {
      let v = at(x, y);
      if (x < SIZE) v = Math.min(v, at(x + 1, y) + 1);
      if (y < SIZE) {
        v = Math.min(v, at(x, y + 1) + 1);
        if (x > 0) v = Math.min(v, at(x - 1, y + 1) + 1);
        if (x < SIZE) v = Math.min(v, at(x + 1, y + 1) + 1);
      }
      h[vertexAt(x, y)] = v;
    }
  }
}

function heights(o: LandOptions): Uint8Array {
  const raw = new Float64Array(VSIZE * VSIZE);
  const amplitude = 5 + o.hills * 26;
  const plain = 0.3 + o.water * 0.26;
  for (let y = 0; y < VSIZE; y++) {
    for (let x = 0; x < VSIZE; x++) {
      const broad = fractalNoise(x / 46, y / 46, o.seed, 4);
      const ridge = 1 - Math.abs(2 * valueNoise(x / 34 + 9, y / 34 + 5, o.seed + 77) - 1);
      const land = broad - plain;
      // Low land is flattened into plains, high land is sharpened into ridges.
      const lift = land > 0 ? land * (0.35 + 1.5 * land) * (0.65 + 0.7 * ridge) * 2.4 : land * 1.1;
      raw[vertexAt(x, y)] = clamp(SEA_LEVEL + 0.55 + lift * amplitude, 1, 30);
    }
  }
  limitSlopes(raw);
  const h = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) h[i] = Math.floor(raw[i]);
  settleAll(h);
  return h;
}

/**
 * Priority flood from the sea (or the map edge if there is no sea). Following `parent` from any
 * tile always leads downhill to open water, across flats and out of pits.
 */
function drainage(h: Uint8Array, seed: number): Int32Array {
  const parent = new Int32Array(TILES).fill(-2);
  const buckets: number[][] = Array.from({ length: 33 * 8 }, () => []);
  const priority = (t: number) => highest(h, xOf(t), yOf(t)) * 8 + Math.floor(hash2(xOf(t), yOf(t), seed) * 8);
  const seeds: number[] = [];
  for (let t = 0; t < TILES; t++) if (isWet(h, xOf(t), yOf(t))) seeds.push(t);
  if (seeds.length === 0) {
    for (let i = 0; i < SIZE; i++) seeds.push(tileAt(i, 0), tileAt(i, SIZE - 1), tileAt(0, i), tileAt(SIZE - 1, i));
  }
  for (const t of seeds) {
    parent[t] = -1;
    buckets[priority(t)].push(t);
  }
  for (let level = 0; level < buckets.length; level++) {
    const bucket = buckets[level];
    for (let i = 0; i < bucket.length; i++) {
      const t = bucket[i];
      for (let d = 0; d < 4; d++) {
        const x = xOf(t) + DX[d];
        const y = yOf(t) + DY[d];
        if (!inMap(x, y) || parent[tileAt(x, y)] !== -2) continue;
        parent[tileAt(x, y)] = t;
        buckets[Math.max(level, priority(tileAt(x, y)))].push(tileAt(x, y));
      }
    }
  }
  return parent;
}

function rivers(h: Uint8Array, o: LandOptions, rng: Rng): Uint8Array {
  const stream = new Uint8Array(TILES);
  const parent = drainage(h, o.seed + 5);
  const count = Math.round(1 + o.water * 5);
  for (let r = 0; r < count; r++) {
    let source = -1;
    let best = SEA_LEVEL + 2;
    for (let i = 0; i < 60; i++) {
      const t = randomInt(rng, TILES);
      const top = lowest(h, xOf(t), yOf(t));
      if (top > best && stream[t] === 0) {
        best = top;
        source = t;
      }
    }
    for (let t = source; t >= 0 && !isWet(h, xOf(t), yOf(t)) && stream[t] === 0; t = parent[t]) stream[t] = 1;
  }
  return stream;
}

export function generateLand(o: LandOptions): Land {
  const rng: Rng = { seed: o.seed >>> 0 };
  const height = heights(o);
  const stream = rivers(height, o, rng);
  const trees = new Uint8Array(TILES);
  for (let t = 0; t < TILES; t++) {
    const x = xOf(t);
    const y = yOf(t);
    if (isWet(height, x, y) || stream[t]) continue;
    const grove = fractalNoise(x / 13, y / 13, o.seed + 31, 3) + (highest(height, x, y) - SEA_LEVEL) * 0.008;
    const density = (grove - (0.78 - o.trees * 0.42)) * 14 + (hash2(x, y, o.seed + 3) - 0.5) * 1.6;
    trees[t] = clamp(Math.round(density), 0, 3);
  }
  return { height, trees, stream };
}
