import { MeshLambertMaterial } from "three";
import { SEA_LEVEL, SIZE } from "../sim/grid.ts";
import { underClouds } from "./clouds.ts";
import { STEP } from "./constants.ts";
import { NOISE } from "./glsl.ts";
import { RAMPS } from "./overlays.ts";
import type { TileTextures } from "./tile-textures.ts";
import type { SharedUniforms } from "./uniforms.ts";

const f = (n: number) => n.toFixed(4);
/** Colours of the data overlays: low, middle and high for one kind after the other. */
const DATA = [1, 2, 3].flatMap((kind) => [0, 3, 6].map((i) => `vec3(${RAMPS[kind as 1].slice(i, i + 3).map(f)})`));

/**
 * Paints terrain, zones, roads, rails and overlays from the tile textures. Shapes are
 * distance fields, so kerbs and markings stay sharp at any zoom and follow every slope.
 */
export function createGroundMaterial(shared: SharedUniforms, tiles: TileTextures): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    underClouds(shader, shared, "paved");
    Object.assign(shader.uniforms, {
      tNet: { value: tiles.net },
      tGround: { value: tiles.ground },
      tOverlay: { value: tiles.overlay },
      tBefore: { value: tiles.before },
      tShore: { value: tiles.shore },
      tCanopy: { value: tiles.canopy },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
attribute vec2 tile;
flat varying vec2 vTile;
varying vec3 vPos;
varying vec3 vUp;`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
vTile = tile;
vPos = position;
vUp = normal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform sampler2D tNet;
uniform sampler2D tGround;
uniform sampler2D tOverlay;
uniform sampler2D tBefore;
uniform float uChange;
uniform sampler2D tShore;
uniform sampler2D tCanopy;
uniform float uTime;
uniform float uUnderground;
uniform float uFlatten;
uniform vec2 uTornado;
flat varying vec2 vTile;
varying vec3 vPos;
varying vec3 vUp;
${NOISE}
const vec3 DATA[9] = vec3[9](${DATA});

float seg(vec2 p, vec2 b) {
  float h = clamp(dot(p, b) / dot(b, b), 0.0, 1.0);
  return length(p - b * h);
}
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

/** x: distance to the centre line, y: position along it, z: number of arms. */
vec3 network(vec2 p, int mask, float fillet) {
  vec2 c = vec2(0.0);
  if (mask == 3) c = vec2(0.5, -0.5);
  if (mask == 6) c = vec2(0.5, 0.5);
  if (mask == 12) c = vec2(-0.5, 0.5);
  if (mask == 9) c = vec2(-0.5, -0.5);
  if (c.x != 0.0) {
    vec2 q = p - c;
    return vec3(abs(length(q) - 0.5), atan(abs(q.y), abs(q.x)) * 0.5, 2.0);
  }
  // Opposite arms form one straight line; only the crossing of two lines gets a fillet.
  int ns = mask & 5;
  int ew = mask & 10;
  float arms = float((mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1));
  float a = ns == 5 ? abs(p.x) : ns == 1 ? seg(p, vec2(0.0, -0.5)) : ns == 4 ? seg(p, vec2(0.0, 0.5)) : 10.0;
  float b = ew == 10 ? abs(p.y) : ew == 2 ? seg(p, vec2(0.5, 0.0)) : ew == 8 ? seg(p, vec2(-0.5, 0.0)) : 10.0;
  float d = mask == 0 ? length(p) : ns == 0 ? b : ew == 0 ? a : smin(a, b, fillet);
  return vec3(d, ns != 0 ? p.y : p.x, arms);
}
float inside(float d, float r) { return 1.0 - smoothstep(r - uPixel * 0.6, r + uPixel * 0.6, d); }
float stripe(float x, float centre, float half_) { return inside(abs(x - centre), half_); }`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
ivec2 cell = ivec2(vTile);
ivec4 net = ivec4(texelFetch(tNet, cell, 0) * 255.0 + 0.5);
ivec4 info = ivec4(texelFetch(tGround, cell, 0) * 255.0 + 0.5);
vec4 over = texelFetch(tOverlay, cell, 0);
vec2 p = vPos.xz - vTile - 0.5;
vec3 glow = vec3(0.0);
float paved = 0.0;

// Terrain.
float broad = fbm(vPos.xz * 0.16);
float fine = vnoise(vPos.xz * 9.0);
float blade = vnoise(vPos.xz * 26.0);
float detail = 1.0 - smoothstep(0.02, 0.09, uPixel);
float altitude = (vPos.y - ${f(SEA_LEVEL * STEP)}) / ${f(STEP)};
vec3 grass = mix(vec3(0.13,0.31,0.108),vec3(0.365,0.48,0.155),smoothstep(0.25,0.78,broad));
grass = mix(grass, vec3(0.39, 0.395, 0.22), smoothstep(7.0, 17.0, altitude + broad * 5.0) * 0.7);
float shade = texture2D(tCanopy,vPos.xz / ${SIZE}.0).r * (1.0-uFlatten);
grass = mix(grass, vec3(0.029,0.085,0.042), shade*(0.88-0.21*fine));
vec3 ground = grass * (0.91 + 0.16 * fine + 0.19 * (blade - 0.5) * detail);
float steep = 1.0 - vUp.y;
float rock = smoothstep(0.1, 0.15, steep);
if (rock > 0.0) rock *= smoothstep(0.42, 0.68, fbm(vPos.xz * 0.9 + 4.0) + altitude * 0.012);
ground = mix(ground, vec3(0.37, 0.33, 0.27) * (0.85 + 0.3 * fine), rock * 0.75);
float shore = texture2D(tShore, vPos.xz / ${SIZE}.0).r;
float beach = smoothstep(0.34, 0.46, shore + (broad - 0.5) * 0.22) * (1.0 - smoothstep(0.3, 1.1, altitude));
beach = max(beach, smoothstep(0.02, -0.1, altitude));
ground = mix(ground, vec3(0.68, 0.565, 0.36) * (0.95 + 0.08 * blade), beach);
ground = mix(ground, vec3(0.21, 0.27, 0.23), smoothstep(0.2, -1.6, altitude));

// Zones.
int zone = info.x;
bool built = (info.y & 2) != 0;
if (zone > 0 && !built) {
  int kind = (zone - 1) % 3;
  bool dense = zone > 3;
  vec3 tint = kind == 0 ? vec3(0.13, 0.5, 0.16) : kind == 1 ? vec3(0.1, 0.32, 0.72) : vec3(0.85, 0.55, 0.06);
  float edge = max(abs(p.x), abs(p.y));
  float hatch = dense ? 0.5 + 0.5 * smoothstep(0.35, 0.65, abs(fract((p.x + p.y) * 4.0) - 0.5) * 2.0) : 0.62;
  ground = mix(ground, tint, inside(edge, 0.46) * (0.26 + 0.2 * hatch));
  ground = mix(ground, tint, inside(edge, 0.46) * (1.0 - inside(edge, 0.43)) * 0.6);
}
if ((info.y & 1) != 0) {
  float debris = smoothstep(0.42, 0.62, vnoise(vPos.xz * 7.0));
  ground = mix(ground, mix(vec3(0.3, 0.26, 0.22), vec3(0.46, 0.4, 0.34), debris), 0.85 * inside(max(abs(p.x), abs(p.y)), 0.47 + 0.03 * fine));
}

// Roads.
if (net.x > 0) {
  int mask = net.x & 15;
  vec3 r = network(p, mask, 0.16);
  float joint = stripe(fract(r.y*5.0),0.5,0.038);
  vec3 paving = vec3(0.55,0.52,0.47) * (0.95 + fine*0.1 - 0.29*detail*joint);
  paved = inside(r.x, 0.36);
  ground = mix(ground, paving, paved);
  ground = mix(ground, vec3(0.72,0.69,0.61), stripe(r.x,0.302,0.011));
  ground = mix(ground, vec3(0.054,0.049,0.05), inside(r.x,0.291));
  // Two worn tracks per lane, with a little aggregate showing through.
  float wear = stripe(abs(r.x - 0.115),0.041,0.024);
  vec3 asphalt = vec3(0.105,0.112,0.13) * (0.96 + 0.12*fine + detail*(0.16*(blade-0.5) - 0.12*wear));
  ground = mix(ground, asphalt, inside(r.x, 0.275));
  vec3 paint = vec3(0.72, 0.7, 0.62);
  if (r.z == 2.0) {
    float dash = stripe(fract(r.y * 4.0 + 0.25), 0.5, 0.24);
    ground = mix(ground, paint, inside(r.x, 0.012) * mix(0.5,dash,detail) * 0.85);
    ground = mix(ground, paint, stripe(r.x,0.235,0.007) * detail * 0.55);
  }
  if (r.z > 2.5) {
    // Zebra crossings at the arms of a junction.
    vec2 a = abs(p);
    bool vertical = a.y > a.x;
    int arm = vertical ? (p.y < 0.0 ? 1 : 4) : (p.x > 0.0 ? 2 : 8);
    float along = vertical ? a.y : a.x;
    float across = vertical ? p.x : p.y;
    float zebra = mix(0.48, stripe(fract(across * 11.0),0.5,0.24), detail);
    if ((mask & arm) != 0) ground = mix(ground, paint, stripe(along, 0.42, 0.045) * zebra * inside(abs(across), 0.25) * 0.85);
  }
  // Street lamps on this tile and around it. Their pools end within reach of these nine tiles, and melt into a line
  // of the same brightness when the whole map is in view.
  float far = smoothstep(0.04, 0.1, uPixel);
  for (int i = 0; i < 9; i++) {
    ivec2 side = ivec2(i % 3, i / 3) - 1;
    // Lamps stand on every second tile.
    if (((cell.x + cell.y + i) & 1) == 0) continue;
    vec4 lamp = texelFetch(tLamp, cell + side, 0);
    vec2 d = p + 0.5 - vec2(side) - lamp.xy;
    float reach = max(0.0, 1.0 - dot(d, d) / 1.48);
    if (lamp.x > 0.0 && reach > 0.0) glow += streetLamp(lamp.z) * reach * mix(reach / (1.0 + 16.0 * dot(d, d)), 0.17, far);
#ifndef FAIR_WEATHER
    if (uWet * lamp.x * (1.0 - far) == 0.0) continue;
    // On a wet road the light breaks into dashes that reach towards the viewer.
    vec2 q = (viewMatrix * vec4(d.x, 0.0, d.y, 0.0)).xy + vec2(0.0, 0.34);
    float dash = smoothstep(0.3, 0.7, vnoise(q * vec2(7.0, 26.0) + vec2(lamp.z * 99.0, uWind)));
    glow += streetLamp(lamp.z) * reach * uWet * (1.0 - far) * 2.6 * dash * exp(-dot(q * q, vec2(130.0, 9.0)));
#endif
  }
#ifndef FAIR_WEATHER
  glow *= 1.0 - 0.4 * uWet;
#endif
  glow *= (0.28 + 0.2 * ground) * (1.0 - smoothstep(0.29, 0.45, r.x));
}

// Ballast and sleepers stop at a level crossing. The steel rails continue through the asphalt.
if (net.y > 0) {
  vec3 r = network(p, net.y & 15, 0.02);
  float bed = net.x == 0 ? 1.0 : 1.0-inside(network(p,net.x & 15,0.16).x,0.31);
  vec3 stone = vec3(0.25,0.235,0.22) * (0.68 + 0.64*blade);
  ground = mix(ground, stone, inside(r.x, 0.195) * bed);
  float tie = mix(0.4,stripe(fract(r.y*8.0),0.5,0.21),detail);
  ground = mix(ground, vec3(0.135,0.078,0.043), inside(r.x,0.15) * tie * bed);
  ground = mix(ground, vec3(0.06,0.05,0.04), stripe(r.x,0.084,0.025));
  ground = mix(ground, vec3(0.59,0.63,0.66), stripe(r.x,0.087,0.011));
}

// Flood water.
if ((info.y & 64) != 0) {
  float swell = vnoise(vPos.xz * 3.0 + uTime * 0.6);
  ground = mix(ground, mix(vec3(0.16, 0.27, 0.27), vec3(0.3, 0.42, 0.4), swell), 0.85);
}

// The cloud casts a broad, soft shadow downsun and a tighter one at the foot.
if (uTornado.x >= 0.0) {
  vec2 offset = vPos.xz - uTornado;
  vec2 sun = vec2(viewMatrix[0].x, viewMatrix[2].x);
  float cloud = 1.0 - smoothstep(0.0, 3.4, length(offset - 1.65*sun));
  float foot = 1.0 - smoothstep(0.0, 1.05, length(offset));
  ground *= 1.0 - (0.33*cloud + 0.42*foot) * (1.0 - uPlan);
}

// Data overlay. While it changes, the colours that were there before give way to it.
int kind = int(over.y * 255.0 + 0.5);
vec4 before = uChange < 1.0 ? texelFetch(tBefore, cell, 0) : vec4(0.0);
before.rgb += ground * (1.0 - before.a);
if (kind > 0) {
  float v = over.x;
  vec3 low = DATA[3 * kind - 3], mid = DATA[3 * kind - 2], high = DATA[3 * kind - 1];
  vec3 ramp = v < 0.5 ? mix(low, mid, v * 2.0) : mix(mid, high, v * 2.0 - 1.0);
  ground = mix(ground, ramp, kind == 1 ? 0.25 + 0.6 * smoothstep(0.0, 0.25, v) : 0.78);
}
if (uChange < 1.0) ground = mix(before.rgb, ground, uChange);

// Underground view: a dark contour sheet with pipes and tunnels.
if (uUnderground > 0.0) {
  float level = vPos.y / ${f(STEP)};
  float contour = 1.0 - smoothstep(0.0, max(fwidth(level) * 1.4, 0.02), abs(fract(level + 0.5) - 0.5));
  vec3 sheet = mix(vec3(0.05, 0.065, 0.1), vec3(0.1, 0.13, 0.19), clamp(altitude / 14.0, 0.0, 1.0));
  if (altitude < 0.0) sheet = vec3(0.03, 0.08, 0.13);
  sheet = mix(sheet, vec3(0.2, 0.26, 0.36), contour * steep * 6.0);
  // As wide as the deck of a highway while that crosses the ground.
  if (net.x > 0 || net.w > 0) sheet = mix(sheet, vec3(0.2, 0.23, 0.29), inside(network(p, (net.x > 0 ? net.x : net.w) & 15, 0.1).x, net.x > 0 ? 0.26 : 0.26 + 0.2 * (1.0 - smoothstep(0.8, 1.0, uUnderground))));
  if (built) sheet = mix(sheet, vec3(0.2, 0.25, 0.34), inside(max(abs(p.x), abs(p.y)), 0.5) * 0.75);
  if (zone > 0) {
    int k = (zone - 1) % 3;
    sheet += (k == 0 ? vec3(0.0, 0.05, 0.01) : k == 1 ? vec3(0.0, 0.02, 0.07) : vec3(0.06, 0.04, 0.0));
  }
  if (info.w > 0) {
    vec3 s = network(p, info.w & 15, 0.05);
    // Tunnels without passengers are grey.
    float used = (info.w & 32) != 0 ? 1.0 : 0.0;
    sheet = mix(sheet, mix(vec3(0.3, 0.32, 0.36), vec3(0.62, 0.45, 0.12), used), inside(s.x, 0.2));
    sheet = mix(sheet, mix(vec3(0.12, 0.13, 0.15), vec3(0.16, 0.12, 0.06), used), inside(s.x, 0.14));
    sheet = mix(sheet, mix(vec3(0.5, 0.53, 0.58), vec3(1.0, 0.78, 0.3), used), stripe(s.x, 0.06, 0.016));
  }
  if (info.z > 0) {
    vec3 q = network(p, info.z & 15, 0.02);
    bool dry = (info.y & 8) != 0;
    vec3 pipe = dry ? vec3(0.6, 0.24, 0.18) : vec3(0.16, 0.58, 0.85);
    float pulse = dry ? 0.0 : 0.25 * smoothstep(0.6, 1.0, sin(q.y * 12.0 - uTime * 4.0));
    sheet = mix(sheet, pipe * 0.45, inside(q.x, 0.1));
    sheet = mix(sheet, pipe + pulse, inside(q.x, 0.065));
  }
  // It runs ahead of the light, or the land would light up before it goes dark.
  float ahead = uUnderground * (2.0 - uUnderground);
  ground = mix(ground, sheet, ahead);
  glow = mix(glow, ground * 0.3, ahead);
  ground = mix(ground, ground * 0.55, ahead);
}

// Tool preview.
if ((info.y & 48) != 0) {
  vec3 mark = (info.y & 32) != 0 ? vec3(0.95, 0.16, 0.1) : vec3(0.98, 0.96, 0.8);
  float edge = max(abs(p.x), abs(p.y));
  ground = mix(ground, mark, 0.32 + 0.45 * smoothstep(0.42, 0.47, edge));
  glow += mark * 0.12;
}
diffuseColor.rgb = ground;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
totalEmissiveRadiance += glow;`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-ground";
  return material;
}
