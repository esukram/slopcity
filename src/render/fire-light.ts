import { DataTexture, LinearFilter } from "three";
import { SIZE, TILES } from "../sim/grid.ts";
import { valueNoise } from "../sim/rng.ts";
import type { SharedUniforms } from "./uniforms.ts";

export type Fire = { x: number; y: number; z: number; radius: number };

/** Tiles that the light of a fire reaches. */
const REACH = 4.5;

/** Light of fires, a texel per tile: red and blue point to the source, green is its height, alpha the root of the strength. */
export function createFireTexture(): DataTexture {
  const t = new DataTexture(new Uint8ClampedArray(TILES * 4), SIZE, SIZE);
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** `fireLight` gives the light that fires cast on a point of the city. */
export const FIRE_LIGHT = /* glsl */ `
uniform sampler2D tFire;
uniform float uFire;
vec3 fireLight(vec3 at, vec3 normal) {
  vec4 fire = texture2D(tFire, at.xz / ${SIZE}.0);
  float rise = fire.g * 25.5 - at.y;
  // Walls that face the fire catch the most. Roofs above it catch nothing.
  float facing = 0.35 + dot(normal, vec3(1.3 * fire.r - 0.65, clamp(rise, -0.4, 0.4), 1.3 * fire.b - 0.65));
  float heat = fire.a * fire.a * max(0.0, facing) * max(0.0, 1.0 - 0.2 * abs(rise));
  return uFire * heat * vec3(1.0, 0.27 + 0.1 * heat, 0.05);
}`;

/** Lets the light of every fire grow, flicker and die down. */
export class FireLight {
  readonly glows = new Map<string, Fire & { level: number }>();
  private readonly heat = new Float32Array(TILES);

  constructor(private readonly shared: SharedUniforms) {}

  update(dt: number, fires: readonly Fire[]): void {
    const { uTime, uNight, uFlatten, uUnderground, uFire, tFire } = this.shared;
    const burning = new Map(fires.map((f) => [`${f.x},${f.z}`, f]));
    for (const [key, f] of burning) if (!this.glows.has(key)) this.glows.set(key, { ...f, level: 0 });
    uFire.value = this.glows.size && (1 - uFlatten.value) * (1 - uUnderground.value) * (0.4 + 8 * uNight.value);
    if (this.glows.size === 0) return;
    const data = (tFire.value.image.data as Uint8ClampedArray).fill(0);
    const heat = this.heat.fill(0);
    for (const [key, g] of this.glows) {
      const on = burning.has(key);
      g.level += ((on ? 1 : 0) - g.level) * (1 - Math.exp(-dt * (on ? 3 : 1.7)));
      if (!on && g.level < 0.004) this.glows.delete(key);
      // Every fire has a row of its own in the noise, so neighbours never flicker in step.
      const own = Math.round(g.x * 8) + Math.round(g.z * 8) * 1024;
      const noise = (pace: number, kind: number) => valueNoise(uTime.value * pace, own, kind);
      const power = g.level * (0.4 + 1.8 * g.radius) * (0.4 + 0.7 * noise(0.9, 1) + 0.55 * noise(6.7, 2));
      // The flames dance, so the light comes from a slightly different place all the time.
      const x = g.x + 0.3 * (noise(3.1, 3) - 0.5);
      const z = g.z + 0.3 * (noise(3.7, 4) - 0.5);
      for (let j = Math.max(0, Math.ceil(z - REACH - 0.5)); j < Math.min(SIZE, z + REACH - 0.5); j++) {
        for (let i = Math.max(0, Math.ceil(x - REACH - 0.5)); i < Math.min(SIZE, x + REACH - 0.5); i++) {
          const dx = x - i - 0.5;
          const dz = z - j - 0.5;
          const far = dx * dx + dz * dz;
          if (far >= REACH * REACH) continue;
          const light = (power * (1 - far / (REACH * REACH)) ** 2) / (1 + 2.4 * far);
          const t = i + j * SIZE;
          heat[t] += light;
          const share = light / heat[t];
          const unit = 127.5 / Math.sqrt(far + 0.2);
          data[t * 4] += (127.5 + dx * unit - data[t * 4]) * share;
          data[t * 4 + 1] += ((g.y + 0.5) * 10 - data[t * 4 + 1]) * share;
          data[t * 4 + 2] += (127.5 + dz * unit - data[t * 4 + 2]) * share;
          // Many fires add up to one large light, but not to a white one.
          data[t * 4 + 3] = 255 * Math.sqrt(heat[t] / (1 + heat[t]));
        }
      }
    }
    tFire.value.needsUpdate = true;
  }
}
