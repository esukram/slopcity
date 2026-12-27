import {
  BufferAttribute,
  BufferGeometry,
  type DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
} from "three";
import { SEA_LEVEL, SIZE, TILES, VSIZE, xOf, yOf } from "../sim/grid.ts";
import { highest } from "../sim/terrain.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { NOISE } from "./glsl.ts";
import { waterEdgeGeometry } from "./ground.ts";
import { GroundFlag, type TileTextures } from "./tile-textures.ts";
import type { SharedUniforms } from "./uniforms.ts";

/** The sea: one plane whose colour depends on the depth read from the height texture. */
export class Water {
  readonly group = new Group();
  private readonly edge: Mesh<BufferGeometry>;

  constructor(shared: SharedUniforms, heights: DataTexture) {
    const plane = new PlaneGeometry(SIZE, SIZE);
    plane.rotateX(-Math.PI / 2);
    plane.translate(SIZE / 2, WATER_Y, SIZE / 2);
    const surface = new Mesh(plane, createWaterMaterial(shared, heights));
    surface.receiveShadow = true;
    surface.renderOrder = 1;
    const side = new MeshLambertMaterial({ color: 0x2f7f98, transparent: true, opacity: 0.72, side: DoubleSide });
    this.edge = new Mesh(new BufferGeometry(), side);
    this.group.add(surface, this.edge);
  }

  update(heights: Uint8Array): void {
    this.edge.geometry.dispose();
    this.edge.geometry = waterEdgeGeometry(heights);
  }
}

