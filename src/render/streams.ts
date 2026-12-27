import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial } from "three";
import { NEXT, SEA_LEVEL, SIZE, TILES, xOf, yOf } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import { highest, isWet, surfaceHeight } from "../sim/terrain.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { NOISE } from "./glsl.ts";
import type { SharedUniforms } from "./uniforms.ts";

/** Points per tile along a river. */
const DETAIL = 12;
/** Ledges per terrain step. A slope becomes a cascade of this many small falls. */
const LEDGES = 3;
/** Positions across the river in half widths. Water reaches to 1, the bank to the outer value. */
const ACROSS = [-1.6, -1, -0.5, 0, 0.5, 1, 1.6] as const;

export interface Stone {
  x: number;
  z: number;
  size: number;
  turn: number;
}

/** One river from its source to the sea, or to the river it joins. Coordinates are map positions. */
interface Course {
  points: [number, number][];
  /** Number of stream tiles that drain through each point. */
  drained: number[];
  joins: boolean;
  /** Number of stream tiles on this course. */
  stream: number;
}

/**
 * Follows the stream tiles downhill. Rivers are found from the mouth upwards, lowest ground first, so
 * water takes the natural way out even where the player has drawn loops.
 */
export function findCourses(height: Uint8Array, stream: Uint8Array): Course[] {
  const down = new Int32Array(TILES).fill(-2);
  const order: number[] = [];
  const buckets: number[][] = Array.from({ length: 33 }, () => []);
  const levelOf = (t: number) => highest(height, xOf(t), yOf(t));
  const spread = () => {
    for (let level = 0; level < buckets.length; level++) {
      const bucket = buckets[level];
      for (let i = 0; i < bucket.length; i++) {
        const t = bucket[i];
        order.push(t);
        for (let d = 0; d < 4; d++) {
          const n = NEXT[t * 4 + d];
          if (n < 0 || !stream[n] || down[n] !== -2) continue;
          down[n] = t;
          buckets[Math.max(level, levelOf(n))].push(n);
        }
      }
      bucket.length = 0;
    }
  };
  for (let t = 0; t < TILES; t++) {
    if (!stream[t]) continue;
    for (let d = 0; d < 4 && down[t] === -2; d++) {
      const n = NEXT[t * 4 + d];
      if (n >= 0 && isWet(height, xOf(n), yOf(n))) down[t] = n;
    }
    if (down[t] !== -2) buckets[levelOf(t)].push(t);
  }
  spread();
  // Streams without a way to the sea end at their lowest tile.
  const inland = [...stream.keys()]
    .filter((t) => stream[t] && down[t] === -2)
    .sort((a, b) => levelOf(a) - levelOf(b) || a - b);
  for (const t of inland) {
    if (down[t] !== -2) continue;
    down[t] = -1;
    buckets[levelOf(t)].push(t);
    spread();
  }

  const drained = new Int32Array(TILES);
  const steps = new Int32Array(TILES);
  const hasInflow = new Uint8Array(TILES);
  for (const t of order) steps[t] = down[t] >= 0 ? steps[down[t]] + 1 : 0;
  for (let i = order.length - 1; i >= 0; i--) {
    const t = order[i];
    drained[t]++;
    if (down[t] < 0) continue;
    drained[down[t]] += drained[t];
    hasInflow[down[t]] = 1;
  }

  const placed = new Map<number, [number, number]>();
  const sources = order.filter((t) => !hasInflow[t]).sort((a, b) => steps[b] - steps[a] || a - b);
  return sources.map((source) => {
    const tiles: number[] = [];
    let t = source;
    while (t >= 0 && stream[t] && !placed.has(t)) {
      tiles.push(t);
      t = down[t];
    }
    const joins = t >= 0 && placed.has(t);
    const points = tiles.map((n): [number, number] => [xOf(n) + 0.5 + sway(n, 1), yOf(n) + 0.5 + sway(n, 2)]);
    if (joins) points.push(placed.get(t)!);
    else if (t >= 0) points.push(...mouth(height, t));
    // A pond of a single tile still needs a direction.
    if (points.length === 1) points.push([points[0][0] + 0.35, points[0][1] + 0.2]);
    smooth(points);
    tiles.forEach((n, i) => {
      placed.set(n, points[i]);
    });
    return {
      points,
      drained: points.map((_, i) => drained[tiles[Math.min(i, tiles.length - 1)]]),
      joins,
      stream: tiles.length,
    };
  });
}

/**
 * Leads a river from the first wet tile into open water. A shore tile may have only one corner below the
 * sea, so stopping in its middle would end the river on the beach.
 */
