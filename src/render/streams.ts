import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial } from "three";
import { clamp, NEXT, SEA_LEVEL, SIZE, TILES, xOf, yOf } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import { highest, isWet, surfaceHeight } from "../sim/terrain.ts";
import { underClouds } from "./clouds.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { WATER_LIGHT } from "./glsl.ts";
import type { TileTextures } from "./tile-textures.ts";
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

  constructor(shared: SharedUniforms, tiles: TileTextures) {
    this.mesh = new Mesh(new BufferGeometry(), createStreamMaterial(shared, tiles));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // Let the last ripples fade over the sea (order 1) before the flood layer.
    this.mesh.renderOrder = 1.5;
  }

  /** Rebuilds the ribbons if the land or the streams have changed, and tells whether they have. */
  update(height: Uint8Array, stream: Uint8Array): boolean {
    const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
    if (same(height, this.shownHeight) && same(stream, this.shownStream)) return false;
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
    return true;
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
    let [lastX, lastZ] = points[0];
    const seed = Math.floor(lastX) + SIZE * Math.floor(lastZ);
    let lastSurface = land(lastX, lastZ) * STEP;
    let travel = 0;
    let bend = 0;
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

      // Round the lip of each shelf and thin the water towards the banks.
      const level = land(x, z);
      const bed = level * STEP;
      const ledge = Math.ceil(level * LEDGES - 0.02);
      const y = (ledge / LEDGES) * STEP;
      const clearance = y - bed;
      const lip = hash2(ledge, seed, 9);
      const lift = Math.min(clearance, (STEP / LEDGES - clearance) * (0.3 + 0.38 * lip));
      const drop = before - y;

      // Each lip feeds a short wake. The submerged bed can't stir up the flat sea.
      const surface = Math.max(bed + lift, WATER_Y);
      const fall = Math.max(0, lastSurface - surface) * clamp((surface - WATER_Y) / 0.18, 0, 1);
      const distance = Math.hypot(x - lastX, z - lastZ);
      const decay = Math.exp(-distance * (2.9 + 3.8 * hash2(ledge, seed, 7)));
      const upstream = rough;
      rough = Math.min(1, rough * decay + fall * (4.1 + 4.4 * lip));
      // Integrate travel time so a single moving pattern speeds up over falls and slows in pools.
      travel += distance / (0.32 + 0.72 * Math.sqrt(rough));
      lastX = x;
      lastZ = z;
      lastSurface = surface;
      before = y;

      const along = s / DETAIL;
      const volume = drained[i] * (1 - t) + drained[i + 1] * t;
      // A spring starts as a trickle. Fan out over the sea and lose the banks first.
      const start = Math.min(1, 0.2 + along * 0.4);
      const sea = clamp((WATER_Y - bed + 0.07) / 0.36, 0, 1);
      const half = (0.2 + 0.1 * Math.min(1, volume / 70) + clamp(WATER_Y - bed, 0, 0.22)) * start;
      const remaining = (total - s) / DETAIL;
      const opacity = Math.min(1, along * 1.5, sea > 0 ? remaining / 0.6 : 1) * (1 - sea);
      // Steer the current away from protruding stones, then let it return to midstream.
      bend *= decay;
      if (drop > 0.02 && y > WATER_Y) bend = clamp(bend + this.placeStones(x, z, dx, dz, half, s) * 1.6, -0.22, 0.22);
      for (const v of ACROSS) {
        const px = x - dz * half * v;
        const pz = z + dx * half * v;
        const ground = Math.max(land(px, pz) * STEP, WATER_Y);
        const isBank = Math.abs(v) > 1;
        const depth = Math.max(0, surface - ground) * (1 - 0.88 * v * v);
        position.push(px, ground + (isBank ? 0.006 : depth + 0.014), pz);
        flow.push(along, v + bend * Math.max(0, 1 - v * v), travel, (upstream + rough) * 0.5);
        // Carry the tributary across the receiving bank, tapering its own banks first.
        const end = joins ? clamp((remaining - 0.08 - 0.12 * v * v) / 0.2, 0, 1) : 1;
        fade.push(opacity * end * (Math.abs(v) >= 1 ? clamp((ground - WATER_Y) / 0.12, 0, 1) : 1));
      }
      if (s === 0) continue;
      const w = ACROSS.length;
      const row = first + s * w;
      for (let k = 0; k < w - 1; k++)
        index.push(row - w + k, row - w + k + 1, row + k, row - w + k + 1, row + k + 1, row + k);
    }
  }

  private placeStones(x: number, z: number, dx: number, dz: number, half: number, salt: number): number {
    const key = Math.floor(x * 16) * 4096 + Math.floor(z * 16);
    let bend = 0;
    for (const side of [-1, 1]) {
      const r = hash2(key, side, salt);
      if (r < 0.25) continue;
      const v = side * (half + 0.03 + 0.07 * hash2(key, side, 3));
      const size = 0.07 + 0.09 * hash2(key, side, 4);
      this.stones.push({ x: x - dz * v, z: z + dx * v, size, turn: r * 6 });
      bend += side * Math.max(0, half + size - Math.abs(v));
    }
    return bend;
  }
}

