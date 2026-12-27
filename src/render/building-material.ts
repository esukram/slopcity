import { MeshLambertMaterial } from "three";
import { NOISE } from "./glsl.ts";
import type { SharedUniforms } from "./uniforms.ts";

/**
 * Lit, vertex-coloured material for everything built from the model kit. Windows are drawn from
 * wall coordinates, so facades stay sharp at any zoom and cost no triangles.
 *
 * Instance attributes:
 *   iTint  colour scheme for tintable walls
 *   iState x: random seed, y: powered 0/1, z: abandoned 0/1, w: occupancy 0..1
 */
export function createBuildingMaterial(shared: SharedUniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
attribute vec4 wall;
attribute vec3 iTint;
attribute vec4 iState;
uniform float uFlatten;
varying vec4 vWall;
varying vec3 vTint;
varying vec4 vState;`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
vWall = wall;
vTint = iTint;
vState = iState;
// Data overlays press the city flat so the ground stays readable.
transformed.y *= 1.0 - 0.9 * uFlatten;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform float uNight;
uniform float uTime;
uniform float uFlatten;
varying vec4 vWall;
varying vec3 vTint;
varying vec4 vState;
${NOISE}
float band(float lo, float hi, float x, float w) {
  return smoothstep(lo - w, lo + w, x) * (1.0 - smoothstep(hi - w, hi + w, x));
}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
diffuseColor.rgb *= mix(vec3(1.0), vTint, vWall.w);
vec3 glow = vec3(0.0);
int style = int(vWall.z + 0.5);
if (style > 0) {
  vec4 box = vec4(0.27, 0.73, 0.28, 0.76);
  vec3 glass = vec3(0.075, 0.12, 0.17);
  float lit = 0.42;
  if (style == 2) { box = vec4(0.03, 0.97, 0.34, 0.8); glass = vec3(0.07, 0.13, 0.19); lit = 0.4; }
  if (style == 3) { box = vec4(0.05, 0.95, 0.07, 0.93); glass = vec3(0.1, 0.22, 0.31); lit = 0.3; }
  if (style == 4) { box = vec4(0.1, 0.9, 0.55, 0.82); glass = vec3(0.12, 0.16, 0.18); lit = 0.3; }
  if (style == 5) { box = vec4(0.06, 0.94, 0.1, 0.72); glass = vec3(0.09, 0.14, 0.18); lit = 0.85; }
  vec2 cell = floor(vWall.xy);
  vec2 f = fract(vWall.xy);
  vec2 w = max(fwidth(vWall.xy), vec2(1e-4));
  float sharp = band(box.x, box.y, f.x, w.x * 0.7) * band(box.z, box.w, f.y, w.y * 0.7);
  // Windows smaller than a pixel blend into their average.
  float far = smoothstep(0.35, 0.8, max(w.x, w.y));
  float mask = mix(sharp, (box.y - box.x) * (box.w - box.z), far);
  float r = hash12(cell + vState.x * 57.0);
  float sheen = 0.8 + 0.5 * f.y + 0.35 * r;
  vec3 pane = glass * sheen;
  pane = mix(pane, vec3(0.16, 0.13, 0.1), vState.z);
  diffuseColor.rgb = mix(diffuseColor.rgb, pane, mask * 0.92);
  float share = lit * vState.w;
  float on = mix(step(1.0 - share, r), share, far);
  vec3 lamp = mix(vec3(1.0, 0.62, 0.24), vec3(1.0, 0.86, 0.6), fract(r * 7.3));
  if (style == 3 || style == 2) lamp = mix(lamp, vec3(0.8, 0.88, 1.0), 0.35);
  glow = lamp * mask * on * uNight * vState.y * (1.0 - vState.z) * (0.55 + 0.4 * fract(r * 31.7));
}
float grey = dot(diffuseColor.rgb, vec3(0.33));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey * 0.75, grey * 0.68, grey * 0.58), vState.z * 0.75);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey * 0.55 + 0.12), uFlatten * 0.85);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
totalEmissiveRadiance += glow;`,
      );
  };
  material.customProgramCacheKey = () => "isoburg-building";
  return material;
}