function mouth(height: Uint8Array, tile: number): [number, number][] {
  const depthOf = (t: number) => surfaceHeight(height, xOf(t) + 0.5, yOf(t) + 0.5);
  const points: [number, number][] = [];
  let t = tile;
  for (let i = 0; i < 4; i++) {
    points.push([xOf(t) + 0.5, yOf(t) + 0.5]);
    if (depthOf(t) < SEA_LEVEL - 0.6) break;
    let next = t;
    for (let d = 0; d < 4; d++) {
      const n = NEXT[t * 4 + d];
      if (n >= 0 && depthOf(n) < depthOf(next)) next = n;
    }
    if (next === t) break;
    t = next;
  }
  return points;
}

const sway = (tile: number, salt: number): number => (hash2(tile, salt, 5) - 0.5) * 0.2;

/** Averages neighbouring points. A staircase of tiles becomes a straight diagonal. */
function smooth(points: [number, number][]): void {
  for (let pass = 0; pass < 2; pass++) {
    const old = points.map(([x, y]) => [x, y]);
    for (let i = 1; i < points.length - 1; i++) {
      points[i][0] = old[i - 1][0] / 4 + old[i][0] / 2 + old[i + 1][0] / 4;
      points[i][1] = old[i - 1][1] / 4 + old[i][1] / 2 + old[i + 1][1] / 4;
    }
  }
}

