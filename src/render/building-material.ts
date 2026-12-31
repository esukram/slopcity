import { Color, DoubleSide, FrontSide, MeshDepthMaterial, MeshLambertMaterial } from "three";
import { Facade } from "../models/kit.ts";
import { C } from "../models/palette.ts";
import { underClouds } from "./clouds.ts";
import { NOISE } from "./glsl.ts";
import type { SharedUniforms } from "./uniforms.ts";

/** `windSway` gives the bend of a foliage vertex in model space, and in w how much a gust turns its leaves. */
const SWAY = /* glsl */ `
attribute vec4 wall;
attribute vec4 iState;
uniform float uFlatten, uUnderground;
uniform float uWind;
uniform float uPixel;
${NOISE}
vec4 windSway() {
  if (int(wall.z + 0.5) != ${Facade.foliage} || wall.x <= 0.0) return vec4(0.0);
  // The wind fades out before the bend gets smaller than a pixel, and under data overlays.
  float show = (1.0 - uFlatten) * (1.0 - smoothstep(0.05, 0.14, uPixel));
  if (show <= 0.0) return vec4(0.0);
  // The slow waves and the heading are those of the chimney plumes in Particles.blow.
  vec2 at = (instanceMatrix * vec4(position, 1.0)).xz;
  float wave = uWind * 0.6 - (at.x + at.y) * 0.12;
  float heading = 0.35 + 0.4 * sin(wave * 0.37 + 1.0);
  vec2 along = vec2(cos(heading), sin(heading));
  // Gust fronts drift downwind through the stand, wider than they are deep.
  vec2 front = mat2(0.94, -0.34, 0.34, 0.94) * at - vec2(uWind * 2.0, 0.0);
  float gust = smoothstep(0.35, 0.72, vnoise(front * vec2(0.2, 0.13))) * (0.75 + 0.25 * sin(wave));
  // Every tree swings back and forth at its own pace.
  float own = fract(iState.x + wall.y);
  float swing = uWind * (1.6 + 0.7 * own) + own * 40.0;
  vec2 bend = along * (0.03 + 0.13 * gust + (0.02 + 0.045 * gust) * sin(swing));
  bend += vec2(-along.y, along.x) * (0.02 + 0.055 * gust) * sin(swing * 0.83 + 2.0);
  // Close up, the leaves flutter a little.
  float close = 1.0 - smoothstep(0.01, 0.03, uPixel);
  vec2 leaf = position.yx * 17.0 + position.zy * 11.0 + own * 40.0;
  bend += close * (0.004 + 0.012 * gust) * sin(uWind * vec2(5.9, 5.1) + leaf);
  bend *= wall.x * show;
  // Trees of every scale lean by the same angle.
  mat3 turn = mat3(instanceMatrix) / length(instanceMatrix[0].xyz);
  return vec4(transpose(turn) * vec3(bend.x, 0.0, bend.y), gust * show * min(wall.x, 1.0));
}`;

/** Data overlays press the city flat, and the underground view presses it into the ground. */
const PRESS = "transformed.y *= 1.0 - 0.9 * uFlatten - uUnderground;";

/**
 * A rising building stands deep in the ground, but its lot is there from the start, first as soil. A falling one goes
 * the other way, and in the end its lot breaks up. See Instances.add.
 */
const RISE = /* glsl */ `
float depth = mod(iTint.w, 16.0);
float soil = floor(iTint.w / 16.0) / 64.0;
float gone = max(soil - 1.0, 0.0);
soil = min(soil, 1.0);
if (normal.y < 0.99 || abs(position.y - 0.031) > 0.008 || int(wall.z + 0.5) == ${Facade.pool}) {
  transformed.y -= depth;
  // A collapsing one tips over: the side it leans to goes down first. A negative value breaks it open.
  vec2 lean = instanceMatrix[1].xz;
  transformed.y -= dot(lean, (mat3(instanceMatrix) * vec3(position.x, 0.0, position.z)).xz);
  gone = -floor(iState.y / 2.0) / 64.0;
  // A flat roof or deck passes the ground in a single frame, so it looks like the soil around it by then.
  soil *= normal.y > 0.99 ? 1.0 - clamp(transformed.y / min(0.15, depth + 1e-4), 0.0, 1.0) : 0.0;
}
#ifdef USE_COLOR
vGone = gone;
vState.y = mod(iState.y, 2.0);
vColor.rgb = mix(vColor.rgb, vec3(${new Color(C.soil).toArray().join()}), soil);
#else
// Soil that breaks up casts no shadow on the ground below it.
transformed.y -= step(0.001, gone);
#endif`;

