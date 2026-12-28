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
uniform float uSinceNoon;
vec3 streetLamp(float turn) {
  // On between 17:57 and 18:40, off between 6:04 and 6:47. Each lamp takes over two seconds to warm up or cool down.
  float heat = clamp((uSinceNoon - 5.95 - 0.53 * turn) / 0.18, 0.0, 1.0) * clamp((18.25 + 0.53 * turn - uSinceNoon) / 0.18, 0.0, 1.0);
  return heat * mix(vec3(1.0, 0.24, 0.05), vec3(1.0, 0.58, 0.24), heat);
}`;

/** Water in the light of dusk and night, with all it needs. By day nothing changes. */
export const WATER_LIGHT = /* glsl */ `${NOISE}${STREET_LAMP}
uniform sampler2D tLamp;
uniform float uTime;
uniform float uPixel;
uniform float uNight;
uniform float uDusk;
uniform vec3 uSky;
/** What is left of the colour of the depths. */
vec3 depthLight() { return 1.0 - vec3(0.3, 0.6, 0.64) * max(uNight, uDusk * 0.3); }
/** The mirrored sky, with sun or moon on ripples that lean towards them. The steepest ones glitter. */
vec3 mirrored(float lean, vec3 light) {
  vec3 sheen = mix(uSky * 0.12, uSky * 0.1 + light * 0.42, smoothstep(-0.12, 0.28, lean));
  return sheen * (uDusk * 0.3 + uNight * 0.06) + light * smoothstep(0.13, 0.25 + uPixel, lean) * (uDusk * 0.3 + uNight * 0.45);
}
/** Street lamps in the ripples: broken streaks that start below the lamp and reach towards the viewer. */
vec3 lampStreaks(vec2 at, float ripple) {
  vec3 light = vec3(0.0);
  float near = 1.0 - smoothstep(0.03, 0.08, uPixel);
  if (uNight * near == 0.0) return light;
  vec2 viewer = normalize(vec2(viewMatrix[0].z, viewMatrix[2].z));
  mat2 turn = mat2(viewer.y, viewer.x, -viewer.x, viewer.y);
  vec2 p = turn * at;
  float dash = vnoise(p * vec2(5.0, 21.0) + vec2(ripple, -uTime * 1.6));
  p.x += (dash - 0.5) * 0.09 + (ripple - 0.5) * 0.06;
  for (int i = 0; i < 9; i++) {
    ivec2 cell = ivec2(at - viewer * 1.1) + ivec2(i % 3, i / 3) - 1;
    vec4 lamp = texelFetch(tLamp, cell, 0);
    vec2 d = p - turn * (vec2(cell) + lamp.xy);
    float width = 0.04 + 0.025 * d.y;
    if (lamp.x > 0.0 && d.y > 0.2) light += streetLamp(lamp.z) * exp(-d.x * d.x / (width * width)) * smoothstep(0.2, 0.55, d.y) * (1.0 - smoothstep(0.6, 2.2, d.y));
  }
  return light * near * smoothstep(0.2, 0.62, dash);
}`;
