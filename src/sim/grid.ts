/** Map dimensions and index helpers. Tiles are SIZE x SIZE, terrain vertices VSIZE x VSIZE. */
export const SIZE = 128;
export const VSIZE = SIZE + 1;
export const TILES = SIZE * SIZE;

export const MAX_HEIGHT = 31;
export const SEA_LEVEL = 8;

/** Direction bits, also used as connection masks. Order: north (-y), east (+x), south (+y), west (-x). */
export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

export const tileAt = (x: number, y: number): number => y * SIZE + x;
export const vertexAt = (x: number, y: number): number => y * VSIZE + x;
export const inMap = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SIZE && y < SIZE;
export const xOf = (tile: number): number => tile % SIZE;
export const yOf = (tile: number): number => (tile - (tile % SIZE)) / SIZE;

/** Tile indices of the four neighbours in direction order, -1 outside the map. */
export const NEXT = new Int32Array(TILES * 4);
for (let t = 0; t < TILES; t++) {
  for (let d = 0; d < 4; d++) {
    const x = xOf(t) + DX[d];
    const y = yOf(t) + DY[d];
    NEXT[t * 4 + d] = inMap(x, y) ? tileAt(x, y) : -1;
  }
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Inclusive tile rectangle spanned by two tiles, clipped to the map. */
export function rectOf(ax: number, ay: number, bx: number, by: number): Rect {
  return {
    x0: clamp(Math.min(ax, bx), 0, SIZE - 1),
    y0: clamp(Math.min(ay, by), 0, SIZE - 1),
    x1: clamp(Math.max(ax, bx), 0, SIZE - 1),
    y1: clamp(Math.max(ay, by), 0, SIZE - 1),
  };
}

export function* tilesIn(r: Rect): Generator<number> {
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) yield tileAt(x, y);
}
