import { BufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from "three";
import { SEA_LEVEL, SIZE, VSIZE } from "../sim/grid.ts";
import { DISTANCE } from "./camera.ts";
import { STEP } from "./constants.ts";
import { CYCLE } from "./daylight.ts";
import { STREET_LAMP } from "./glsl.ts";
import { LAMP_GLOW } from "./lamp-glow.ts";
import type { SharedUniforms } from "./uniforms.ts";

const DROPS = 9500;

/** Rain in one draw. Nothing is uploaded: the shader works out where every drop is. */
export function createRain(shared: SharedUniforms): Mesh {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const material = new ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
uniform float uRain, uWind, uPixel;
uniform sampler2D tMist;
varying vec3 vPlace;
varying vec4 vDrop;
const float SEA = ${(SEA_LEVEL * STEP).toFixed(4)};
void main() {
  uvec4 k = uint(gl_InstanceID + 1) * uvec4(3266489917u, 668265263u, 374761393u, 2654435761u);
  vec4 seed = vec4(((k ^ (k >> 15u)) * 2246822519u) >> 8u) / 16777216.0;
  // The way to the viewer, and the ground in the middle of the view.
  vec3 view = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  vec3 middle = cameraPosition - ${DISTANCE}.0 * view;
  // Every drop has a box of its own that repeats through the world, so panning and turning leave it where it is.
  // While the view zooms in the drop comes closer, until it fades out and starts again in a box a quarter as wide.
  float span = min(190.0, 2.2 * max(1.0 / projectionMatrix[0].x, 1.0 / projectionMatrix[1].y / view.y));
  float zoom = log2(span) * 0.5 - seed.w;
  float near = ceil(zoom) - zoom;
  float wide = exp2(2.0 * (ceil(zoom) + seed.w));
  float high = clamp(0.2 * wide, 10.0, 120.0);
  // The wind of trees and smoke slants it, in gusts. Its way is the integral of its speed.
  float t = mod(uWind, ${CYCLE}.0);
  float gust = 0.7 * t + seed.z;
  vec3 speed = vec3(0.36, 0.13, -1.0) * (0.5 + 0.1 * seed.x) * wide;
  vec3 fall = (speed * vec3(vec2(1.0 + 0.6 * sin(gust)), 1.0)).xzy;
  vec3 p = seed.xyz * vec3(wide, high, wide) + (speed * vec3(vec2(t - 0.86 * cos(gust)), t)).xzy;
  float rise = fract((p.y - middle.y) / high + 0.2);
  p.y = middle.y + (rise - 0.2) * high;
  // The boxes stand diagonally, like the camera when it does not turn, and none is needed beyond the map.
  mat2 turn = mat2(0.70711, 0.70711, -0.70711, 0.70711);
  vec2 back = view.xz / view.y;
  vec2 centre = clamp((middle.xz - ${SIZE / 2}.0) * turn, 0.5 * span - 95.0, 95.0 - 0.5 * span);
  p.xz += turn * wide * floor((centre - (p.xz - ${SIZE / 2}.0 - back * (p.y - middle.y)) * turn) / wide + 0.5);
  // The clouds come first: a shower begins and ends with few drops. From far away they are finer.
  float far = smoothstep(0.03, 0.12, uPixel);
  float strength = clamp(9.0 * uRain * uRain - 8.0 * fract(97.0 * seed.x), 0.0, 1.0) * min(1.0, 5.0 - 5.0 * rise);
  strength *= min(1.0, 6.0 * near * (1.0 - near)) * (0.6 + 0.4 * near - 0.2 * far);
  // The shape is much wider than the streak, so that all pixels to blend lie well inside. Blending at its edges is slow.
  p += normalize(cross(view, fall)) * position.x * 5.0 * uPixel - fall * position.y * (0.036 - 0.018 * far);
  // Drops in front of a lamp catch its light as well as those behind it.
  vPlace = p - 7.0 * view;
  // The last one is negative beside the map and in front of its cut sides, which are as high as the land there.
  vec2 ground = p.xz - back * (p.y - SEA);
  float land = max(SEA, texture2D(tMist, (ground + 0.5) / ${VSIZE}.0).r * ${((STEP * 255) / 8).toFixed(4)});
  ground = abs(p.xz - back * (p.y - land) - ${SIZE / 2}.0);
  vDrop = vec4(position.x * 5.0, position.y, strength, ${SIZE / 2}.0 - max(ground.x, ground.y));
  // Hardly visible ones would cost as much as the others.
  gl_Position = strength < 0.1 ? vec4(2.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uSky;
varying vec3 vPlace;
varying vec4 vDrop;
float haze = 0.0;
${STREET_LAMP}
${LAMP_GLOW}
void main() {
  float a = clamp(1.25 - abs(vDrop.x), 0.0, 1.0) * smoothstep(0.0, 0.1, vDrop.y) * (1.0 - vDrop.y) * vDrop.z;
  if (a < 0.02 || vDrop.w < 0.0) discard;
  vec3 lamp = 30.0 * lampGlow(vPlace, step(0.001, uGlow.w), vec3(0.5));
  lamp /= 1.0 + 0.35 * lamp.r;
  gl_FragColor = vec4(uSky * mix(1.15, 0.6, uNight) + lamp, a * min(1.0, 0.75 + lamp.r));
  #include <colorspace_fragment>
}`,
  });
  // Without drops nothing is drawn, but the shader gets ready with the others and does not hold up the first shower.
  const onBeforeRender = () => {
    g.instanceCount = shared.uRain.value > 0 ? DROPS : 0;
  };
  return Object.assign(new Mesh(g, material), { frustumCulled: false, renderOrder: 6, onBeforeRender });
}

/** `soak` wets a surface. `seal`: 0 for soil and plants, 1 for roads and roofs, where water shines, 2 for open water. */
export const WET = /* glsl */ `
uniform float uWet;
/** Rings around the drops that have just hit a level surface, at most one in every cell of this width. */
float drips(vec2 at, float cell) {
  vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * at / cell;
  float turn = mod(uWind, ${CYCLE}.0) * 1.4 + 9.0 * hash12(floor(q));
  float own = hash12(floor(q) + 17.0 * floor(turn));
  if (own > 0.7 * uRain) return 0.0;
  float far = length(fract(q) - 0.25 - 0.5 * fract(own * vec2(113.0, 271.0)));
  float line = (far - 0.23 * fract(turn)) / (0.035 + 0.6 * uPixel / cell);
  return exp(-line * line) * pow(1.0 - fract(turn), 2.0);
}
#if NUM_HEMI_LIGHTS > 0
vec3 soak(vec3 light, vec3 glow, vec3 at, vec3 normal, float seal) {
  // The glow does not come from the surface, so water does not dim it.
  float level = max(0.0, dot(normal, viewMatrix[1].xyz));
  float up = smoothstep(0.4, 0.9, level);
  bool open = seal > 1.0;
  if (!open) light -= (light - glow) * uWet * up * mix(0.2, 0.55, seal);
  if (seal * up == 0.0) return light;
  vec3 sky = hemisphereLights[0].skyColor;
  // The film gathers and dries in patches. Where it shines most, it stays longest. On open water they are gusts.
  float patches = texture2D(tClouds, at.zx * vec2(0.13, 0.19) + (open ? uWind * 0.03 : 0.0)).r;
  float film = min(seal, 1.0) * up * smoothstep(0.0, 0.5, 1.5 * uWet - 1.0 + patches);
  if (open) light = mix(light, sky * vec3(0.09, 0.15, 0.18), uRain * (0.45 + 0.25 * smoothstep(0.35, 0.65, patches)));
  else light += sky * film * (0.02 + 0.07 * smoothstep(0.46, 0.66, patches)) * pow(level, 8.0);
  float cell = open ? 0.3 : 0.1;
  float close = uRain * (1.0 - smoothstep(0.1, 0.17, uPixel / cell));
  return close > 0.0 && level > 0.9 ? light + sky * film * close * cell * (open ? 0.7 : 1.1) * drips(at.xz, cell) : light;
}
#endif`;
