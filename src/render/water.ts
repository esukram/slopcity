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
uniform vec3 uSky;
varying vec3 vPos;
${NOISE}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
vec2 q = vPos.xz;
float bed = texture2D(tHeight, (vPos.xz + 0.5) / ${VSIZE}.0).r * 255.0 * ${STEP};
float depth = ${WATER_Y.toFixed(4)} - bed;
float t = smoothstep(0.1, 1.9, depth + (vnoise(q * 0.5) - 0.5) * 0.5);
vec3 water = mix(vec3(0.16, 0.46, 0.47), vec3(0.035, 0.175, 0.29), t);
float swell = vnoise(q * 0.9 + uTime * vec2(0.22, 0.13)) * 0.6 + vnoise(q * 2.3 - uTime * vec2(0.17, 0.25)) * 0.4;
water = mix(water, uSky * 0.55, smoothstep(0.45, 0.8, swell) * 0.28);
float glint = smoothstep(0.79, 0.86, vnoise(q * 5.5 + uTime * vec2(0.5, -0.35)) * 0.55 + swell * 0.5);
water += glint * 0.22 * (1.0 - uNight * 0.7);
float line = depth + (vnoise(q * 3.0 + uTime * 0.15) - 0.5) * 0.09;
float surf = (1.0 - smoothstep(0.03, 0.1, line)) * 0.75;
surf += smoothstep(0.022, 0.0, abs(line - 0.16 - 0.03 * sin(uTime * 0.7 + (q.x + q.y) * 0.5))) * 0.3;
water = mix(water, vec3(0.86, 0.93, 0.92), clamp(surf, 0.0, 1.0));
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
