import { Color, DirectionalLight, type Frustum, Group, HemisphereLight, MathUtils, Matrix4, Vector3 } from "three";
import { hash2 } from "../sim/rng.ts";
import type { CityCamera } from "./camera.ts";
import { ELEVATION } from "./constants.ts";
import type { SharedUniforms } from "./uniforms.ts";

const SHADOW_MAP = 2048;
const LIGHT_DISTANCE = 180;
/** Heights of sun and moon in radians. Any lower, and the steepest slopes would cut dark notches into the hills. */
const HIGHEST = 0.86;
const LOWEST = 0.5;
/** The sun stands this much further back in the morning and further forward in the evening. More would light the right walls. */
const SWING = 0.25;

interface Mood {
  sun: Color;
  sunPower: number;
  sky: Color;
  bounce: Color;
  fill: number;
  background: Color;
}

const DAY: Mood = {
  sun: new Color(0xfff0d2),
  sunPower: 2.75,
  sky: new Color(0xc4dcf2),
  bounce: new Color(0x9c8a68),
  fill: 1.55,
  background: new Color(0xbcd3de),
};
const DUSK: Mood = {
  sun: new Color(0xffa35c),
  sunPower: 2.2,
  sky: new Color(0xb8a8cc),
  bounce: new Color(0x7a6258),
  fill: 1.2,
  background: new Color(0xd9b3a0),
};
const DAWN: Mood = {
  sun: new Color(0xffd4b2),
  sunPower: 2.85,
  sky: new Color(0x98bcf4),
  bounce: new Color(0x6c8a80),
  fill: 1.28,
  background: new Color(0xdccdd2),
};
const NIGHT: Mood = {
  sun: new Color(0x8fb0ea),
  sunPower: 0.55,
  sky: new Color(0x5570a8),
  bounce: new Color(0x2a2c40),
  fill: 0.62,
  background: new Color(0x1b2436),
};
/** All light under rain clouds. */
const RAIN = new Color(0xc2c8cc);

/**
 * Sun, sky and shadows. The light turns with the camera, so the left walls on screen are always
 * the bright ones.
 */
export class Daylight {
  readonly group = new Group();
  readonly background = new Color();
  private readonly sun = new DirectionalLight();
  private readonly sky = new HemisphereLight();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly dir = new Vector3();
  private readonly skew = new Matrix4();

  constructor(private readonly shared: SharedUniforms) {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = LIGHT_DISTANCE * 2;
    this.group.add(this.sun, this.sun.target, this.sky);
  }

  /**
   * `time` is 0..24 and `rain` the strength of rain clouds, 0..1. Both are purely cosmetic. Overlays and the underground
   * view use exact noon. On the way there the two lights blend, so that no other hour shows in between.
   */
  update(time: number, rain: number, view: CityCamera, width: number, height: number): void {
    const plan = this.shared.uPlan.value;
    const [hour, cover] = plan === 1 ? [12, 0] : [time, rain];
    const day = smooth(5.5, 8, hour) * (1 - smooth(17.5, 20, hour));
    const dusk = Math.max(0, 1 - Math.abs(hour - 18.6) / 1.5);
    // The colours of the morning come before its light does.
    const dawn = (from: number, to: number) => smooth(from, to, hour) * (1 - smooth(6.4, 8.3, hour));
    const blend = (pick: (m: Mood) => Color, out: Color, morning = dawn(4.6, 5.8)) =>
      out
        .copy(pick(NIGHT))
        .lerp(pick(DAY), day)
        .lerp(pick(DUSK), dusk * 0.8)
        .lerp(pick(DAWN), morning)
        .lerp(RAIN, cover * day);
    const value = (pick: (m: Mood) => number) => {
      const base = pick(NIGHT) + (pick(DAY) - pick(NIGHT)) * day;
      const lit = base + (pick(DUSK) - base) * dusk * 0.6;
      return lit + (pick(DAWN) - lit) * dawn(4.8, 6.6);
    };
    blend((m) => m.sun, this.sun.color);
    blend((m) => m.sky, this.sky.color);
    blend((m) => m.bounce, this.sky.groundColor);
    blend((m) => m.background, this.background, dawn(4.8, 6.6));
    this.sun.intensity = value((m) => m.sunPower);
    // The clouds take the sun, see CLOUDS, and scatter its light.
    this.sky.intensity = value((m) => m.fill) * (1 + (0.25 + 0.15 * day) * cover);
    if (plan > 0 && plan < 1) {
      const colours = [this.sun.color, DAY.sun, this.sky.color, DAY.sky, this.sky.groundColor, DAY.bounce];
      colours.push(this.background, DAY.background);
      for (let i = 0; i < colours.length; i += 2)
        for (const k of ["r", "g", "b"] as const) colours[i][k] = between(colours[i][k], colours[i + 1][k], plan);
      this.sun.intensity = between(this.sun.intensity, DAY.sunPower, plan);
      this.sky.intensity = between(this.sky.intensity, DAY.fill, plan);
    }
    this.shared.uNight.value = nightAt(hour) * (1 - plan);
    this.shared.uDusk.value = (dusk + Math.max(0, 1 - Math.abs(hour - 6.4) / 1.2)) * (1 - 0.8 * cover) * (1 - plan);
    this.shared.uSinceNoon.value = (hour + 12) % 24;
    this.shared.uSky.value.copy(this.sky.color);
    // Overlays press the city flat; its shadows would stay long.
    this.sun.shadow.intensity = 1 - this.shared.uFlatten.value;
    // The sun sinks until 20:00. There the moon takes over, climbs until 0:45 and is back down at 5:30 for the sun.
    const sinceNoon = this.shared.uSinceNoon.value;
    const evening = smooth(0, 8, sinceNoon) * (1 - smooth(8, 12.75, sinceNoon));
    const morning = smooth(12.75, 17.5, sinceNoon) * (1 - smooth(17.5, 24, sinceNoon));
    // Fixed daylight and overlays use exact noon. Without a past, their pictures are always the same.
    if (sinceNoon === 0) this.sun.target.position.set(0, 0, 0);
    // The morning sun faces the steepest slopes, so it has to stay a little higher.
    const elevation = HIGHEST - (HIGHEST - LOWEST) * (evening + 0.9 * morning) * (1 - plan);
    this.fitShadow(view, width, height, elevation, SWING * (morning - evening) * (1 - plan));
  }

