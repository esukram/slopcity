import { DataTexture, LinearFilter } from "three";
import { SIZE, TILES } from "../sim/grid.ts";
import { valueNoise } from "../sim/rng.ts";
import type { SharedUniforms } from "./uniforms.ts";

/** Fires of `tall` buildings burn too far up to light the ground like the others do. */
export type Fire = { x: number; y: number; z: number; radius: number; tall: boolean };

/** Tiles that the light of a fire reaches. */
const REACH = 4;

/**
 * Light of fires, a texel per tile: red and blue point to the source, green is its height, alpha the root of the strength.
 * Fires of tall buildings have the second half to themselves, so that neither kind moves the height of the other.
 */
export function createFireTexture(width = SIZE, height = SIZE * 2): DataTexture {
  const t = new DataTexture(new Uint8ClampedArray(width * height * 4), width, height);
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** `fireLight` gives the light that fires cast on a point of the city, with its normal as the camera sees it. */
export const FIRE_LIGHT = /* glsl */ `
uniform sampler2D tFire;
uniform float uFire;
float fireHeat(vec3 at, vec3 side, float row) {
  // The clamp keeps the filter from blending the two halves.
  vec4 fire = texture2D(tFire, vec2(at.x, row + clamp(at.z, 0.5, ${SIZE - 0.5})) / vec2(${SIZE}.0, ${SIZE * 2}.0));
  if (fire.a == 0.0) return 0.0;
  float rise = fire.g * 25.5 - at.y;
  // Walls that face the fire catch the most. The others only get what their surroundings throw back.
  float facing = 0.25 + dot(side, vec3(1.6 * fire.r - 0.8, clamp(rise, -0.4, 0.3), 1.6 * fire.b - 0.8));
  // Higher than a house, a fire leaves the ground below it dark, most of all close by. Smoke above it glows further up.
  float high = max(rise - 0.9, -0.15 * rise);
  float heat = fire.a * fire.a;
  return heat * max(0.08, facing) / (1.0 + 120.0 * heat * high * high);
}
vec3 fireLight(vec3 at, vec3 normal) {
  vec3 side = normal * mat3(viewMatrix);
  return uFire * (fireHeat(at, side, 0.0) + fireHeat(at, side, ${SIZE}.0)) * vec3(1.0, 0.28, 0.03);
}`;

/** Lets the light of every fire grow, flicker and die down. */
export class FireLight {
  readonly glows = new Map<number, Fire & { level: number }>();
  /** Per tile the sums of direction, height, strength and flicker. */
  private readonly sums = new Float32Array(TILES * 10);

  constructor(private readonly shared: SharedUniforms) {}

  update(dt: number, fires: readonly Fire[]): void {
    const { uTime, uNight, uFlatten, uUnderground, uFire, tFire } = this.shared;
    uFire.value = 0;
    if (fires.length + this.glows.size === 0) return;
    const burning = new Map(fires.map((f) => [Math.round(f.x * 8) + Math.round(f.z * 8) * 1024, f]));
    for (const [key, f] of burning) this.glows.set(key, { ...f, level: this.glows.get(key)?.level ?? 0 });
    for (const [key, g] of this.glows) {
      const on = burning.has(key);
      // It aims a little below zero, so that the last of the light fades out as well.
      g.level += ((on ? 1 : -0.02) - g.level) * (1 - Math.exp(-dt * (on ? 4 : 3.2)));
      if (g.level < 0) this.glows.delete(key);
    }
    // Overlays and the underground view hide the flames at the same moment.
    if (this.glows.size === 0 || Math.max(uFlatten.value, uUnderground.value) >= 0.5) return;
    uFire.value = 1.5 + 54 * uNight.value ** 0.8;
    const sums = this.sums.fill(0);
    for (const [key, g] of this.glows) {
      // Every fire has a row of its own in the noise, so neighbours never flicker in step.
      const noise = (pace: number, kind: number) => valueNoise(uTime.value * pace, key, kind);
      const flicker = 0.2 + 0.8 * noise(0.9, 1) + 0.8 * noise(6.7, 2);
      // Squared, because the eye would see a linear start as a jump.
      const power = g.level * g.level * (0.4 + 1.8 * g.radius);
      // The flames dance, so the light comes from a slightly different place all the time.
      const x = g.x + 0.3 * (noise(3.1, 3) - 0.5);
      const z = g.z + 0.3 * (noise(3.7, 4) - 0.5);
      for (let j = Math.max(0, Math.floor(z - REACH - 0.5)); j < Math.min(SIZE, z + REACH + 0.5); j++) {
        for (let i = Math.max(0, Math.floor(x - REACH - 0.5)); i < Math.min(SIZE, x + REACH + 0.5); i++) {
          const dx = x - i - 0.5;
          const dz = z - j - 0.5;
          const far = dx * dx + dz * dz;
          // A trace even beyond the reach, so that the filter never blends in a direction or height of nothing.
          const light = (power * Math.max(1e-4, 1 - far / (REACH * REACH)) ** 2) / (1 + 6 * far);
          // A wide fire lights its own walls and what stands close to it from many sides.
          const aim = light / Math.sqrt(far + 0.2 + 4 * g.radius * g.radius);
          const p = (i + (g.tall ? j + SIZE : j) * SIZE) * 5;
          sums[p] += dx * aim;
          sums[p + 1] += light * g.y;
          sums[p + 2] += dz * aim;
          sums[p + 3] += light;
          sums[p + 4] += light * flicker;
        }
      }
    }
    const data = tFire.value.image.data as Uint8ClampedArray;
    for (let t = 0, p = 0; t < data.length; t += 4, p += 5) {
      const heat = sums[p + 3];
      data[t + 3] = 0;
      if (heat === 0) continue;
      data[t] = 127.5 + (127.5 * sums[p]) / heat;
      // Kept until it is clearly another one, or the light would jump back and forth between two steps.
      const height = (10 * sums[p + 1]) / heat + 5;
      if (Math.abs(height - data[t + 1]) > 1) data[t + 1] = height;
      data[t + 2] = 127.5 + (127.5 * sums[p + 2]) / heat;
      // Many fires add up to one large light, but not to a white one, and it flickers no less than a small one.
      data[t + 3] = 255 * Math.sqrt(sums[p + 4] / (1 + 6 * heat));
    }
    tFire.value.needsUpdate = true;
  }
}
