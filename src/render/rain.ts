import { BufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from "three";
import { SEA_LEVEL, SIZE } from "../sim/grid.ts";
import { DISTANCE } from "./camera.ts";
import { ELEVATION, STEP } from "./constants.ts";
import { STREET_LAMP } from "./glsl.ts";
import { LAMP_GLOW } from "./lamp-glow.ts";
import type { SharedUniforms } from "./uniforms.ts";

const DROPS = 11000;
const f = (n: number) => n.toFixed(4);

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
uniform float uRain, uFall, uPixel;
varying vec3 vPlace;
varying vec4 vDrop;
void main() {
  uvec4 k = uint(gl_InstanceID + 1) * uvec4(3266489917u, 668265263u, 374761393u, 2654435761u);
  vec4 seed = vec4(((k ^ (k >> 15u)) * 2246822519u) >> 8u) / 16777216.0;
  // Every drop has a box of its own that repeats through the world, so panning and turning leave it where it is.
  // While the view zooms in the drop comes closer, until it fades out and starts again in a box a quarter as wide.
  float zoom = log2(2.2 * max(1.0 / projectionMatrix[0].x, ${f(1 / Math.sin(ELEVATION))} / projectionMatrix[1].y)) * 0.5 - seed.w;
  float near = ceil(zoom) - zoom;
  float wide = exp2(2.0 * (ceil(zoom) + seed.w));
  float high = clamp(0.2 * wide, 10.0, 120.0);
  // The wind of trees and smoke slants it.
  vec3 fall = vec3(0.36, -1.0, 0.13) * (0.5 + 0.1 * seed.x) * wide;
  vec3 p = seed.xyz * vec3(wide, high, wide) + fall * uFall;
  // Most of the box stands above the ground in the middle of the view.
  float low = cameraPosition.y - ${f(DISTANCE * Math.sin(ELEVATION))} - 0.2 * high;
  float rise = fract((p.y - low) / high);
  p.y = low + rise * high;
  // The boxes stand diagonally, like the camera when it does not turn, so few drops are out of view.
  mat2 turn = mat2(0.70711, 0.70711, -0.70711, 0.70711);
  vec2 back = normalize(vec2(viewMatrix[0].z, viewMatrix[2].z)) * ${f(1 / Math.tan(ELEVATION))};
  p.xz += turn * wide * floor((cameraPosition.xz - p.xz + back * (p.y - cameraPosition.y)) * turn / wide + 0.5);
  // A shower begins and ends with few drops, and fewer do from far away.
  float share = uRain * (1.125 - 0.45 * smoothstep(0.03, 0.12, uPixel)) - fract(97.0 * seed.x);
  float strength = clamp(8.0 * share, 0.0, 1.0) * (0.6 + 0.4 * near) * smoothstep(1.0, 0.8, rise);
  strength *= smoothstep(0.0, 0.15, near) * smoothstep(1.0, 0.8, near);
  // The shape is much wider than the streak, so that all pixels to blend lie well inside. Blending at its edges is slow.
  vec3 view = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  p += normalize(cross(view, fall)) * position.x * 5.0 * uPixel - fall * position.y * 0.036;
  // Drops in front of a lamp catch its light as well as those behind it.
  vPlace = p - 7.0 * view;
  // The last one is negative beside the map and in front of its cut sides.
  vec2 ground = abs(p.xz - back * (p.y - ${f(SEA_LEVEL * STEP)}) - ${SIZE / 2}.0);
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
  vec3 lamp = uGlow.w > 0.0 ? 18.0 * lampGlow(vPlace, 1.0, vec3(0.5)) : vec3(0.0);
  lamp /= 1.0 + 0.35 * lamp.r;
  gl_FragColor = vec4(uSky * mix(1.15, 0.6, uNight) + lamp, a * min(1.0, 0.75 + lamp.r));
  #include <colorspace_fragment>
}`,
  });
  const rain = new Mesh(g, material);
  rain.frustumCulled = false;
  rain.renderOrder = 6;
  // Without drops nothing is drawn, but the shader gets ready with the others and does not hold up the first shower.
  rain.onBeforeRender = () => {
    g.instanceCount = shared.uRain.value > 0 ? DROPS : 0;
  };
  return rain;
}

/**
 * `soak` turns a surface as wet as `uWet` says. `seal` is 0 for soil and plants, which only get darker, 1 for roads and
 * roofs, on which a film of water shines, and 2 for open water. `glow` is the light that is not scattered by the surface.
 */
export const WET = /* glsl */ `
uniform float uWet, uFall;
/** Rings around the drops that have just hit a level surface, at most one in every cell of this width. */
float drips(vec2 at, float cell) {
  vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * at / cell;
  float turn = uFall * 1.4 + 9.0 * hash12(floor(q));
  float own = hash12(floor(q) + 17.0 * floor(turn));
  if (own > 0.7 * uRain) return 0.0;
  float far = length(fract(q) - 0.25 - 0.5 * fract(own * vec2(113.0, 271.0)));
  float line = (far - 0.23 * fract(turn)) / (0.035 + 0.6 * uPixel / cell);
  return exp(-line * line) * pow(1.0 - fract(turn), 2.0);
}
#if NUM_HEMI_LIGHTS > 0
vec3 soak(vec3 light, vec3 glow, vec3 at, vec3 normal, float seal) {
  float level = max(0.0, dot(normal, viewMatrix[1].xyz));
  float up = smoothstep(0.4, 0.9, level);
  bool open = seal > 1.0;
  if (!open) light -= (light - glow) * uWet * up * mix(0.2, 0.42, seal);
  if (seal * up == 0.0) return light;
  vec3 sky = hemisphereLights[0].skyColor;
  // The film gathers and dries in patches. Where it shines most, it stays longest. On open water they are gusts.
  float patches = texture2D(tClouds, at.zx * vec2(0.071, 0.113) + (open ? uFall * 0.03 : 0.0)).r;
  float film = min(seal, 1.0) * up * smoothstep(0.0, 0.5, 1.5 * uWet - 1.0 + patches);
  if (open) light = mix(light, sky * vec3(0.09, 0.15, 0.18), uRain * (0.45 + 0.25 * smoothstep(0.35, 0.65, patches)));
  else light += sky * film * (0.012 + 0.085 * smoothstep(0.4, 0.68, patches)) * pow(level, 8.0);
  float cell = open ? 0.3 : 0.13;
  float close = uRain * (1.0 - smoothstep(0.1, 0.17, uPixel / cell));
  return close > 0.0 && level > 0.9 ? light + sky * film * close * 0.2 * drips(at.xz, cell) : light;
}
#endif`;
