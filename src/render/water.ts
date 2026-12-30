import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshLambertMaterial, PlaneGeometry } from "three";
import { SEA_LEVEL, SIZE, TILES, VSIZE, xOf, yOf } from "../sim/grid.ts";
import { highest } from "../sim/terrain.ts";
import { underClouds } from "./clouds.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { WATER_LIGHT } from "./glsl.ts";
import { waterEdgeGeometry } from "./ground.ts";
import { GroundFlag, type TileTextures } from "./tile-textures.ts";
import type { SharedUniforms } from "./uniforms.ts";

/** One sea plane with depth from the seabed and sheltered surf beside structures. */
export class Water {
  readonly group = new Group();
  private readonly edge: Mesh<BufferGeometry>;

  constructor(shared: SharedUniforms, tiles: TileTextures) {
    const plane = new PlaneGeometry(SIZE, SIZE);
    plane.rotateX(-Math.PI / 2);
    plane.translate(SIZE / 2, WATER_Y, SIZE / 2);
    const surface = new Mesh(plane, createWaterMaterial(shared, tiles));
    surface.receiveShadow = true;
    surface.renderOrder = 1;
    const side = new MeshLambertMaterial({ color: 0x2f7f98, transparent: true, opacity: 0.72, side: DoubleSide });
    side.onBeforeCompile = (shader) => {
      underClouds(shader, shared);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${WATER_LIGHT}`)
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.rgb = waterLight(diffuseColor.rgb, CALM, 0.0);",
        );
    };
    this.edge = new Mesh(new BufferGeometry(), side);
    this.group.add(surface, this.edge);
  }

  update(heights: Uint8Array): void {
    this.edge.geometry.dispose();
    this.edge.geometry = waterEdgeGeometry(heights);
  }
}

function createWaterMaterial(shared: SharedUniforms, tiles: TileTextures): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ transparent: true });
  material.onBeforeCompile = (shader) => {
    underClouds(shader, shared);
    Object.assign(shader.uniforms, { tGround: { value: tiles.ground }, tHeight: { value: tiles.height } });
    shader.uniforms.tLamp = { value: tiles.lamp };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform sampler2D tHeight;
uniform sampler2D tGround;
uniform float uUnderground;
uniform float uFlatten;
uniform vec3 uSky;
varying vec3 vPos;
${WATER_LIGHT}
float bedAt(vec2 q) {
  return textureLod(tHeight, (q + 0.5) / ${VSIZE}.0, 0.0).r * 255.0;
}
float exposed(vec2 q) {
  int flags = int(textureLod(tGround, (floor(q) + 0.5) / ${SIZE}.0, 0.0).g * 255.0 + 0.5);
  return (flags & ${GroundFlag.built | GroundFlag.bridge}) == 0 ? 1.0 : 0.08;
}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
vec2 q = vPos.xz;
float bed = bedAt(q);
float depth = ${WATER_Y.toFixed(4)} - bed * ${STEP};
// Sample across the shelf and along the wind to smooth the terraced bed.
vec2 d = vec2(0.95, 0.53), e = vec2(-d.y, d.x);
vec4 bank = vec4(bedAt(q + d), bedAt(q - d), bedAt(q + e), bedAt(q - e));
float basin = depth + (bed - dot(bank, vec4(0.25))) * ${STEP} * 0.75;
float sand = vnoise(q * 0.45);
float detail = (1.0 - smoothstep(0.03, 0.115, uPixel)) * (1.0 - max(uFlatten, uUnderground));
float deep = smoothstep(0.0, 1.9, basin + (sand - 0.5) * (0.24 + 0.32 * detail));
vec3 water = mix(vec3(0.068, 0.54, 0.49), vec3(0.012, 0.112, 0.253), deep);
water = mix(water, vec3(0.16, 0.34, 0.4), 0.3 * uFlatten);
if (detail > 0.001) {
  mat2 wind = mat2(0.94, 0.34, -0.34, 0.94);
  vec2 p = q * wind;
  float swell = vnoise(p * vec2(0.39, 0.49) + uTime * vec2(0.18, 0.09));
  float chop = vnoise(p * vec2(1.95, 1.64) + uTime * vec2(1.0, 0.25));
  float fleck = vnoise(p * vec2(8.7, 5.2) + uTime * vec2(3.1, 0.82) + chop);
  // Look along the wind for an opposing shore. Both swells travel over flat shelves.
  float offshore = smoothstep(0.24, 1.24, basin);
  vec2 reach = wind[0] * 4.5;
  float lee = (1.0 - offshore) * smoothstep(0.0, 1.5, bedAt(q + reach) - bedAt(q - reach));
  float bend = 4.5 * (offshore - 1.0);
  float incoming = p.x * 3.95 + uTime * 2.8 + swell * 10.1 + chop * 2.35 + bend;
  float returning = dot(p, vec2(-3.65, -1.7)) + uTime * 2.55 + sand * 6.6 + chop * 1.6 + bend;
  float wave = mix(sin(incoming), sin(returning), lee);
  float ripple = sin(dot(p, vec2(4.2, 5.8)) + uTime * 4.2 + chop * 4.4 + swell * 6.1 + wave);
  ripple = mix(ripple, sin(returning * 1.53 + p.y * 3.6 + chop * 1.9), lee);
  float strength = detail * smoothstep(0.0, 0.41, basin) * (0.25 + swell);
  // Tilt on the faces, a quarter cycle away from the bright crest.
  vec2 slope = mix(vec2(-cos(incoming), 0.0), vec2(0.86, 0.4) * cos(returning), lee);
  slope = wind * (slope + vec2(0.27 - lee * 0.64, 0.55) * ripple) * (0.19 * strength);
  water *= 1.0 + strength * (wave * 0.17 + (swell - 0.5) * 0.2);
  vec3 still = normal;
  normal = normalize(still + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y));

  // Thin lines of focused light play across the sandy bottom.
  float caustic = 1.0 - smoothstep(0.015, 0.24 + swell * 0.24, abs(wave + ripple * 0.46 + chop - 0.5));
  caustic *= smoothstep(0.29, 0.8, mix(chop, swell, 0.4)) * (1.0 - offshore);
  water += vec3(0.075, 0.122, 0.094) * caustic * strength * (1.0 - uNight);

  // Grazing facets reflect the sky. Steeper slopes catch small flashes of sunlight.
  float grazing = 1.0 - clamp(normal.z, 0.0, 1.0);
  water = mix(water, uSky * vec3(0.38, 0.63, 0.78), grazing * grazing * strength * 0.32);
#if NUM_DIR_LIGHTS > 0
  vec3 halfway = normalize(directionalLights[0].direction + vec3(0.0, 0.0, 1.0));
  float facing = dot(normal - still, halfway) + (fleck - 0.5) * 0.21 + (chop - 0.5) * 0.06;
  water = waterLight(water, mix(CALM, facing, detail), cloudShade(q).g);
  float glint = smoothstep(0.14, 0.23 + uPixel, facing) * (0.25 + fleck * 0.75);
  glint += 0.065 * smoothstep(0.38, 1.32, wave + ripple * 0.38 + (fleck - 0.5) * 0.25);
  glint *= cloudShade(q).g * (1.0 - uDusk);
  water += mix(vec3(0.72, 0.7, 0.62), vec3(0.42, 0.58, 0.76), uNight * uNight) * glint * strength;
#endif

  float openSea = dot(smoothstep(-0.36, 1.0, ${SEA_LEVEL}.0 - bank), vec4(0.25));
  float waterline = 1.0;

  // Tile corners differ by at most one step, so two steps down every neighbour is wet.
  if (bed > ${SEA_LEVEL - 2}.0) {
    float shore = (openSea - 0.5) * 3.0 + smoothstep(-0.12, 1.0, ${SEA_LEVEL}.0 - bed) * 0.5;

    // Interpolate shelter between tile centres around piers and bridge abutments.
    vec2 h = vec2(0.5, -0.5), f = smoothstep(0.0, 1.0, fract(q - 0.5));
    float exposure = mix(mix(exposed(q - h.xx), exposed(q + h), f.x),
                         mix(exposed(q - h), exposed(q + h.xx), f.x), f.y);
    float sets = sin(uTime * 0.73 + p.y * 0.68 + sand * 2.1);
    float surf = detail * exposure * exposure * (1.0 - smoothstep(1.0, 2.0, shore));
    surf *= smoothstep(0.29, 0.94, swell + openSea * 0.52 + sets * 0.24);
    float lace = vnoise(p * 11.0 + uTime * vec2(0.28, 0.34) + vec2(chop, fleck) * 0.52);

    // The sets change both the strength and spacing of the incoming foam fronts.
    float drift = uTime * 0.36 + p.x * 0.1 + sets * 0.22 + sand * 0.4 + swell * 0.38;
    float phase = fract(shore * 0.73 + drift + chop * 0.1 + lace * 0.04) - 0.4;
    float lip = 1.0 - smoothstep(0.012, 0.06 + lace * 0.08, abs(phase));
    float froth = smoothstep(0.32, 0.7, lace + fleck * 0.15 - abs(phase - 0.1) * 1.7);
    water *= 1.0 + surf * vec3(0.25, 0.4, 0.5) * sin(phase * PI2);
    float foam = surf * (lip * (0.45 + chop * 0.95) + froth * (0.16 + fleck * 0.88));

    // The wash follows the set, independent of local depth so it retreats as one sheet.
    float wash = (0.045 - sin(drift * PI2 + 1.1) * 0.04 + (chop - lace) * 0.028) * detail * exposure;
    float edge = min(depth, basin - 0.04) - wash;
    foam += (0.19 + 0.35 * swell + 0.15 * sets) * detail * exposure * (1.0 - smoothstep(0.006, 0.058, abs(edge - 0.03)));
    water = mix(water, vec3(0.64, 0.54, 0.36), detail * (1.0 - smoothstep(-0.015, 0.1, edge)));
    water = mix(water, vec3(0.9, 0.99, 0.97), min(1.0, foam) * smoothstep(-0.04, 0.04, edge));
    waterline = smoothstep(-0.02, 0.04, edge);
  }
  // Lamps stand on dry ground, so the open sea has none in reach.
  if (openSea < 1.0) totalEmissiveRadiance += lampStreaks(q, fleck) * waterline * min(1.0, 20.0 - 20.0 * openSea);
} else {
  water = waterLight(water, CALM, 0.0);
}
float opacity = mix(0.68, 0.95, smoothstep(0.0, 0.8, basin)) * smoothstep(-0.05, 0.05, depth);
diffuseColor = vec4(water, opacity * (1.0 - uUnderground * 0.7));`,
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
  material.defines = { FLOOD: "" };
  material.onBeforeCompile = (shader) => {
    underClouds(shader, shared);
    Object.assign(shader.uniforms, { tGround: { value: tiles.ground }, tHeight: { value: tiles.height } });
    shader.uniforms.tLamp = { value: tiles.lamp };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform sampler2D tGround;
uniform sampler2D tHeight;
uniform vec3 uSky;
varying vec3 vPos;
${WATER_LIGHT}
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
float ripple = vnoise(q * mat2(0.94, 0.34, -0.34, 0.94) * vec2(10.0, 5.0) + uTime * vec2(1.8, 0.5)) - 0.5;
water = mix(water, uSky * 0.55, smoothstep(0.55, 0.8, swell) * 0.35);
water = waterLight(water, mix((swell - 0.5) * 0.2 + ripple * 0.3, CALM, smoothstep(0.02, 0.08, uPixel)), cloudShade(q).g);
water = mix(water, vec3(0.8, 0.86, 0.84), smoothstep(0.3, 0.16, reach) * 0.55);
totalEmissiveRadiance += lampStreaks(q, ripple + 0.5);
diffuseColor = vec4(water, 0.86 * smoothstep(0.02, 0.16, reach));`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-flood";
  return material;
}