function curve(p: readonly [number, number][], i: number, t: number, axis: 0 | 1): number {
  const a = p[Math.max(0, i - 1)][axis];
  const b = p[i][axis];
  const c = p[Math.min(p.length - 1, i + 1)][axis];
  const d = p[Math.min(p.length - 1, i + 2)][axis];
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

/** Rivers as ribbons on the terrain, with real ledges on slopes. */
export class Streams {
  readonly mesh: Mesh<BufferGeometry>;
  /** Rocks along the cascades, drawn together with the trees. */
  stones: Stone[] = [];
  private shownHeight = new Uint8Array(0);
  private shownStream = new Uint8Array(0);

  constructor(shared: SharedUniforms) {
    this.mesh = new Mesh(new BufferGeometry(), createStreamMaterial(shared));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0.5;
  }

  /** Rebuilds the ribbons if the land or the streams have changed. */
  update(height: Uint8Array, stream: Uint8Array): void {
    const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
    if (same(height, this.shownHeight) && same(stream, this.shownStream)) return;
    this.shownHeight = height.slice();
    this.shownStream = stream.slice();
    this.stones = [];
    const position: number[] = [];
    const flow: number[] = [];
    const fade: number[] = [];
    const index: number[] = [];
    for (const course of findCourses(height, stream)) this.ribbon(height, course, position, flow, fade, index);
    this.mesh.geometry.dispose();
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("flow", new BufferAttribute(new Float32Array(flow), 4));
    g.setAttribute("fade", new BufferAttribute(new Float32Array(fade), 1));
    g.setIndex(index);
    g.computeVertexNormals();
    this.mesh.geometry = g;
  }

  private ribbon(
    height: Uint8Array,
    course: Course,
    position: number[],
    flow: number[],
    fade: number[],
    index: number[],
  ): void {
    const { points, drained, joins } = course;
    const land = (x: number, z: number) =>
      surfaceHeight(height, Math.min(SIZE - 0.001, Math.max(0, x)), Math.min(SIZE - 0.001, Math.max(0, z)));
    const total = (points.length - 1) * DETAIL;
    const first = position.length / 3;
    let foam = 0;
    let rough = 0;
    let before = Number.NaN;
    for (let s = 0; s <= total; s++) {
      const i = Math.min(points.length - 2, Math.floor(s / DETAIL));
      const t = s / DETAIL - i;
      const x = curve(points, i, t, 0);
      const z = curve(points, i, t, 1);
      let dx = curve(points, i, Math.min(1, t + 0.05), 0) - curve(points, i, Math.max(0, t - 0.05), 0);
      let dz = curve(points, i, Math.min(1, t + 0.05), 1) - curve(points, i, Math.max(0, t - 0.05), 1);
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;

      // Water stands level behind each ledge and then drops to the next one.
      const y = (Math.ceil(land(x, z) * LEDGES - 0.02) / LEDGES) * STEP;
      const drop = before - y;
      foam = drop > 0.02 ? 1 : foam * 0.7;
      rough = drop > 0.02 ? 1 : rough * 0.93;
      before = y;

      const along = s / DETAIL;
      const volume = drained[i] * (1 - t) + drained[i + 1] * t;
      // A spring starts as a trickle.
      const start = Math.min(1, 0.2 + along * 0.4);
      const half = (0.2 + 0.1 * Math.min(1, volume / 70)) * start;
      const end = joins ? Math.min(1, (total - s) / (DETAIL * 0.6)) : 1;
      const sea = Math.min(1, Math.max(0, (y - WATER_Y + 0.12) / 0.16));
      for (const v of ACROSS) {
        const px = x - dz * half * v;
        const pz = z + dx * half * v;
        const ground = land(px, pz) * STEP;
        const isBank = Math.abs(v) > 1;
        position.push(px, isBank ? ground + 0.006 : Math.max(y, ground) + 0.014, pz);
        flow.push(along, v, foam, rough);
        fade.push(Math.min(1, along * 1.5) * end * sea);
      }
      if (drop > 0.02 && y > WATER_Y) this.placeStones(x, z, dx, dz, half, s);
      if (s === 0) continue;
      const w = ACROSS.length;
      const row = first + s * w;
      for (let k = 0; k < w - 1; k++)
        index.push(row - w + k, row - w + k + 1, row + k, row - w + k + 1, row + k + 1, row + k);
    }
  }

  private placeStones(x: number, z: number, dx: number, dz: number, half: number, salt: number): void {
    const key = Math.floor(x * 16) * 4096 + Math.floor(z * 16);
    for (const side of [-1, 1]) {
      const r = hash2(key, side, salt);
      if (r < 0.25) continue;
      const v = side * (half + 0.03 + 0.07 * hash2(key, side, 3));
      this.stones.push({ x: x - dz * v, z: z + dx * v, size: 0.07 + 0.09 * hash2(key, side, 4), turn: r * 6 });
    }
  }
}

function createStreamMaterial(shared: SharedUniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 flow;\nattribute float fade;\nvarying vec4 vFlow;\nvarying float vFade;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFlow = flow;\nvFade = fade;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform float uTime;
uniform float uNight;
uniform vec3 uSky;
varying vec4 vFlow;
varying float vFade;
${NOISE}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
// Position along the river and across it. Both run on without seams from source to mouth, and the
// speeds are constant, because a speed that changes along the way would tear the pattern apart.
float along = vFlow.x;
float across = vFlow.y;
float foam = vFlow.z;
float rough = vFlow.w;
float ragged = (vnoise(vec2(along * 3.1, across * 0.6 + 9.0)) - 0.5) * 0.3;
float edge = abs(across) + ragged * smoothstep(0.6, 1.0, abs(across));
float soft = max(fwidth(across), 0.02);
float wet = 1.0 - smoothstep(0.98 - soft, 0.98 + soft, edge);

float slow = vnoise(vec2(across * 2.2, along * 1.3 - uTime * 0.45));
float ripple = vnoise(vec2(across * 6.0 + 4.0, along * 3.6 - uTime * 0.7));
vec3 water = mix(vec3(0.06, 0.27, 0.36), vec3(0.15, 0.43, 0.47), smoothstep(0.25, 1.0, edge) * 0.7 + slow * 0.35);
water = mix(water, uSky * 0.6, smoothstep(0.62, 0.8, ripple) * 0.22);

float rush = vnoise(vec2(across * 5.0, along * 2.6 - uTime * 2.1));
float spray = vnoise(vec2(across * 12.0 + 3.0, along * 8.0 - uTime * 3.4));
float white = smoothstep(0.62, 1.0, rush * 0.5 + spray * 0.3 + foam * 0.72);
white = max(white, smoothstep(0.7, 0.86, rush * 0.6 + spray * 0.4) * rough * 0.4);
white = max(white, smoothstep(0.8, 1.0, edge) * rough * 0.35 * spray);
water = mix(water, vec3(0.84, 0.92, 0.94), clamp(white, 0.0, 1.0));

float grain = vnoise(vec2(along * 11.0, across * 5.0));
vec3 sand = vec3(0.42, 0.36, 0.24) * (0.85 + 0.3 * grain);
vec3 rock = vec3(0.235, 0.225, 0.205) * (0.7 + 0.75 * grain);
vec3 bank = mix(sand, rock, smoothstep(0.1, 0.6, rough));
float shore = (1.0 - smoothstep(1.05, 1.55, edge + (grain - 0.5) * 0.25)) * mix(0.75, 1.0, rough);
diffuseColor = vec4(mix(bank, water, wet), max(wet, shore) * vFade);`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-stream";
  return material;
}
