import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  type Material,
  Mesh,
  MeshLambertMaterial,
} from "three";
import { modelFor } from "../models/catalogue.ts";
import { SHIP_GAP } from "../models/structures.ts";
import type { City } from "../sim/city.ts";
import { SIZE } from "../sim/grid.ts";
import { surfaceHeight } from "../sim/terrain.ts";
import { createBuildingMaterial, createBuildingShadow } from "./building-material.ts";
import { underClouds } from "./clouds.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { CRUISE, Fleet, isAstern, MOST, poseOf, type Ship, startOf } from "./fleet.ts";
import { NOISE } from "./glsl.ts";
import { Instances } from "./instances.ts";
import type { Particles } from "./particles.ts";
import type { SharedUniforms } from "./uniforms.ts";

/** Paint of freighters, then of boats. */
const PAINT = [0x2f4f78, 0x8d979d, 0x2c5f58, 0x3d434d, 0xf3eee2, 0x2f5f8f, 0xc9503f, 0x3d8a86].map((hex) => {
  const { r, g, b } = new Color(hex);
  return [r, g, b] as const;
});
/** Pairs of points along each wake. */
const PAIRS = 32;

/** Draws the fleet: one draw for all hulls, one for their shadows and one for their wakes. */
export class Ships {
  readonly group = new Group();
  readonly fleet = new Fleet();
  private readonly hulls: Instances;
  private readonly wakes: Mesh<BufferGeometry>;
  private readonly place = new BufferAttribute(new Float32Array(MOST * PAIRS * 6), 3);
  private readonly foam = new BufferAttribute(new Float32Array(MOST * PAIRS * 8), 4);
  private time = 0;

  constructor(shared: SharedUniforms) {
    const material = forShips(createBuildingMaterial(shared));
    // Sails are so thin that they would shade themselves.
    const shadow = Object.assign(forShips(createBuildingShadow(shared)), {
      polygonOffset: true,
      polygonOffsetFactor: 6,
    });
    this.hulls = new Instances(material, modelFor, undefined, shadow);
    // A hull and wakes too small to see get the shaders ready now, or the first port would make the game stutter.
    const state = { turn: 0, scale: 0, tint: [1, 1, 1] as const, seed: 0, powered: 0, abandoned: 0, occupancy: 0 };
    this.hulls.add("fleet", { x: 0, y: 0, z: 0, ...state });
    this.hulls.end();
    const g = new BufferGeometry().setAttribute("position", this.place).setAttribute("foam", this.foam);
    const strip = Array.from({ length: MOST * PAIRS }, (_, i) =>
      (i + 1) % PAIRS ? [0, 2, 1, 1, 2, 3].map((k) => 2 * i + k) : [],
    );
    g.setIndex(strip.flat());
    this.wakes = new Mesh(g, wakeMaterial(shared));
    this.wakes.frustumCulled = false;
    this.wakes.renderOrder = 2;
    this.group.add(this.hulls.group, this.wakes);
  }

  /** Moves the ships on by `dt` seconds, unless the game is paused, and draws them. */
  update(c: City, dt: number, running: boolean, particles: Particles): void {
    // The first picture is for the shaders. See the constructor.
    if (this.time === 0) {
      this.time = 1;
      return;
    }
    this.fleet.advance(c, running ? dt : 0, dt);
    this.time += running ? dt : 0;
    this.hulls.begin();
    for (const s of this.fleet.ships) this.addHull(c, s, running ? dt : 0, particles);
    this.hulls.end();
    const moving = this.fleet.ships.filter((s) => s.way);
    for (const [i, s] of moving.entries()) this.addWake(s, i);
    this.wakes.visible = moving.length > 0;
    this.wakes.geometry.setDrawRange(0, moving.length * (PAIRS - 1) * 6);
    this.place.needsUpdate = this.foam.needsUpdate = moving.length > 0;
  }

  private addHull(c: City, s: Ship, dt: number, particles: Particles): void {
    const [x, z, dx, dz] = s.pose;
    const go = s.speed / CRUISE[s.kind];
    const isFreighter = s.kind === 0;
    // Everyone has a rhythm of their own. One that lies on a beach keeps still.
    const t = this.time * (isFreighter ? 0.55 : 1.5 + 0.6 * s.seed) + 40 * s.seed;
    const keel = isFreighter ? 0.06 : 0.015;
    const beach = s.way ? 0 : surfaceHeight(c.height, x, z) * STEP + keel;
    const swing = beach > WATER_Y + keel ? 0 : isFreighter ? 0.008 : 0.055;
    // Sails lean away from the wind of trees and smoke.
    const heel = s.kind === 2 ? (0.94 * dz - 0.34 * dx) * (0.05 + 0.17 * go) : 0;
    const pitch = 0.5 * swing * Math.sin(0.83 * t + 2) + (s.kind === 1 ? 0.09 * go : 0);
    this.hulls.add("fleet", {
      x,
      y: Math.max(WATER_Y + 0.007 * Math.sin(1.3 * t + 1), beach),
      z,
      turn: Math.atan2(dx, dz),
      roll: swing * (Math.sin(t) + 0.4 * Math.sin(2.3 * t)) - heel,
      tilt: [dx * pitch, dz * pitch],
      tint: PAINT[(Math.floor(97 * s.seed) % 4) + (isFreighter ? 0 : 4)],
      // The shader finds the hull in the whole part.
      seed: s.kind + 0.98 * s.seed,
      powered: 1,
      abandoned: 0,
      occupancy: s.shown,
    });
    if (!isFreighter || !s.way || s.shown < 1 || Math.floor(4 * this.time) === Math.floor(4 * (this.time - dt))) return;
    const [px, pz] = [x - 1.02 * dx, z - 1.02 * dz];
    // Less and less towards the edge of the map, where it would stay behind over nothing.
    if (Math.random() < Math.min(px, pz, SIZE - px, SIZE - pz) / 3 - 0.3)
      particles.emit("smoke", px, WATER_Y + 0.78, pz, 0.3 + 0.2 * go);
  }