function createStreamMaterial(shared: SharedUniforms, tiles: TileTextures): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    // No slope factor: it grows as the view zooms out, until distant rivers cover the bridges.
    polygonOffsetUnits: -2,
  });
  material.onBeforeCompile = (shader) => {
    underClouds(shader, shared);
    shader.uniforms.tLamp = { value: tiles.lamp };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uTime;\nattribute vec4 flow;\nattribute float fade;\nvarying vec4 vFlow;\nvarying vec2 vFade;\nvarying vec2 vAt;",
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
// Keep the banks still while the centre of the sheet swells over each lip.
float swell = sin(7.0 * (flow.z - uTime) + flow.y * 1.5 + sin(flow.z * 4.0 - uTime * 3.2));
transformed.y += 0.011 * swell * flow.w * max(0.0, 1.0 - flow.y * flow.y);
vFlow = flow;
vAt = position.xz;
vFade = vec2(fade, 1.0 - smoothstep(0.0, 0.24, position.y - ${WATER_Y.toFixed(4)}));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform vec3 uSky;
varying vec4 vFlow;
varying vec2 vFade;
varying vec2 vAt;
${WATER_LIGHT}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
float along = vFlow.x;
float across = vFlow.y;
float travel = vFlow.z;
float rough = vFlow.w;
float ragged = (vnoise(vec2(along * 3.1, across * 0.6 + 9.0)) - 0.5) * 0.3;
float edge = abs(across) + ragged * smoothstep(0.6, 1.0, abs(across));
float soft = clamp(fwidth(across), 0.02, 0.32);
float wet = 1.0 - smoothstep(0.98 - soft, 0.98 + soft, edge);

// The centre runs ahead of the shallows. Slower eddies bend the faster threads of current.
float detail = 1.0 - smoothstep(0.014, 0.05, uPixel);
detail *= 1.0 - smoothstep(0.04, 0.10, fwidth(travel));
float eddy = vnoise(vec2(across * 1.6, travel * 2.4 - uTime * 1.7)) - 0.5;
vec2 p = vec2(across + eddy * 0.36, travel - uTime + across * across * 0.1 + eddy * 0.09);
float current = vnoise(p * vec2(2.4, 2.8));
p.x += (current - 0.5) * 0.24;
// Cross the two scales of ripples so the foam doesn't trace the noise grid.
mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
vec2 wave = turn * (p * vec2(6.5, 5.0)) + 4.0;
float ripple = vnoise(wave);
float spray = mix(0.5, vnoise((p * vec2(9.0, 17.0) + vec2(7.0, uTime * 2.8)) * turn), detail);
float light = current * 0.5 + ripple * 0.4 + spray * 0.1;
vec3 water = mix(vec3(0.027, 0.23, 0.32), vec3(0.09, 0.48, 0.47),
                 smoothstep(0.09, 1.04, light + edge * 0.16 + eddy * 0.18));
water *= 1.0 - 0.17 * smoothstep(0.77, 1.0, edge);
water = mix(water, uSky * 0.72, smoothstep(0.57, 0.84, light) * 0.29);
float lean = CALM;
#if NUM_DIR_LIGHTS > 0
  // Sample a fixed fraction of a ripple towards the sun, independent of pixel density.
  vec2 sun = mat2(dFdx(wave), dFdy(wave)) * directionalLights[0].direction.xy;
  float facing = ripple - vnoise(wave + sun * (0.28 / max(length(sun), 0.0001)));
  lean = mix(facing * 0.65, CALM, smoothstep(0.07, 0.17, fwidth(travel)));
  float glint = smoothstep(0.71, 0.99, light + facing * 0.8);
  water += glint * detail * (1.0 - uNight * 0.65) * (0.15 + rough * 0.26);
#endif
water = mix(water, vec3(0.14, 0.5, 0.47), vFade.y * 0.87);

// A pale wash below the lips, with white cores that gather and disperse in the current.
float boil = vnoise(vec2(across * 2.8 + eddy, along * 4.3 + current * 1.5));
float churn = smoothstep(0.09, 1.0, rough * (0.7 + boil * 0.6));
float plume = current * 0.23 + ripple * 0.35 + spray * 0.42 + eddy * 0.13;
water = mix(water, vec3(0.18, 0.63, 0.65), churn * smoothstep(0.22, 0.66, plume) * 0.63);
water = waterLight(water, lean, cloudShade(vAt).g);
float froth = smoothstep(0.49, 0.74, plume + boil * 0.074) * churn;
// Scatter bubbles along the plumes. Skew and bend their cells to avoid rows in the slower water.
vec2 bubbles = turn * (p * vec2(4.6, 20.0) + vec2(spray, ripple) * 0.62);
vec2 cell = floor(bubbles);
vec2 centre = 0.28 + 0.44 * vec2(hash12(cell), hash12(cell + 3.0));
float radius = 0.42 * hash12(cell + 8.0) - 0.13;
float footprint = length(fwidth(bubbles));
float aa = clamp(0.5 * footprint, 0.01, 0.25);
float bubble = 1.0 - smoothstep(radius - aa, radius + aa, length(fract(bubbles) - centre));
bubble *= smoothstep(0.15, 1.0, rough) * detail * smoothstep(0.18, 0.53, plume);
float white = max(froth * smoothstep(0.1, 0.84, spray), bubble * (1.0 - smoothstep(0.5, 1.2, footprint)));
water = mix(water, vec3(0.88, 0.99, 0.96), white);

float grain = vnoise(vec2(along * 11.0, across * 5.0));
vec3 sand = vec3(0.42, 0.36, 0.24) * (0.85 + 0.3 * grain);
vec3 rock = vec3(0.235, 0.225, 0.205) * (0.7 + 0.75 * grain);
vec3 bank = mix(sand, rock, smoothstep(0.1, 0.6, rough));
float shore = (1.0 - smoothstep(1.05, 1.55, edge + (grain - 0.5) * 0.25)) * mix(0.75, 1.0, rough);
totalEmissiveRadiance += wet * lampStreaks(vAt, ripple);
diffuseColor = vec4(mix(bank, water, wet), max(wet, shore) * vFade.x);`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-stream";
  return material;
}
