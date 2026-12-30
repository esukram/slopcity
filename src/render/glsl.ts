import { SIZE } from "../sim/grid.ts";

/** Noise helpers shared by the shaders. */
export const NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.0) * 0.3 + vnoise(p * 4.3 + 3.0) * 0.15; }
`;

/** `streetLamp` gives the light of a street lamp. `turn`, 0 to 1, is its place in the order in which they switch. */
export const STREET_LAMP = /* glsl */ `
uniform sampler2D tLamp;
uniform float uSinceNoon;
uniform float uPixel;
uniform float uNight;
uniform float uPlan;
vec3 streetLamp(float turn) {
  // On between 17:57 and 18:40, off between 6:04 and 6:47. Each lamp takes over two seconds to warm up or cool down.
  float heat = clamp((uSinceNoon - 5.95 - 0.53 * turn) / 0.18, 0.0, 1.0) * clamp((18.25 + 0.53 * turn - uSinceNoon) / 0.18, 0.0, 1.0);
  return heat * (1.0 - uPlan) * mix(vec3(1.0, 0.24, 0.05), vec3(1.0, 0.58, 0.24), heat);
}`;

/** Water in the light of dusk and night, with all it needs. By day nothing changes. */
export const WATER_LIGHT = /* glsl */ `${NOISE}
uniform float uTime;
uniform float uDusk;
/** Average tilt towards the light, for ripples too small to draw. */
const float CALM = 0.07;
/** Darkens the depths and lights ripples that lean towards sun or moon. Under clouds, direct dims the glitter. */
vec3 waterLight(vec3 water, float lean, float direct) {
  if (uNight + uDusk == 0.0) return water;
  float moon = uNight * (1.0 - uDusk);
  float sheen = smoothstep(-0.05, 0.33, lean);
  float glitter = smoothstep(0.16, 0.28 + uPixel, lean) * direct;
  water *= 1.0 - vec3(0.3, 0.6, 0.64) * mix(uDusk * 0.35, 1.0, moon);
  vec3 sun = vec3(1.6, 0.94, 0.74) * sheen * sheen + vec3(2.0, 1.16, 0.56) * glitter;
  return water + uDusk * sun + moon * (sheen * sheen * 0.35 + glitter * 1.4);
}
/** Street lamps in the ripples: broken streaks that start below the lamp and reach towards the viewer. */
vec3 lampStreaks(vec2 at, float ripple) {
  vec3 light = vec3(0.0);
  float near = 1.0 - smoothstep(0.03, 0.08, uPixel);
  if (uNight * near == 0.0) return light;
  vec2 viewer = normalize(vec2(viewMatrix[0].z, viewMatrix[2].z));
  mat2 turn = mat2(viewer.y, viewer.x, -viewer.x, viewer.y);
  for (int i = 0; i < 9; i++) {
    ivec2 cell = ivec2(floor(at - viewer * 1.3)) + ivec2(i % 3, i / 3) - 1;
    vec4 lamp = cell == clamp(cell, 0, ${SIZE - 1}) ? texelFetch(tLamp, cell, 0) : vec4(0.0);
    if (lamp.x == 0.0) continue;
    // Distance aside of the lamp and in front of it.
    vec2 d = turn * (at - vec2(cell) - lamp.xy);
    if (d.y < 0.2 || abs(d.x) > 0.4) continue;
    float dash = vnoise(d * vec2(5.0, 21.0) + vec2(ripple + lamp.z * 99.0, -uTime * 1.6));
    float aside = (d.x + (dash - 0.5) * 0.09 + (ripple - 0.5) * 0.06) / (0.035 + 0.025 * d.y);
    float fade = smoothstep(0.2, 0.55, d.y) * (1.0 - smoothstep(1.3, 2.4, d.y)) * smoothstep(0.2, 0.62, dash);
    light += streetLamp(lamp.z) * exp(-aside * aside) * fade * near * 0.9;
  }
  return light;
}`;
