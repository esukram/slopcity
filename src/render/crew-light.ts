import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import { SIZE, tileAt } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import type { SharedUniforms } from "./uniforms.ts";

type Post = { x: number; y: number; z: number };
/** A point of the light map in reach of a beacon: its texel, how far away it is, and how much light can arrive. */
type Spot = { at: number; dx: number; dz: number; far: number; light: number };
type Beacon = Post & { level: number; spots: Spot[] };

/** Tiles that the light of a beacon reaches. */
const REACH = 4.5;
/** Texels of the light map per tile, and along each of its sides. */
const FINE = 2;
export const CREW_MAP = SIZE * FINE;
/** Beacons with a glow of their own. */
const MOST = 128;
/**
 * `crewLight` adds the light that beacons throw on a point of the city to what is `seen` there, of which `lamps` glows by itself.
 * In the map, red and green point to the source and tell how far it is, blue is its height, alpha the root of its strength.
 */
export const CREW_LIGHT = /* glsl */ `
uniform sampler2D tCrew;
uniform float uCrew;
vec3 crewLight(vec3 seen, vec3 lamps, vec3 at, vec3 normal, vec3 paint) {
  vec4 beam = texture2D(tCrew, at.xz / ${SIZE}.0);
  if (beam.a < 0.02) return seen;
  vec2 to = (beam.rg - 0.5) * ${(2 * REACH).toFixed(1)};
  float far = length(to);
  // Walls that face the vehicle catch the most, those that face away nothing. Squared, so that no crest of the land shows as an edge.
  float facing = max(0.0, 0.43 + 0.57 * dot(vec2(dot(normal, viewMatrix[0].xyz), dot(normal, viewMatrix[2].xyz)), to) / (far + 0.3));
  // The beam is flat: it climbs walls only further away, and it stays off the water below a bridge and the cut edge of the map.
  float rise = at.y - 25.5 * beam.b + 0.15;
  float high = max(0.0, abs(rise) - 0.35 - 0.3 * far);
  float power = uCrew * beam.a * beam.a * facing * facing * clamp(1.25 + 0.5 * rise, 0.0, 1.0);
  vec3 light = power * vec3(0.05, 0.23, 1.0) * (0.5 * paint + dot(paint, vec3(0.17)));
  light /= 1.0 + 5.0 * high + light.b;
  // Blue outshines the warm light of dusk and fire on the same wall, or both would add up to pink. Lit windows stay as they are.
  return seen + light - light.b * vec3(0.8, 0.35, 0.0) * max(seen - lamps, 0.0);
}`;

/** Lets the beacons of fire engines and patrol cars sweep over their surroundings. */
export class CrewLight {
  /** Soft glow around the light bars. */
  readonly glow: Points<BufferGeometry, ShaderMaterial>;
  private readonly beacons = new Map<number, Beacon>();
  private posts = new Set<number>();
  /** Per texel the sums of direction, height and strength. */
  private readonly sums = new Float32Array(CREW_MAP * CREW_MAP * 4);

