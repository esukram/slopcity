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
}

export const PRESENT = 16;
/** Subway tunnels only: somebody rides here. */
export const IN_USE = 32;

/** Bits of the flags channel. */
export const GroundFlag = {
  rubble: 1,
  built: 2,
  lamps: 4,
  pipeDry: 8,
  highlight: 16,
  refused: 32,
  flooded: 64,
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
  return { net: tileTexture(), ground: tileTexture(), overlay: tileTexture(), height, shore };
}

export const bytesOf = (t: DataTexture): Uint8Array => t.image.data as Uint8Array;