function createWaterMaterial(shared: SharedUniforms, heights: DataTexture): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ transparent: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { tHeight: { value: heights } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform sampler2D tHeight;
uniform float uTime;
uniform float uNight;
uniform float uUnderground;
uniform float uFlatten;
uniform float uPixel;
uniform vec3 uSky;
varying vec3 vPos;
${NOISE}
float bedAt(vec2 q) {
  return textureLod(tHeight, (q + 0.5) / ${VSIZE}.0, 0.0).r * 255.0;
}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
vec2 q = vPos.xz;
float bed = bedAt(q);
float depth = ${WATER_Y.toFixed(4)} - bed * ${STEP};
float sand = vnoise(q * 0.45);
float deep = smoothstep(0.0, 1.9, depth + (sand - 0.5) * 0.38);
vec3 water = mix(vec3(0.076, 0.52, 0.48), vec3(0.017, 0.143, 0.28), deep);
float detail = (1.0 - smoothstep(0.03, 0.115, uPixel)) * (1.0 - max(uFlatten, uUnderground));

// Two crossing wave trains. Short, bright reflections form only on their crests.
vec2 p = vec2(dot(q, vec2(0.8, -0.6)), dot(q, vec2(0.6, 0.8)));
float swell = vnoise(p * vec2(0.38, 0.56) + uTime * vec2(0.07, 0.18));
float chop = vnoise(p * vec2(1.6, 2.2) + uTime * vec2(-0.3, 0.74));
float wave = sin(p.y * 5.4 + uTime * 2.6 + swell * 7.5 + chop * 1.6);
float ripple = sin(dot(p, vec2(-6.8, 11.5)) + uTime * 4.1 + chop * 4.2 + swell * 4.0);
float crest = wave * 0.48 + ripple * 0.32 + (chop - 0.5) * 0.65;
float fleck = vnoise(p * vec2(3.4, 7.8) + uTime * vec2(0.3, 1.72));
water *= 1.0 + (crest * 0.15 + (swell - 0.5) * 0.24) * detail;
water = mix(water, uSky * 0.68, smoothstep(0.43, 0.98, crest) * detail * 0.19);
float glint = smoothstep(0.97, 1.26 + 2.0 * uPixel, crest + (fleck - 0.5) * 0.92 + (swell - 0.5) * 0.82);
water += mix(vec3(0.63, 0.6, 0.52), vec3(0.3, 0.46, 0.68), uNight) * glint * detail;

// The bed falls at most one step per tile. Look one tile towards higher ground
// to carry breakers across the first shallow shelf, fading out on the flats.
float wash = depth + detail * ((chop - 0.5) * 0.056 - wave * 0.022);
float foam = 0.55 * (1.0 - smoothstep(0.0, 0.08, wash));
if (bed > ${SEA_LEVEL - 2}.0 && detail > 0.001) {
  vec2 stepX = vec2(1.0, 0.0);
  float bank = max(max(bedAt(q + stepX), bedAt(q - stepX)), max(bedAt(q + stepX.yx), bedAt(q - stepX.yx)));
  float shore = min(${SEA_LEVEL}.0 - bed, 1.0) + clamp(${SEA_LEVEL}.0 - bank, 0.0, 1.0);
  float surf = (1.0 - smoothstep(0.94, 1.96, shore)) * smoothstep(0.03, 0.55, swell + 0.18 * chop) * detail;
  float lace = vnoise(q * 7.5 + uTime * vec2(0.34, 0.46));
  // Increasing phase offshore moves the lip landward, leaving scattered foam behind.
  float drift = uTime * 0.36 + p.y * 0.08 + sand * 0.48 + swell * 0.32;
  float phase = fract(shore * 0.78 + drift + chop * 0.12 + lace * 0.05) - 0.4;
  float lip = 1.0 - smoothstep(0.014, 0.074 + lace * 0.04, abs(phase));
  float froth = smoothstep(0.4, 0.62, lace - abs(phase - 0.1) * 1.6);
  water *= 1.0 + surf * 0.18 * sin(phase * PI2);
  foam += surf * (lip * (0.45 + chop * 0.65) + froth * 0.75);
}
water = mix(water, vec3(0.9, 0.99, 0.97), min(1.0, foam));
diffuseColor = vec4(water, mix(0.62, 0.95, smoothstep(0.0, 0.8, depth)) * (1.0 - uUnderground * 0.7));`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-water";
  return material;
}

/** Water standing on flooded tiles, with foam where it meets dry ground. */
export class Flood {
  readonly mesh: Mesh<BufferGeometry>;

  constructor(shared: SharedUniforms, tiles: TileTextures) {
    this.mesh = new Mesh(new BufferGeometry(), createFloodMaterial(shared, tiles));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  update(flooded: Uint8Array, height: Uint8Array): void {
    const position: number[] = [];
    for (let t = 0; t < TILES; t++) {
      if (!flooded[t]) continue;
      const x = xOf(t);
      const z = yOf(t);
      const y = highest(height, x, z) * STEP + 0.09;
      position.push(x, y, z, x, y, z + 1, x + 1, y, z, x + 1, y, z, x, y, z + 1, x + 1, y, z + 1);
    }
    if (position.length === 0 && !this.mesh.geometry.hasAttribute("position")) return;
    this.mesh.geometry.dispose();
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.computeVertexNormals();
    this.mesh.geometry = g;
  }
}

function createFloodMaterial(shared: SharedUniforms, tiles: TileTextures): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { tGround: { value: tiles.ground }, tHeight: { value: tiles.height } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform sampler2D tGround;
uniform sampler2D tHeight;
uniform float uTime;
uniform vec3 uSky;
varying vec3 vPos;
${NOISE}
/** 1 when the tile is under water, by flood or by the sea. */
float isWater(vec2 cell) {
  if (cell.x < 0.0 || cell.y < 0.0 || cell.x >= ${SIZE}.0 || cell.y >= ${SIZE}.0) return 1.0;
  int flags = int(texelFetch(tGround, ivec2(cell), 0).g * 255.0 + 0.5);
  float bed = texture2D(tHeight, (cell + 1.0) / ${VSIZE}.0).r * 255.0;
  return (flags & ${GroundFlag.flooded}) != 0 || bed < ${(SEA_LEVEL - 0.3).toFixed(1)} ? 1.0 : 0.0;
}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
vec2 q = vPos.xz;
vec2 cell = floor(q);
vec2 p = q - cell;
float dry = 1.0;
dry = min(dry, p.x + isWater(cell - vec2(1, 0)));
dry = min(dry, 1.0 - p.x + isWater(cell + vec2(1, 0)));
dry = min(dry, p.y + isWater(cell - vec2(0, 1)));
dry = min(dry, 1.0 - p.y + isWater(cell + vec2(0, 1)));
float reach = dry + (vnoise(q * 3.5 + uTime * 0.25) - 0.5) * 0.34;
float swell = vnoise(q * 1.4 + uTime * vec2(0.3, 0.2)) * 0.6 + vnoise(q * 4.0 - uTime * vec2(0.4, 0.3)) * 0.4;
vec3 water = mix(vec3(0.15, 0.3, 0.3), vec3(0.25, 0.4, 0.38), swell);
water = mix(water, uSky * 0.55, smoothstep(0.55, 0.8, swell) * 0.35);
water = mix(water, vec3(0.8, 0.86, 0.84), smoothstep(0.3, 0.16, reach) * 0.55);
diffuseColor = vec4(water, 0.86 * smoothstep(0.02, 0.16, reach));`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-flood";
  return material;
}
