import {
  DataTexture,
  LinearFilter,
  RedFormat,
  RepeatWrapping,
  UnsignedByteType,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { hash2 } from "../sim/rng.ts";
import { FIRE_LIGHT } from "./fire-light.ts";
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

export function createCloudTexture(): DataTexture {
  const data = Uint8Array.from({ length: TEXELS * TEXELS }, (_, i) => {
    const x = i % TEXELS;
    const y = Math.floor(i / TEXELS);
    return 255 * (lumps(x, y, 16) * 0.7 + lumps(x, y, 37) * 0.2 + lumps(x, y, 64) * 0.1);
  });
  const t = new DataTexture(data, TEXELS, TEXELS, RedFormat, UnsignedByteType);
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
vec3 cloudShade(vec2 at) {
  if (uClouds <= 0.0) return vec3(1.0);
  // Drift with the wind of trees and smoke, slightly across it so that every place gets its share of shade.
  vec2 p = (mat2(0.94, -0.34, 0.34, 0.94) * at - uWind * vec2(1.55, 0.3)) / 380.0;
  // A second, turned layer lags a little, so clouds change shape on their way.
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p * 1.55 + vec2(uWind * 0.0009, 0.3);
  float cover = texture2D(tClouds, p).r * 0.62 + texture2D(tClouds, q).r * 0.38;
  // The gaps are a little brighter, so the city keeps its overall brightness.
  vec3 light = mix(vec3(1.15), vec3(0.21, 0.25, 0.33), smoothstep(0.53, 0.625, cover));
  return mix(vec3(1.0), light, uClouds);
}`;

/** Lets cloud shadows and the light of fires fall on a Lambert material. The sky still lights the shade. */
export function underClouds(shader: WebGLProgramParametersWithUniforms, shared: SharedUniforms): void {
  Object.assign(shader.uniforms, shared);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${CLOUDS}${FIRE_LIGHT}`)
    .replace(
      "#include <lights_fragment_end>",
      /* glsl */ `#include <lights_fragment_end>
// The sun is the only direct light. Its shadows are in here already, so a cloud can't darken them again.
reflectedLight.directDiffuse *= cloudShade((cameraPosition - vViewPosition * mat3(viewMatrix)).xz);`,
    )
    // Added after all other light, so that a city without a fire keeps every colour to the last bit.
    .replace(
      "#include <opaque_fragment>",
      /* glsl */ `if (uFire > 0.0) {
  vec3 at = cameraPosition - vViewPosition * mat3(viewMatrix);
  vec3 lit = fireLight(at, normal) * diffuseColor.rgb;
  // Bright colours keep their texture and never outshine the flames.
  outgoingLight += lit / (1.0 + 1.3 * lit.r);
}
#include <opaque_fragment>`,
    );
}