  /** The space in which a caster can reach the visible ground. */
  get casting(): Frustum {
    return this.sun.shadow.getFrustum();
  }

  /**
   * Fits the shadow map to the visible ground, in fixed size steps. Its texels lie on the ground as they do at noon and
   * keep their place while the view pans and the sun moves, or the edges of all shadows would crawl.
   */
  private fitShadow(view: CityCamera, width: number, height: number, elevation: number, swing: number): void {
    const noon = view.azimuth + 1.15;
    const azimuth = noon + swing;
    this.dir.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation));
    const reach = Math.hypot(width / 2 / view.zoom, height / 2 / view.zoom / Math.sin(ELEVATION)) + 6;
    const size = Math.min(110, 1.3 ** Math.ceil(Math.log(reach) / Math.log(1.3)));
    const texel = (size * 2) / SHADOW_MAP;
    const high = Math.sin(HIGHEST);
    // Bias in world units. A fixed depth offset detached the shadows of single-storey buildings.
    const camera = this.sun.shadow.camera;
    this.sun.shadow.bias = (-0.6 * texel) / (camera.far - camera.near);
    this.sun.shadow.normalBias = texel * 0.8;
    this.right.set(-Math.sin(noon), 0, Math.cos(noon));
    this.up.set(-Math.cos(noon), 0, -Math.sin(noon));
    // Whole texels from the last centre, measured where its light meets the ground.
    const target = this.sun.target.position.sub(view.target);
    target.addScaledVector(this.dir, -target.y / this.dir.y);
    const u = target.dot(this.right);
    const v = target.dot(this.up) * high;
    target.copy(this.right).multiplyScalar(u - Math.round(u / texel) * texel);
    target.addScaledVector(this.up, (v - Math.round(v / texel) * texel) / high);
    const depth = LIGHT_DISTANCE - target.dot(this.dir);
    this.sun.position.copy(target.add(view.target)).addScaledVector(this.dir, depth);
    // A low sun would stretch the texels and a swing would turn them. A flatter, skewed map makes up for both.
    camera.left = -size;
    camera.right = size;
    camera.top = (size * Math.sin(elevation)) / high;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    const [c, s] = [Math.cos(swing), Math.sin(swing)];
    camera.projectionMatrix.premultiply(this.skew.set(c, s / high, 0, 0, -s * high, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
    this.group.updateMatrixWorld();
    this.sun.shadow.updateMatrices(this.sun);
  }
}

/** Halfway between two strengths of light as the eye sees them. A plain mean would look almost like the brighter one. */
const between = (a: number, b: number, t: number): number => MathUtils.lerp(Math.sqrt(a), Math.sqrt(b), t) ** 2;

/** 0 by day, 1 at night. */
export const nightAt = (hour: number): number => 1 - smooth(5.8, 7.2, hour) * (1 - smooth(17.8, 19.4, hour));

/** Strength of the morning mist. It gathers before sunrise and burns off from seven to half past eight. */
export const mistAt = (hour: number): number => smooth(4.5, 6, hour) * (1 - smooth(6.8, 8.8, hour));

/** How hard it rains and how wet the ground is, each 0 to 1. */
export const DRY = { rain: 0, wet: 0 };
/** Seconds of play from one shower to the next, on average. */
export const CYCLE = 480;

/** A shower of 72 seconds in every cycle, after two to four minutes. The ground dries half a minute later. */
export function showerAt(seconds: number): typeof DRY {
  const turn = Math.floor(seconds / CYCLE);
  const t = seconds - turn * CYCLE - 120 - 120 * hash2(turn, 0, 13);
  return { rain: smooth(0, 14, t) * (1 - smooth(56, 72, t)), wet: smooth(4, 24, t) * (1 - smooth(62, 102, t)) };
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