  constructor(private readonly shared: SharedUniforms) {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(MOST * 3), 3));
    g.setAttribute("light", new BufferAttribute(new Float32Array(MOST * 2), 2));
    const material = new ShaderMaterial({
      uniforms: { ...shared, uScale: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
attribute vec2 light;
uniform float uScale;
varying vec2 vLight;
void main() {
  vLight = light * clamp(80.0 / uScale, 0.45, 1.0);
  // In front of the vehicle and the road, but behind whatever stands before them.
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0) + vec4(0.0, 0.0, 0.4, 0.0));
  gl_PointSize = max(0.8 * uScale, 16.0);
}`,
      fragmentShader: /* glsl */ `
varying vec2 vLight;
void main() {
  vec2 p = 2.0 * gl_PointCoord - 1.0;
  float left = max(0.0, 1.0 - dot(p, p));
  gl_FragColor = vec4(vLight.x * vec3(0.03, 0.17, 0.8) + vLight.y * vec3(0.7, 0.015, 0.01), left * left * (0.2 + 0.8 * left * left * left));
  #include <colorspace_fragment>
}`,
    });
    this.glow = new Points(g, material);
    this.glow.frustumCulled = false;
  }

  clear(): void {
    this.beacons.clear();
    (this.shared.tCrew.value.image.data as Uint8ClampedArray).fill(0);
  }

  /** Takes over where the light bars of the crews are. `topOf` gives the height of the building on a tile, if any. */
  place(posts: readonly Post[], topOf: (tile: number) => number): void {
    const { beacons } = this;
    // Crews on the same tile share a light.
    this.posts = new Set(posts.map(keyOf));
    for (const p of posts) beacons.set(keyOf(p), { ...p, level: beacons.get(keyOf(p))?.level ?? 0, spots: [] });
    const tops = new Map<number, number>();
    const top = (x: number, z: number): number => {
      const tile = keyOf({ x, z });
      if (!tops.has(tile)) tops.set(tile, topOf(tile));
      return tops.get(tile)!;
    };
    for (const b of beacons.values()) b.spots = spotsOf(b, top);
  }

  /** Where the beam of a post points, in turns from the viewer. */
  turnOf(post: Post, azimuth: number): number {
    const phase = hash2(keyOf(post), 0, 19);
    // Less than one turn a second, and every crew keeps its own pace.
    const turn = phase + this.shared.uTime.value * (0.7 + 0.2 * ((phase * 7) % 1)) - azimuth / (2 * Math.PI);
    return turn - Math.floor(turn);
  }

  update(dt: number, azimuth: number, scale: number): void {
    const { uNight, uFlatten, uUnderground, uCrew, tCrew } = this.shared;
    const { beacons, sums } = this;
    const { geometry, material } = this.glow;
    uCrew.value = 0;
    geometry.setDrawRange(0, 0);
    if (beacons.size === 0) return;
    const data = tCrew.value.image.data as Uint8ClampedArray;
    // Only what is in reach, because the map is large.
    for (const { spots } of beacons.values()) for (const s of spots) sums.fill(0, s.at, s.at + 4);
    const night = uNight.value ** 0.8;
    let n = 0;
    for (const [key, b] of beacons) {
      const on = this.posts.has(key);
      // It aims a little below zero, so that the last of the light fades out as well.
      b.level += ((on ? 1 : -0.02) - b.level) * (1 - Math.exp(-dt * (on ? 4 : 3.2)));
      // Squared, because the eye would see a linear start as a jump.
      const power = Math.max(0, b.level) ** 2;
      const turn = 2 * Math.PI * this.turnOf(b, azimuth);
      const [ux, uz] = [Math.cos(turn + azimuth), Math.sin(turn + azimuth)];
      for (const s of b.spots) {
        // One wide beam with soft edges, and a little stray light all around.
        const light = power * s.light * (0.1 + Math.exp(5 * ((s.dx * ux + s.dz * uz) / s.far - 1)));
        sums[s.at] -= light * s.dx;
        sums[s.at + 1] -= light * s.dz;
        sums[s.at + 2] += light * b.y;
        sums[s.at + 3] += light;
      }
      const lamp = (side: number) => power * (0.12 + 0.88 * night) * Math.exp(2 * side * Math.cos(turn) - 2);
      geometry.getAttribute("position").setXYZ(n % MOST, b.x, b.y, b.z);
      geometry.getAttribute("light").setXY(n++ % MOST, lamp(1), 0.35 * lamp(-1));
    }
    for (const [key, { level, spots }] of beacons) {
      for (const { at } of spots) {
        const light = sums[at + 3] || 1e-9;
        data[at] = 127.5 * (1 + sums[at] / light / REACH);
        data[at + 1] = 127.5 * (1 + sums[at + 1] / light / REACH);
        // Kept until it is clearly another one, or it would jump back and forth between two steps.
        const height = (10 * sums[at + 2]) / light;
        if (Math.abs(height - data[at + 2]) > 0.7) data[at + 2] = height;
        data[at + 3] = 255 * Math.sqrt(light / (1 + 0.3 * light));
      }
      if (level < 0) beacons.delete(key);
    }
    // Overlays and the underground view hide it at the same moment as the light of fires.
    if (Math.max(uFlatten.value, uUnderground.value) >= 0.5) return;
    uCrew.value = 0.6 + 24 * night;
    material.uniforms.uScale.value = scale;
    geometry.setDrawRange(0, Math.min(n, MOST));
    for (const kept of [tCrew.value, ...Object.values(geometry.attributes)]) kept.needsUpdate = true;
  }
}

const keyOf = (p: Omit<Post, "y">) => tileAt(Math.floor(p.x), Math.floor(p.z));

/** What a beacon can light. The first building in its way is lit, and what lies behind that stays dark. */
function spotsOf({ x, y, z }: Post, top: (x: number, z: number) => number): Spot[] {
  const spots: Spot[] = [];
  const from = (middle: number) => Math.max(0, Math.floor((middle - REACH) * FINE));
  const to = (middle: number) => Math.min(CREW_MAP, (middle + REACH) * FINE);
  for (let j = from(z); j < to(z); j++) {
    for (let i = from(x); i < to(x); i++) {
      const [dx, dz] = [(i + 0.5) / FINE - x, (j + 0.5) / FINE - z];
      const far = Math.hypot(dx, dz);
      let open = far < REACH;
      for (let d = 0.4; d < far - 0.9 && open; d += 0.2) open = top(x + (dx / far) * d, z + (dz / far) * d) < y;
      // A trace is left in the dark, so that the filter never blends in a direction or height of nothing.
      const light = open ? (1 - (far / REACH) ** 2) ** 2 / (1 + 0.6 * far * far) : 0;
      spots.push({ at: (i + j * CREW_MAP) * 4, dx, dz, far, light: Math.max(1e-4, light) });
    }
  }
  return spots;
}
