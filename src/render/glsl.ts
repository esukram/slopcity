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
  // On between 17:57 and 18:38, off between 6:06 and 6:47. Each lamp takes two seconds to warm up or cool down.
  float heat = clamp((uSinceNoon - 5.95 - 0.53 * turn) / 0.15, 0.0, 1.0) * clamp((18.25 + 0.53 * turn - uSinceNoon) / 0.15, 0.0, 1.0);
  return heat * heat * mix(vec3(1.0, 0.24, 0.05), vec3(1.0, 0.58, 0.24), heat);
}`;
