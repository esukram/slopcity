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
  t.needsUpdate = true;
  return t;
}

/**
 * `lampGlow` gives the light that street lamps scatter into the air between a point of the map and the viewer, or a share.
 * It belongs to the surface behind it, so it fades softly in front of whatever stands in it, and nothing cuts it.
 */
export const LAMP_GLOW = /* glsl */ `
uniform highp usampler2D tGlow;
uniform vec4 uGlow;
vec3 lampGlow(vec3 at, float share, vec3 paint) {
  if (share == 0.0) return vec3(0.0);
  uvec4 near = texelFetch(tGlow, ivec2(gl_FragCoord.xy * uGlow.z + uGlow.xy), 0);
  // Seen from afar, the glow has no bright core that would shimmer.
  float tight = 140.0 / (1.0 + 800.0 * uPixel * uPixel);
  vec3 light = vec3(0.0);
  for (; near.x > 0u; near = uvec4(near.yzw, 0u)) {
    ivec2 cell = ivec2((near.xx - 1u) / uvec2(1, ${SIZE}) % ${SIZE}u);
    vec4 lamp = texelFetch(tLamp, cell, 0);
    vec3 d = mat3(viewMatrix) * (vec3(vec2(cell) + lamp.xy, lamp.w * ${((STEP * 255) / 8).toFixed(4)} + ${HEAD}).xzy - at);
    float far = dot(d.xy, d.xy);
    float left = max(0.0, 1.0 - far / ${(REACH * REACH).toFixed(4)});
    float front = smoothstep(-0.15, 0.25, d.z + 90.0 * uPixel * uPixel);
    if (left * front == 0.0) continue;
    // Banks of mist spread the glow and dim its core.
    float core = (0.04 + 0.0032 * tight) * (1.0 - 0.4 * haze) / (1.0 + tight * far);
    vec3 air = (0.035 * left + 0.5 * haze) * vec3(1.0, 0.85, 0.65);
    // No two lamps glow quite alike.
    light += (0.75 + 0.5 * lamp.z) * streetLamp(lamp.z) * (core + air) * left * left * front;
  }
  // Dark things keep their shape in it, but thin wires in front of a distant lamp must not break it up.
  return light * uGlow.w * share * (0.55 + max(paint, haze + 35.0 * uPixel * uPixel));
}`;

/** The patch of the view in which a point of the map lies. */
function patchAt(x: number, y: number, z: number, azimuth: number): [number, number] {
  const [c, s] = [Math.cos(azimuth), Math.sin(azimuth)];
  const [dx, dz] = [x - SIZE / 2, z - SIZE / 2];
  const up = y * Math.cos(ELEVATION) - (dx * c + dz * s) * Math.sin(ELEVATION);
  return [(dx * s - dz * c) * FINE + WIDTH / 2, up * FINE + HEIGHT / 2];
}

/** Keeps the lists of `lampGlow`. They depend on the side from which the camera looks, not on where it is. */
export class LampGlow {
  private azimuth = Number.NaN;
  private version = 0;
  private readonly gaps = new Float32Array(WIDTH * HEIGHT * 4);

  constructor(private readonly shared: SharedUniforms) {}

  update({ azimuth, target, zoom }: CityCamera, width: number, height: number, pixelRatio: number): void {
    const { uNight, uUnderground, tLamp, tGlow, uGlow } = this.shared;
    // Gone before the posts are.
    uGlow.value.w = uNight.value > 0 ? Math.max(0, 1 - 1.5 * uUnderground.value) : 0;
    if (uGlow.value.w === 0) return;
    const [u, v] = patchAt(target.x, target.y, target.z, azimuth);
    const scale = FINE / zoom;
    uGlow.value.set(u - (width / 2) * scale, v - (height / 2) * scale, scale / pixelRatio, uGlow.value.w);
    if (Math.abs(azimuth - this.azimuth) < 2e-4 && tLamp.value.version === this.version) return;
    this.azimuth = azimuth;
    this.version = tLamp.value.version;
    const lamps = bytesOf(tLamp.value);
    const reach = (REACH + 0.03) * FINE;
    const lists = (tGlow.value.image.data as Uint16Array).fill(0);
    const gaps = this.gaps.fill(reach * reach);
    for (let t = 0; t < TILES; t++) {
      if (!lamps[t * 4]) continue;
      const [dx, dz, , level] = lamps.subarray(t * 4);
      const [u, v] = patchAt(xOf(t) + dx / 255, (level / 8) * STEP + HEAD, yOf(t) + dz / 255, azimuth);
      for (let j = Math.floor(v - reach); j <= v + reach; j++)
        for (let i = Math.floor(u - reach); i <= u + reach; i++) {
          const gap = (clamp(u, i, i + 1) - u) ** 2 + (clamp(v, j, j + 1) - v) ** 2;
          // The first free place, or that of the lamp furthest away.
          let worst = (i + j * WIDTH) * 4;
          for (let k = worst + 1, end = worst + 4; k < end; k++) if (gaps[k] > gaps[worst]) worst = k;
          if (gap >= gaps[worst]) continue;
          lists[worst] = t + 1;
          gaps[worst] = gap;
        }
    }
    tGlow.value.needsUpdate = true;
  }
}
