import { DataTexture, LinearFilter, NearestFilter, RedFormat, RGBAFormat, UnsignedByteType } from "three";
import { SIZE, TILES, VSIZE } from "../sim/grid.ts";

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
