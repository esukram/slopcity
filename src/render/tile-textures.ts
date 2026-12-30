import { DataTexture, LinearFilter, NearestFilter, RedFormat, RGBAFormat, UnsignedByteType } from "three";
import { clamp, SEA_LEVEL, SIZE, TILES, tileAt, VSIZE } from "../sim/grid.ts";

/**
 * City state for the ground shader. Uploading these small textures replaces rebuilding meshes when
 * roads, zones or overlays change.
 *
 * net:   connection masks (low 4 bits) and presence (bit 4) for road, rail, (unused), highway
 * ground: zone 0..6, flags, pipe mask, subway mask
 * overlay: value, kind, -, -
 */
export interface TileTextures {
  net: DataTexture;
  ground: DataTexture;
  overlay: DataTexture;
  height: DataTexture;
  /** Closeness to water, 0..1, smoothed. Decides where beaches are. */
  shore: DataTexture;
  /** Soft shade from tree crowns, in quarter-tile steps. */
  canopy: DataTexture;
  /** Street lamps with power: position of the head in its tile and place in the switching order. */
  lamp: DataTexture;
}

export const PRESENT = 16;
/** Subway tunnels only: somebody rides here. */
export const IN_USE = 32;

/** Bits of the flags channel. */
export const GroundFlag = {
  rubble: 1,
  built: 2,
  pipeDry: 8,
  highlight: 16,
  refused: 32,
  flooded: 64,
  bridge: 128,
} as const;

function tileTexture(): DataTexture {
  const t = new DataTexture(new Uint8Array(TILES * 4), SIZE, SIZE, RGBAFormat, UnsignedByteType);
  t.magFilter = NearestFilter;
  t.minFilter = NearestFilter;
  return t;
}

export function createTileTextures(): TileTextures {
  const height = new DataTexture(new Uint8Array(VSIZE * VSIZE), VSIZE, VSIZE, RedFormat, UnsignedByteType);
  height.magFilter = LinearFilter;
  height.minFilter = LinearFilter;
  height.unpackAlignment = 1;
  const shore = new DataTexture(new Uint8Array(TILES), SIZE, SIZE, RedFormat, UnsignedByteType);
  shore.magFilter = LinearFilter;
  shore.minFilter = LinearFilter;
  shore.unpackAlignment = 1;
  const canopy = new DataTexture(new Uint8Array(TILES * 16), SIZE * 4, SIZE * 4, RedFormat, UnsignedByteType);
  canopy.magFilter = LinearFilter;
  canopy.minFilter = LinearFilter;
  const lamp = tileTexture();
  return { net: tileTexture(), ground: tileTexture(), overlay: tileTexture(), lamp, height, shore, canopy };
}

export const bytesOf = (t: DataTexture): Uint8Array => t.image.data as Uint8Array;

/** Overlap the soft footprints of neighbouring trees without drawing extra ground geometry. */
export function shadeCanopy(texture: DataTexture, x: number, z: number, scale: number): void {
  const data = bytesOf(texture);
  const width = texture.image.width;
  const cx = x * 4 - 0.5;
  const cz = z * 4 - 0.5;
  const r = 2.85 * scale;
  for (let j = Math.max(0, Math.ceil(cz - r)); j <= Math.min(width - 1, cz + r); j++) {
    for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(width - 1, cx + r); i++) {
      const falloff = Math.max(0, 1 - ((i - cx) ** 2 + (j - cz) ** 2) / (r * r));
      const p = i + j * width;
      data[p] += (255 - data[p]) * falloff * falloff;
    }
  }
}

export function createMistTexture(): DataTexture {
  const t = new DataTexture(new Uint8Array(VSIZE * VSIZE * 4), VSIZE, VSIZE);
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  return t;
}

/** Mean, or lowest value, of all vertices up to `reach` away in x and y. */
function around(from: Float32Array, reach: number, lowest = false): Float32Array {
  let a = from;
  for (const step of [1, VSIZE]) {
    const out = new Float32Array(a.length);
    for (let v = 0; v < a.length; v++) {
      const place = step === 1 ? v % VSIZE : Math.floor(v / VSIZE);
      let sum = 0;
      let least = Infinity;
      for (let k = Math.max(-reach, -place); k <= Math.min(reach, SIZE - place); k++) {
        const near = a[v + k * step];
        sum += near;
        if (near < least) least = near;
      }
      out[v] = lowest ? least : sum / (Math.min(reach, SIZE - place) + Math.min(reach, place) + 1);
    }
    a = out;
  }
  return a;
}

/** Red: height of the ground or water. Green: the same without bumps. Blue: how readily morning mist gathers there. */
export function paintMist(texture: DataTexture, height: Uint8Array, stream: Uint8Array): void {
  const land = Float32Array.from(height, (h) => Math.max(SEA_LEVEL - 0.3, h));
  const wet = land.map((h, v) => {
    const tile = tileAt(Math.min(v % VSIZE, SIZE - 1), Math.min(Math.floor(v / VSIZE), SIZE - 1));
    return h < SEA_LEVEL ? 1 : stream[tile] ? 2.5 : 0;
  });
  const level = around(around(land, 4), 4);
  const low = around(around(land, 4, true), 4);
  const damp = around(around(wet, 3), 3);
  const data = bytesOf(texture);
  for (let v = 0; v < land.length; v++) {
    const [x, y] = [v % VSIZE, Math.floor(v / VSIZE)];
    // It loves water and avoids what rises above its surroundings. It ends before the edge of the map does.
    const ready = 0.47 + 0.43 * Math.min(1, damp[v]) - 0.09 * (level[v] - low[v]);
    data[v * 4] = 8 * land[v];
    data[v * 4 + 1] = 8 * level[v];
    data[v * 4 + 2] = 255 * clamp(ready, 0, 1) * Math.min(1, Math.min(x, y, SIZE - x, SIZE - y) / 3);
  }
  texture.needsUpdate = true;
}