/** Bare soil breaks up into clods. A collapsing building loses chunks with bright edges, and is dark and hollow inside. */
const BREAK = /* glsl */ `
if (vGone > 0.7 * vnoise(vLocal.xz * 5.0) + 0.3 * vnoise(vLocal.xz * 27.0) || (vGone >= 0.0 && !gl_FrontFacing)) discard;
if (vGone < 0.0) {
  vec2 at = (vLocal.xz + vLocal.y * vec2(1.3, -0.9)) * 2.3 + vState.x * 50.0;
  float left = 0.75 * vnoise(at) + 0.25 * vnoise(at * 3.1) + 0.54 * vGone;
  if (left < 0.0) discard;
  diffuseColor.rgb = gl_FrontFacing ? mix(vec3(0.36, 0.32, 0.27), diffuseColor.rgb, smoothstep(0.0, 0.05, left)) : vec3(0.2, 0.17, 0.14);
}`;

/** Depth pass for the shadows of the same models, so that the shadow of a tree sways with it. */
export function createBuildingShadow(shared: SharedUniforms, rising = false, standing = false): MeshDepthMaterial {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${rising ? "attribute vec4 iTint;" : ""}\n${SWAY}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\n${rising ? RISE : ""}\n${standing ? "" : PRESS}\ntransformed += windSway().xyz;`,
      );
  };
  material.customProgramCacheKey = () => `slop-city-building-shadow-${standing}-${rising}`;
  return material;
}

/**
 * Lit, vertex-coloured material for everything built from the model kit. Windows are drawn from
 * wall coordinates, so facades stay sharp at any zoom and cost no triangles.
 *
 * Instance attributes:
 *   iTint  colour scheme for tintable walls, w: depth in the ground and share of soil while the building rises
 *   iState x: random seed, y: powered 0/1, z: abandoned 0/1, w: occupancy 0..1
 *
 * Data overlays press the city flat so the ground stays readable. `standing` works keep their height.
 * `rising` is for the few buildings that rise or fall, so that all others are spared the work.
 */
export function createBuildingMaterial(shared: SharedUniforms, standing = false, rising = false): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, side: rising ? DoubleSide : FrontSide });
  // Open-bottomed roofs, canopies and tree branches can cast a shadow from either face.
  material.shadowSide = DoubleSide;
  material.onBeforeCompile = (shader) => {
    // On the whole map, countless tiny triangles would pay for a glow that nobody can tell from that on the ground.
    // Lamps, poles and wires keep it, or they would be dark spots in it. They have no occupants, and no leaves.
    const slim = `vState.w == 0.0 && int(vWall.z + 0.5) != ${Facade.foliage}`;
    // Decks and simple roofs have no style. Neither have sports fields, but those are green.
    const plain = `vWall.z == 0.0 && vColor.g < 1.3 * max(vColor.r, vColor.b)`;
    const seal = `${plain} || int(vWall.z + 0.5) == ${Facade.flatRoof} || int(vWall.z + 0.5) == ${Facade.paving} ? 1.0 : 0.0`;
    underClouds(shader, shared, seal, `${slim} ? 1.0 : 1.0 - smoothstep(0.05, 0.1, uPixel)`);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
attribute vec4 iTint;
varying vec4 vWall;
varying vec3 vLocal;
varying vec3 vTint;
varying vec4 vState;
flat varying vec2 vKey;
${rising ? "varying float vGone;" : ""}
${SWAY}`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `#include <beginnormal_vertex>
vec4 sway = windSway();
// Faces turn with the bend, so the light shows which way a crown leans.
objectNormal += 2.0 / max(position.y - 0.01 * floor(wall.y), 0.2) * (sway.xyz * objectNormal.y - vec3(0.0, dot(sway.xyz, objectNormal), 0.0));`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
vWall = wall;
${rising ? "" : "// A piece of a building brings the facade of its outside with it.\nvWall.z += wall.w * iTint.w;"}
vLocal = position;
vTint = iTint.rgb;
vState = iState;
// Numbers of the building and of the wall. A wall is known by its direction and plane, and by its top, where
// both of its triangles end.
vec2 face = vec2(dot(normal, 30.0 * position + vec3(110.0, 0.0, 230.0)), 37.0 * position.y);
vKey = 997.0 * vec2(hash12(instanceMatrix[3].xz), hash12(floor(face + 0.5) + instanceMatrix[3].zx));
${rising ? RISE : ""}
${standing ? "" : PRESS}
transformed += sway.xyz;
// Leaves turn their pale side up in a gust.
vColor.rgb *= 1.0 + 0.3 * sway.w;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform float uStir;
uniform float uTime;
uniform float uFlatten, uUnderground;
varying vec4 vWall;
varying vec3 vLocal;
varying vec3 vTint;
varying vec4 vState;
flat varying vec2 vKey;
${rising ? "varying float vGone;" : ""}
${NOISE}
float band(float lo, float hi, float x, float w) {
  return smoothstep(lo - w, lo + w, x) * (1.0 - smoothstep(hi - w, hi + w, x));
}
/** Share of the lit windows of a building that are on now. "late" is what is left of them deep in the night. */
float evening(float seed, float late) {
  // Every building keeps its own hours, and bedtimes differ more than dusk does. CityView.render knows the calm hours.
  float early = fract(seed * 23.7) - 0.5;
  float hour = uSinceNoon + 0.7 * early;
  float dusk = clamp((hour - 5.9) / 1.3, 0.0, 1.0);
  float dawn = 1.0 - clamp((hour - 17.7) / 1.2, 0.0, 1.0);
  return dusk * dawn * mix(1.0, late, clamp((hour + 1.6 * early - 10.8) / 3.4, 0.0, 1.0));
}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
diffuseColor.rgb *= mix(vec3(1.0), vTint, vWall.w);
vec3 glow = vec3(0.0);
int style = int(vWall.z + 0.5);
float detail = 1.0 - smoothstep(0.01,0.045,uPixel);
if (style == ${Facade.tiles}) {
  // Stagger the courses on gables and hips. Subpixel courses fade to the base roof colour.
  float row = vLocal.y * 24.0;
  float u = (vLocal.x+vLocal.z)*17.0 + 0.5*mod(floor(row),2.0);
  float tile = hash12(floor(vec2(u,row)));
  float course = 1.0 - smoothstep(0.0,0.27,fract(row));
  float close = detail * (1.0 - smoothstep(0.32,0.9,fwidth(row)));
  diffuseColor.rgb *= 0.78+0.38*vState.x + close*(0.25*(tile-0.5)-0.25*course);
} else if (style == ${Facade.flatRoof} || style == ${Facade.paving} || style == ${Facade.lawn}) {
  vec2 edge = min(vWall.xy, 1.0-vWall.xy);
  float rim = 1.0-smoothstep(0.0,0.16,min(edge.x,edge.y));
  float grain = vnoise(vLocal.xz*36.0)-0.5;
  if (style == ${Facade.lawn}) {
    float grass = vnoise(vLocal.xz*4.5+vState.x*47.0);
    diffuseColor.rgb *= 0.71+0.27*grass + 0.22*vState.x - 0.18*rim + 0.16*grain*detail;
  } else {
    vec2 grid = abs(fract(vLocal.xz*4.0)-0.5);
    float seam = 1.0-smoothstep(0.0,0.052,min(grid.x,grid.y));
    diffuseColor.rgb *= 0.91 - 0.28*rim + detail*(0.16*grain-0.18*seam);
  }
} else if (style == ${Facade.foliage}) {
  if (detail > 0.0) {
    vec2 leaf = vLocal.xz + vLocal.y * vec2(0.55,-0.83);
    float light = vnoise(leaf * 18.0 + vState.x*12.0);
    diffuseColor.rgb *= 1.0 + detail * 0.42 * (light - 0.5);
  }
} else if (style == ${Facade.pool}) {
  vec2 surface = vLocal.xz * vec2(7.5,23.0);
  float ripple = vnoise(surface + vec2(uTime*0.68,0.0)) + 0.5*vnoise(surface*2.0-uTime*0.45);
  diffuseColor.rgb *= 0.5+0.44*ripple;
  diffuseColor.rgb += detail*0.49*smoothstep(1.02,1.34,ripple);
} else if (style == ${Facade.lamp}) {
  glow = vec3(1.0,0.65,0.29) * (1.7 * uNight * vState.y);
} else if (style == ${Facade.streetLamp}) {
  glow = streetLamp(vState.x) * vState.y * mix(1.15, 0.3, smoothstep(0.04, 0.1, uPixel));
} else if (style == ${Facade.beacon}) {
  float phase = diffuseColor.r > diffuseColor.b ? 1.0 : -1.0;
  // The lamps turn with the light of crewLight. Its blue side faces the viewer when the seed is 0, the red one half a turn later.
  float pulse = smoothstep(-0.2, 0.95, -phase * cos(6.2832 * vState.x));
  glow = diffuseColor.rgb * (0.32 + 1.5 * pulse) + 0.12 * pulse;
} else if (style > 0) {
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
  float sheen = 0.47 + 0.75 * f.y + 0.53 * r;
  vec3 pane = glass * sheen;
  if (style == 2 || style == 3) {
    // Glazing reflects more sky on higher storeys. Neighbouring panes share a reflection.
    float sky = smoothstep(0.1,3.8,vLocal.y);
    float cloud = vnoise(vec2(vLocal.x+vLocal.z,vLocal.y)*1.6+vState.x*12.0);
    pane = mix(pane*vec3(0.56,0.89,1.04),vec3(0.39,0.68,0.8), sky*(0.18+0.5*cloud));
  }
  // Recessed frames, occasional half-drawn blinds and horizontal sills.
  float casing = band(box.x-0.06,box.y+0.06,f.x,w.x)*band(box.z-0.07,box.w+0.05,f.y,w.y);
  float sill = band(box.z-0.11,box.z-0.04,f.y,w.y) * band(box.x-0.09,box.y+0.09,f.x,w.x);
  float sash = band(0.47,0.53,f.x,w.x);
  float close = detail*(1.0-far);
  diffuseColor.rgb *= 1.0+close*(sill*0.4-casing*0.46);
  if (style == 1 || style == 5) {
    pane = mix(pane,vec3(0.56,0.45,0.31),close*step(0.73,r)*smoothstep(0.54,0.62,f.y));
    pane = mix(pane,vec3(0.65,0.68,0.63),close*sash*0.61);
  }
  pane = mix(pane, vec3(0.16, 0.13, 0.1), vState.z);
  diffuseColor.rgb = mix(diffuseColor.rgb, pane, mask * 0.92);
  // A window is on while the share of its building exceeds its own level, so near and far agree.
  float late = style == 1 ? 0.4 : style == 5 ? 0.5 : 0.6;
  float share = 1.1 * lit * vState.w * evening(vKey.x / 997.0, late);
  float own = hash12(cell + vKey);
  // Every five minutes the level takes a quick step, which switches a window now and then.
  float beat = uStir / 300.0 + fract(own * 97.0);
  float level = abs(2.0 * fract(own + (floor(beat) + smoothstep(0.0, 0.0012, fract(beat))) / 60.0) - 1.0);
  float edge = 0.002 * lit * vState.w + 1e-5;
  float on = mix(smoothstep(0.0, edge, share - level), share, far) * vState.y * (1.0 - vState.z) * (1.0 - uPlan) * (1.0 - uUnderground);
  // Lamplight takes the place of the sky in the pane, so it looks warm at dusk too.
  diffuseColor.rgb *= 1.0 - 0.7 * mask * on;
  vec3 lamp = mix(vec3(1.0, 0.62, 0.24), vec3(1.0, 0.86, 0.6), fract(own * 7.3));
  if (style == 3 || style == 2) lamp = mix(lamp, vec3(0.8, 0.88, 1.0), 0.5 * smoothstep(0.4, 1.0, fract(own * 13.7)));
  // Every room is brighter near the ceiling and a little uneven, and warmer while there is still daylight.
  float room = 0.8 + 0.5 * (f.y - 0.5 * (box.z + box.w)) + 0.4 * vnoise(f * vec2(3.0, 2.0) + own * 97.0);
  lamp *= mix(room, 1.0, far) * mix(vec3(1.1, 0.88, 0.58), vec3(1.0), uNight);
  lamp *= on * (0.5 + 0.5 * fract(own * 31.7));
  glow = lamp * mask;
  if (uNight > 0.0) {
    // A little of it falls on the wall around the pane, most of it below. It ends before the next window begins.
    vec2 off = max(max(box.xz - f, f - box.yw), 0.0) / vec2(box.x, f.y < box.z ? box.z : 1.0 - box.w);
    float spill = max(0.0, 1.0 - length(off));
    glow += uNight * (0.95 - 0.9 * f.y) * lamp * diffuseColor.rgb * (1.0 - mask) * mix(spill * spill, 0.25, far);
  }
}
float grey = dot(diffuseColor.rgb, vec3(0.33));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey * 0.75, grey * 0.68, grey * 0.58), vState.z * 0.75);
// The city sinks in the colour of its footprints. Trains, which have occupants unlike decks, stay as they are.
float ghost = smoothstep(0.1, 0.6, uUnderground)${standing ? " * (1.0 - vState.w)" : ""};
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.25, 0.34), ghost);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey * 0.55 + 0.12), uFlatten * 0.85);${rising ? BREAK : ""}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
totalEmissiveRadiance += glow;`,
      );
  };
  material.customProgramCacheKey = () => `slop-city-building-${standing}-${rising}`;
  return material;
}
