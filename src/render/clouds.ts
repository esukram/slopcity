import {
  DataTexture,
  LinearFilter,
  MirroredRepeatWrapping,
  RedFormat,
  UnsignedByteType,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { valueNoise } from "../sim/rng.ts";
import type { SharedUniforms } from "./uniforms.ts";

const TEXELS = 256;

/** Broad lumps with a little detail. Mirrored copies join without a seam. */
export function createCloudTexture(): DataTexture {
  const data = new Uint8Array(TEXELS * TEXELS);
  for (let i = 0; i < data.length; i++) {
    const x = (i % TEXELS) / 16;
    const y = Math.floor(i / TEXELS) / 16;
    data[i] = 255 * (valueNoise(x, y, 1) * 0.84 + valueNoise(x * 3.7, y * 3.7, 2) * 0.16);
  }
  const t = new DataTexture(
    data,
    TEXELS,
    TEXELS,
    RedFormat,
    UnsignedByteType,
    undefined,
    MirroredRepeatWrapping,
    MirroredRepeatWrapping,
    LinearFilter,
    LinearFilter,
  );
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
  // Drift along the mean heading of the wind in trees and smoke.
  vec2 p = (mat2(0.94, -0.34, 0.34, 0.94) * at - vec2(uWind * 1.55, 0.0)) / 380.0;
  // A second, turned layer lags a little, so clouds change shape on their way and never repeat.
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p * 1.55 + vec2(uWind * 0.0009, 0.3);
  float cover = texture2D(tClouds, p).r * 0.62 + texture2D(tClouds, q).r * 0.38;
  // The gaps are a little brighter, so the city keeps its overall brightness.
  vec3 light = mix(vec3(1.15), vec3(0.18, 0.22, 0.3), smoothstep(0.54, 0.65, cover));
  return mix(vec3(1.0), light, uClouds);
}`;

/** Lets cloud shadows pass over a Lambert material. The sky still lights the shade. */
export function underClouds(shader: WebGLProgramParametersWithUniforms, shared: SharedUniforms): void {
  Object.assign(shader.uniforms, shared);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${CLOUDS}`)
    .replace(
      "#include <lights_fragment_end>",
      /* glsl */ `#include <lights_fragment_end>
// The sun is the only direct light. Its shadows are in here already, so a cloud can't darken them again.
reflectedLight.directDiffuse *= cloudShade((cameraPosition - vViewPosition * mat3(viewMatrix)).xz);`,
    );
}
