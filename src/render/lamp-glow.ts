import { DataTexture, RGBAIntegerFormat, UnsignedShortType } from "three";
import { clamp, SIZE, TILES, xOf, yOf } from "../sim/grid.ts";
import type { CityCamera } from "./camera.ts";
import { ELEVATION, STEP } from "./constants.ts";
import { bytesOf } from "./tile-textures.ts";
import type { SharedUniforms } from "./uniforms.ts";

/** Height of the light of a street lamp above the ground, and how far its glow reaches on screen. */
const HEAD = 0.4;
const REACH = 0.62;
/** Patches of the view per unit, and how many of them cover the whole map from every side. */
const FINE = 3;
const [WIDTH, HEIGHT] = [576, 384];

/** Up to four lamps for every patch of the view: the numbers of their tiles plus 1, for those whose glow reaches it. */
export function createGlowTexture(): DataTexture {
  const t = new DataTexture(new Uint16Array(WIDTH * HEIGHT * 4), WIDTH, HEIGHT, RGBAIntegerFormat, UnsignedShortType);
  t.internalFormat = "RGBA16UI";
  t.needsUpdate = true;
  return t;
}

/**
 * `lampGlow` gives the light that street lamps scatter into the air between a point of the map and the viewer.
 * It belongs to the surface behind it, so it fades softly in front of whatever stands in it, and nothing cuts it.
 */
export const LAMP_GLOW = /* glsl */ `
uniform highp usampler2D tGlow;
uniform vec4 uGlow;
vec3 lampGlow(vec3 at) {
  vec2 spot = gl_FragCoord.xy * uGlow.z + uGlow.xy;
  uvec4 near = texelFetch(tGlow, ivec2(spot), 0);
  // Seen from afar, the glow has no bright core that would shimmer.
  float tight = 140.0 / (1.0 + 800.0 * uPixel * uPixel);
  vec3 light = vec3(0.0);
  for (; near.x > 0u; near = uvec4(near.yzw, 0u)) {
    ivec2 cell = ivec2((near.xx - 1u) / uvec2(1, ${SIZE}) % ${SIZE}u);
    vec4 lamp = texelFetch(tLamp, cell, 0);
    vec3 d = mat3(viewMatrix) * (vec3(vec2(cell) + lamp.xy, lamp.w * ${((STEP * 255) / 8).toFixed(4)} + ${HEAD}).xzy - at);
    float far = dot(d.xy, d.xy);
    float left = max(0.0, 1.0 - far / ${(REACH * REACH).toFixed(4)});
    if (left == 0.0 || d.z < -0.3) continue;
    // Damp air drifts through the glow. Banks of mist spread it and dim its core.
    float damp = 0.1 * texture2D(tClouds, spot * vec2(0.012, 0.02) - uWind * vec2(0.011, 0.004)).r + 0.6 * haze;
    float core = (0.08 + 0.0032 * tight) * (1.0 - 0.4 * haze) / (1.0 + tight * far);
    light += streetLamp(lamp.z) * (core + damp * vec3(1.0, 0.85, 0.65)) * left * left * smoothstep(-0.3, 0.3, d.z);
  }
  return light * uGlow.w;
}`;

/** The patch of the view in which a point of the map lies. */
function place(x: number, y: number, z: number, azimuth: number): [number, number] {
  const [c, s] = [Math.cos(azimuth), Math.sin(azimuth)];
  const [dx, dz] = [x - SIZE / 2, z - SIZE / 2];
  const up = y * Math.cos(ELEVATION) - (dx * c + dz * s) * Math.sin(ELEVATION);
  return [(dx * s - dz * c) * FINE + WIDTH / 2, up * FINE + HEIGHT / 2];
}

/** Keeps the lists of `lampGlow`. They depend on the side from which the camera looks, not on where it is. */
export class LampGlow {
  private azimuth = Number.NaN;
  private version = 0;

  constructor(private readonly shared: SharedUniforms) {}

  update({ azimuth, target, zoom }: CityCamera, width: number, height: number, pixelRatio: number): void {
    const { uNight, uFlatten, uUnderground, tLamp, tGlow, uGlow } = this.shared;
    // Comes back slowly after an overlay, while the lamps rise again.
    const show = Math.max(0, 1 - 2 * Math.max(uFlatten.value, uUnderground.value));
    uGlow.value.w = uNight.value > 0 ? show : 0;
    if (uGlow.value.w === 0) return;
    const [u, v] = place(target.x, target.y, target.z, azimuth);
    const scale = FINE / zoom;
    uGlow.value.set(u - (width / 2) * scale, v - (height / 2) * scale, scale / pixelRatio, show);
    if (Math.abs(azimuth - this.azimuth) < 2e-4 && tLamp.value.version === this.version) return;
    this.azimuth = azimuth;
    this.version = tLamp.value.version;
    const lamps = bytesOf(tLamp.value);
    const lists = (tGlow.value.image.data as Uint16Array).fill(0);
    const reach = (REACH + 0.03) * FINE;
    for (let t = 0; t < TILES; t++) {
      if (!lamps[t * 4]) continue;
      const [dx, dz, , level] = lamps.subarray(t * 4);
      const [u, v] = place(xOf(t) + dx / 255, (level / 8) * STEP + HEAD, yOf(t) + dz / 255, azimuth);
      for (let j = Math.floor(v - reach); j <= v + reach; j++)
        for (let i = Math.floor(u - reach); i <= u + reach; i++) {
          if (Math.hypot(clamp(u, i, i + 1) - u, clamp(v, j, j + 1) - v) > reach) continue;
          const list = (i + j * WIDTH) * 4;
          const free = lists.subarray(list, list + 4).indexOf(0);
          if (free >= 0) lists[list + free] = t + 1;
        }
    }
    tGlow.value.needsUpdate = true;
  }
}
