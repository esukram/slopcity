import {
  DataTexture,
  LinearFilter,
  type Material,
  type WebGLProgramParametersWithUniforms as Program,
  RepeatWrapping,
  ShaderChunk,
} from "three";
import { VSIZE } from "../sim/grid.ts";
import { hash2 } from "../sim/rng.ts";
import { ELEVATION, STEP } from "./constants.ts";
import { CREW_LIGHT } from "./crew-light.ts";
import { FIRE_LIGHT } from "./fire-light.ts";
import { STREET_LAMP } from "./glsl.ts";
import { LAMP_GLOW } from "./lamp-glow.ts";
import { WET } from "./rain.ts";
import type { SharedUniforms } from "./uniforms.ts";

const TEXELS = 256;

const ease = (a: number, b: number, t: number) => a + (b - a) * t * t * (3 - 2 * t);

/** Smooth noise with `cells` lumps along each side of the texture, so opposite sides meet. */
function lumps(x: number, y: number, cells: number): number {
  const u = (x * cells) / TEXELS;
  const v = (y * cells) / TEXELS;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const row = (k: number) => ease(hash2(i, k % cells, cells), hash2((i + 1) % cells, k % cells, cells), u - i);
  return ease(row(j), row(j + 1), v - j);
}

/** Red: the noise. Green and blue: how steeply it falls in x and y, for the light on the mist. */
export function createCloudTexture(): DataTexture {
  const noise = Uint8Array.from({ length: TEXELS * TEXELS }, (_, i) => {
    const x = i % TEXELS;
    const y = Math.floor(i / TEXELS);
    return 255 * (lumps(x, y, 16) * 0.7 + lumps(x, y, 37) * 0.2 + lumps(x, y, 64) * 0.1);
  });
  const at = (x: number, y: number) => noise[(x & (TEXELS - 1)) + (y & (TEXELS - 1)) * TEXELS];
  const data = new Uint8ClampedArray(noise.length * 4);
  noise.forEach((n, i) => {
    const [x, y] = [i % TEXELS, Math.floor(i / TEXELS)];
    data.set([n, 128 + 1.5 * (at(x - 2, y) - at(x + 2, y)), 128 + 1.5 * (at(x, y - 2) - at(x, y + 2))], i * 4);
  });
  const t = new DataTexture(data, TEXELS, TEXELS);
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** `cloudShade` gives the share of sunlight that fair-weather clouds let through to a point of the map. */
export const CLOUDS = /* glsl */ `
uniform sampler2D tClouds;
uniform float uWind;
uniform float uClouds;
uniform float uRain;
vec3 cloudShade(vec2 at) {
  if (uClouds <= 0.0) return vec3(1.0);
  // Drift with the wind of trees and smoke, slightly across it so that every place gets its share of shade.
  vec2 p = (mat2(0.94, -0.34, 0.34, 0.94) * at - uWind * vec2(1.55, 0.3)) / 380.0;
  // A second, turned layer lags a little, so clouds change shape on their way.
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p * 1.55 + vec2(uWind * 0.0009, 0.3);
  float cover = texture2D(tClouds, p).r * 0.62 + texture2D(tClouds, q).r * 0.38;
  // Before a shower they grow, and the light in the gaps fades.
  cover += 0.2 * uRain;
  // The gaps are a little brighter, so the city keeps its overall brightness.
  vec3 light = mix(vec3(1.15), vec3(0.21, 0.25, 0.33), smoothstep(0.53, 0.625, cover));
  light = mix(light, vec3(0.21, 0.25, 0.33), uRain);
  return mix(vec3(1.0), light, uClouds);
}`;

/**
 * `mist` lays the morning mist between a point of the map and the viewer.
 * Its density falls evenly from the ground to its top, so the depth along the view is the square of the rest of the way.
 */
const MIST = /* glsl */ `${WET}${CREW_LIGHT}
uniform sampler2D tMist;
uniform float uMist;
/** How thick the banks are along the view, 0 to 1. */
float haze = 0.0;
#if NUM_HEMI_LIGHTS > 0
vec3 mist(vec3 light, vec3 glow, vec3 at) {
  vec3 land = texture2D(tMist, (at.xz + 0.5) / ${VSIZE}.0).rgb;
#ifdef FLOOD
  // Every flooded tile has a level of its own. Its steps would cut the mist into tiles.
  float high = 0.0;
#else
  float high = max(0.0, at.y - land.r * LEVEL - 0.1);
#endif
  if (high > 0.8 || land.b == 0.0) return light;
  // The banks are looked up where the view crosses a smooth layer above the ground. So they pass in front of walls
  // instead of sticking to them, and no step of the land squeezes or cuts them.
  vec2 view = vec2(viewMatrix[0].z, viewMatrix[2].z);
  vec2 q = at.xz + view * ${(1 / Math.sin(ELEVATION)).toFixed(4)} * (land.g * LEVEL + 0.3 - at.y);
  // Long banks across the wind and finer, turned wisps that drift another way.
  vec2 p = mat2(0.0055, -0.0034, 0.002, 0.0094) * q - uWind * vec2(0.0021, 0.0005);
  vec3 broad = texture2D(tClouds, p).rgb;
  vec3 wisp = texture2D(tClouds, mat2(0.0177, -0.027, 0.027, 0.0177) * q + uWind * vec2(-0.005, 0.0105)).rgb;
  // Sides of a bank that face the sun are bright. The sun always stands on the same side of the view.
  float lean = dot(broad.gb + 0.35 * wisp.gb - 0.675, mat2(1.5, 4.0, -2.3, 2.6) * view);
  // It gathers over water first and stays there longest.
  float body = broad.r * 0.6 + wisp.r * 0.4 + 0.55 * land.b + 0.44 * uMist;
  if (body <= 1.0) return light;
  float bank = min(1.0, 3.0 * uMist) * smoothstep(1.0, 1.42, body);
  haze = bank;
  float rest = max(0.0, 1.0 - 1.25 * high);
  float depth = bank * rest * rest;
  vec3 colour = hemisphereLights[0].skyColor * 0.31 + directionalLights[0].color * vec3(0.42, 0.385, 0.375) * clamp(0.65 + lean, 0.3, 1.1);
  // Lamps and windows below still light it up. It never hides them, least of all away from water.
  return mix(light, colour + 0.8 * glow, depth / (depth + 2.1 - 1.6 * land.b));
}
#endif`.replaceAll("LEVEL", ((STEP * 255) / 8).toFixed(4));

/** The light of the sun, but the many samples of its shadow only for faces that it shines on. */
const SUNLIGHT = ShaderChunk.lights_fragment_begin.replaceAll(
  "directLight.visible && receiveShadow",
  "directLight.visible && receiveShadow && dot(geometryNormal, directLight.direction) > 0.0",
);

/**
 * Chooses between two programs of a material. The one for `calm` lacks all that needs a fire, a crew, rain or mist.
 * Even skipped, that code would slow down every pixel, because the shader has to keep more values at hand.
 */
export function setCalm(material: Material, calm: boolean): void {
  material.defines ??= {};
  if (calm) material.defines.FAIR_WEATHER = "";
  else delete material.defines.FAIR_WEATHER;
  material.needsUpdate = true;
}

/** Lets clouds, rain, fires, beacons and a share of the `glow` of lamps reach a Lambert material. For `seal` see `WET`. */
export function underClouds(shader: Program, shared: SharedUniforms, seal = "2.0", glow = "1.0"): void {
  Object.assign(shader.uniforms, shared);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `${STREET_LAMP}\n#include <common>`)
    .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${CLOUDS}${FIRE_LIGHT}${MIST}${LAMP_GLOW}`)
    .replace("#include <lights_fragment_begin>", SUNLIGHT)
    .replace(
      "#include <lights_fragment_end>",
      /* glsl */ `#include <lights_fragment_end>
// The sun is the only direct light. Its shadows are in here already, so a cloud can't darken them again.
vec3 place = cameraPosition - vViewPosition * mat3(viewMatrix);
if (reflectedLight.directDiffuse != vec3(0.0)) reflectedLight.directDiffuse *= cloudShade(place.xz);`,
    )
    // Added after all other light, so that a city without a fire keeps every colour to the last bit.
    .replace(
      "#include <opaque_fragment>",
      /* glsl */ `#ifndef FAIR_WEATHER
if (uFire > 0.0) {
  vec3 lit = fireLight(place, normal) * diffuseColor.rgb;
  // Bright colours keep their texture and never outshine the flames.
  outgoingLight += lit / (1.0 + 1.3 * lit.r);
}
if (uCrew > 0.0) outgoingLight = crewLight(outgoingLight, totalEmissiveRadiance, place, normal, diffuseColor.rgb);
#if NUM_HEMI_LIGHTS > 0
if (uRain + uWet > 0.0) outgoingLight = soak(outgoingLight, totalEmissiveRadiance, place, normal, ${seal});
if (uMist > 0.0) outgoingLight = mist(outgoingLight, totalEmissiveRadiance, place);
#endif
#endif
if (uGlow.w > 0.0) outgoingLight += lampGlow(place, ${glow}, diffuseColor.rgb) * (1.0 - min(outgoingLight, 1.0));
#include <opaque_fragment>`,
    );
}
