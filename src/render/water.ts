import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshLambertMaterial, PlaneGeometry } from "three";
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

  constructor(shared: SharedUniforms, tiles: TileTextures) {
    const plane = new PlaneGeometry(SIZE, SIZE);
    plane.rotateX(-Math.PI / 2);
    plane.translate(SIZE / 2, WATER_Y, SIZE / 2);
    const surface = new Mesh(plane, createWaterMaterial(shared, tiles));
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

function createWaterMaterial(shared: SharedUniforms, tiles: TileTextures): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ transparent: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { tGround: { value: tiles.ground }, tHeight: { value: tiles.height } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform sampler2D tHeight;
uniform sampler2D tGround;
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
}
float exposed(vec2 q) {
  int flags = int(textureLod(tGround, q / ${SIZE}.0, 0.0).g * 255.0 + 0.5);
  return (flags & ${GroundFlag.built}) == 0 ? 1.0 : 0.08;
}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
vec2 q = vPos.xz;
float bed = bedAt(q);
float depth = ${WATER_Y.toFixed(4)} - bed * ${STEP};
float sand = vnoise(q * 0.45);
float deep = smoothstep(0.0, 1.9, depth + (sand - 0.5) * 0.48);
vec3 water = mix(vec3(0.068, 0.54, 0.49), vec3(0.012, 0.112, 0.253), deep);
float detail = (1.0 - smoothstep(0.03, 0.115, uPixel)) * (1.0 - max(uFlatten, uUnderground));

float foam = 0.0, wash = 0.0;
if (detail > 0.001) {
  // Cross swells lose strength in the shallows, where the breakers take over.
  mat2 wind = mat2(0.92, 0.39, -0.39, 0.92);
  vec2 p = q * wind;
  float swell = vnoise(p * 0.4 + uTime * vec2(0.16, 0.08));
  float chop = vnoise(p * vec2(2.4, 1.45) + uTime * vec2(0.72, 0.42));
  float fleck = vnoise(p * vec2(7.5, 3.6) + uTime * vec2(1.8, 0.75));
  float wave = sin(p.x * 5.7 + uTime * 2.7 + swell * 11.0 + chop * 3.1);
  float ripple = sin(p.y * 6.7 + p.x * 0.7 + uTime * 3.3 + chop * 4.6 + sand * 4.9 + wave * 0.72);
  float strength = detail * smoothstep(0.0, 0.6, depth) * (0.25 + swell);
  vec2 slope = wind * vec2(wave, ripple) * (0.18 * strength);
  vec3 still = normal;
  normal = normalize(still + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y));

  // Grazing facets reflect the sky. Steeper slopes catch small flashes of sunlight.
  float grazing = 1.0 - clamp(normal.z, 0.0, 1.0);
  water = mix(water, uSky * vec3(0.38, 0.63, 0.78), grazing * grazing * strength * 0.32);
#if NUM_DIR_LIGHTS > 0
  vec3 halfway = normalize(directionalLights[0].direction + vec3(0.0, 0.0, 1.0));
  float facing = dot(normal - still, halfway) + (fleck - 0.5) * 0.16 + (chop - 0.5) * 0.08;
  float glint = smoothstep(0.14, 0.22 + 0.5 * uPixel, facing);
  glint += 0.095 * smoothstep(0.0, 0.23, facing);
  water += mix(vec3(0.78, 0.76, 0.68), vec3(0.42, 0.58, 0.76), uNight * uNight) * glint * strength;
#endif

  // Average the surrounding shallows to round headlands and shelter narrow coves.
  if (bed > ${SEA_LEVEL - 2}.0) {
    vec2 d = vec2(0.92, -0.92);
    vec4 bank = vec4(bedAt(q + d), bedAt(q - d), bedAt(q + d.xx), bedAt(q - d.xx));
    float openSea = dot(clamp(${SEA_LEVEL}.0 - bank, 0.0, 1.0), vec4(0.25));
    float shore = min(${SEA_LEVEL}.0 - bed, 1.0) + openSea * 2.0 - 1.0;

    // Interpolate the building flag between tile centres to calm the water around piers.
    vec2 h = vec2(0.5, -0.5), f = smoothstep(0.0, 1.0, fract(q - 0.5));
    float exposure = mix(mix(exposed(q - h.xx), exposed(q + h), f.x),
                         mix(exposed(q - h), exposed(q + h.xx), f.x), f.y);
    float sets = sin(uTime * 0.73 + p.y * 0.68 + sand * 2.1);
    float surf = detail * exposure * (1.0 - smoothstep(0.96, 1.96, shore));
    surf *= smoothstep(0.34, 0.94, swell + openSea * 0.56 + sets * 0.23);
    float lace = vnoise(q * 12.0 + uTime * vec2(0.34, 0.46) + fleck * 0.75);

    // The sets change both the strength and spacing of the incoming foam fronts.
    float drift = uTime * 0.36 + p.x * 0.11 + sets * 0.21 + sand * 0.35 + swell * 0.33;
    float phase = fract(shore * 0.78 + drift + chop * 0.12 + lace * 0.052) - 0.4;
    float lip = 1.0 - smoothstep(0.014, 0.063 + lace * 0.068, abs(phase));
    float froth = smoothstep(0.34, 0.60, lace - abs(phase - 0.1) * 1.55);
    float roll = sin(phase * PI2);
    water *= 1.0 + surf * vec3(0.24, 0.34, 0.44) * roll;
    foam = surf * (lip * (0.45 + chop * 0.85) + froth * (0.16 + fleck));
    wash = (0.5 - roll * 0.5) * detail * (1.0 - smoothstep(0.0, 0.12, depth));
  }
}
foam += 0.62 * (1.0 - smoothstep(0.0, 0.105, depth + wash * 0.078));
water = mix(water, vec3(0.9, 0.99, 0.97), min(1.0, foam));
float opacity = mix(0.68, 0.95, smoothstep(0.0, 0.8, depth)) - wash * 0.44;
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