  /** A strip from the bow back along the way. It widens and fades. */
  private addWake(s: Ship, slot: number): void {
    const { length, width, fine } = s.hull;
    const long = 2.7 * length + 1.5;
    const come = (s.at - startOf(s)) / 10 / fine + length / 2;
    for (let i = 0; i < PAIRS; i++) {
      const far = (i / (PAIRS - 1)) * long;
      const [x, z, dx, dz] = poseOf({ ...s, at: s.at + (length / 2 - far) * 10 * fine });
      const wide = 0.35 * width + 0.28 * far;
      // It is thin at the bow, and ends where the ship set off.
      const ends = Math.min(1, 0.25 + (1.5 * far) / length) * Math.min(1, Math.max(0, come - far));
      // It dies down while the ship changes from astern to ahead.
      const calm = Math.min(1, Math.abs(s.at - s.cusp) / 10);
      const power = ((s.shown * s.speed) / CRUISE[s.kind]) * (1 - far / long) ** 1.3 * ends * calm;
      for (const side of [0, 1]) {
        // Going astern, the wake runs the other way.
        const across = (isAstern(s) ? 1 - 2 * side : 2 * side - 1) * wide;
        this.place.setXYZ((slot * PAIRS + i) * 2 + side, x - dz * across, WATER_Y + 0.012, z + dx * across);
        this.foam.setXYZW((slot * PAIRS + i) * 2 + side, across, wide, power, width);
      }
    }
  }
}

/** Lets a material for buildings pick one hull of the fleet, and cut it off at the edge of the map like the land. */
function forShips<T extends Material>(material: T): T {
  const { onBeforeCompile } = material;
  // Where the edge cuts a ship, the inside of its far wall shows.
  material.side = DoubleSide;
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    // Its windows are known by its seed, because its place changes.
    shader.vertexShader = shader.vertexShader.replaceAll("instanceMatrix[3].", "iState.");
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vShip;")
      .replace(
        "#include <project_vertex>",
        /* glsl */ `transformed.x -= ${SHIP_GAP}.0 * floor(iState.x);
if (abs(transformed.x) > 1.0) transformed = vec3(0.0);
vShip = vec3((instanceMatrix * vec4(transformed, 1.0)).xz, iState.w);
#include <project_vertex>`,
      );
    // It appears and vanishes grain by grain.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vShip;")
      .replace(
        "#include <clipping_planes_fragment>",
        /* glsl */ `if (clamp(vShip.xy, 0.0, ${SIZE}.0) != vShip.xy) discard;
if (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) >= vShip.z) discard;`,
      );
  };
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}-ship`;
  return material;
}

/** Foam: a churned strip behind the stern and two crests that run out from the bow. */
function wakeMaterial(shared: SharedUniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    underClouds(shader, shared);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 foam;\nvarying vec4 vFoam;\nvarying vec2 vPlace;",
      )
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3(0.0, 1.0, 0.0);")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFoam = foam;\nvPlace = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float uFlatten;\nvarying vec4 vFoam;\nvarying vec2 vPlace;\n${NOISE}`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `// Aside of the way, half as wide as here, strength, beam of the hull.
float aside = abs(vFoam.x), wide = vFoam.y, power = vFoam.z, beam = vFoam.w;
vec2 grain = vPlace * 3.2 / sqrt(beam);
float froth = 0.6 * vnoise(grain + 0.25 * uWind) + 0.4 * vnoise(grain * 2.3 - 0.35 * uWind);
float churn = 1.0 - smoothstep(0.3 * beam, 0.95 * beam, aside + 0.5 * beam * (froth - 0.5));
churn *= 1.0 - smoothstep(0.3, 0.75, froth * (1.7 - power));
float crest = (aside - 0.86 * wide) / (0.09 * beam + 0.06 * wide);
crest = exp(-crest * crest) * smoothstep(0.2, 0.6, froth);
float cover = min(0.92, power * (1.1 * churn + 0.75 * crest)) * (1.0 - uFlatten);
if (cover < 0.01 || clamp(vPlace, 0.0, ${SIZE}.0) != vPlace) discard;
diffuseColor = vec4(0.86, 0.95, 0.94, cover);`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-wake";
  return material;
}
