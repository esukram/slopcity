import { Color, DirectionalLight, Group, HemisphereLight, Vector3 } from "three";
import type { CityCamera } from "./camera.ts";
import { ELEVATION } from "./constants.ts";
import type { SharedUniforms } from "./uniforms.ts";

const SHADOW_MAP = 2048;
const LIGHT_DISTANCE = 180;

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
const NIGHT: Mood = {
  sun: new Color(0x8fb0ea),
  sunPower: 0.55,
  sky: new Color(0x5570a8),
  bounce: new Color(0x2a2c40),
  fill: 0.62,
  background: new Color(0x1b2436),
};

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

  constructor(private readonly shared: SharedUniforms) {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = LIGHT_DISTANCE * 2;
    this.group.add(this.sun, this.sun.target, this.sky);
  }

  /** `hour` is 0..24 and purely cosmetic. */
  update(hour: number, view: CityCamera, width: number, height: number): void {
    const day = smooth(5.5, 8, hour) * (1 - smooth(17.5, 20, hour));
    const dusk = Math.max(0, 1 - Math.abs(hour - 18.6) / 1.5) + Math.max(0, 1 - Math.abs(hour - 6.4) / 1.2);
    const blend = (pick: (m: Mood) => Color, out: Color) =>
      out
        .copy(pick(NIGHT))
        .lerp(pick(DAY), day)
        .lerp(pick(DUSK), Math.min(1, dusk) * 0.8);
    const value = (pick: (m: Mood) => number) => {
      const base = pick(NIGHT) + (pick(DAY) - pick(NIGHT)) * day;
      return base + (pick(DUSK) - base) * Math.min(1, dusk) * 0.6;
    };
    blend((m) => m.sun, this.sun.color);
    blend((m) => m.sky, this.sky.color);
    blend((m) => m.bounce, this.sky.groundColor);
    blend((m) => m.background, this.background);
    this.sun.intensity = value((m) => m.sunPower);
    this.sky.intensity = value((m) => m.fill);
    this.shared.uNight.value = 1 - smooth(5.8, 7.2, hour) * (1 - smooth(17.8, 19.4, hour));
    const { uNight, uFlatten, uUnderground } = this.shared;
    this.shared.uClouds.value = (1 - uNight.value) * (1 - uFlatten.value) * (1 - uUnderground.value);
    this.shared.uSky.value.copy(this.sky.color);
    // Overlays press the city flat; its shadows would stay long.
    this.sun.shadow.intensity = 1 - this.shared.uFlatten.value;
    this.fitShadow(view, width, height, dusk > 0.1 ? 0.62 : 0.86);
  }

  /** Fits the shadow map to the visible ground, in fixed size steps and snapped to texels. */
  private fitShadow(view: CityCamera, width: number, height: number, elevation: number): void {
    const azimuth = view.azimuth + 1.15;
    this.dir.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation));
    const reach = Math.hypot(width / 2 / view.zoom, height / 2 / view.zoom / Math.sin(ELEVATION)) + 6;
    const size = Math.min(110, 1.3 ** Math.ceil(Math.log(reach) / Math.log(1.3)));
    const texel = (size * 2) / SHADOW_MAP;
    // Bias in world units. A fixed depth offset detached the shadows of single-storey buildings.
    const camera = this.sun.shadow.camera;
    this.sun.shadow.bias = (-0.6 * texel) / (camera.far - camera.near);
    this.sun.shadow.normalBias = texel * 0.8;
    this.right.set(-this.dir.z, 0, this.dir.x).normalize();
    this.up.crossVectors(this.dir, this.right);
    const u = view.target.dot(this.right);
    const v = view.target.dot(this.up);
    const target = this.sun.target.position.copy(view.target);
    target.addScaledVector(this.right, Math.round(u / texel) * texel - u);
    target.addScaledVector(this.up, Math.round(v / texel) * texel - v);
    this.sun.position.copy(target).addScaledVector(this.dir, LIGHT_DISTANCE);
    if (camera.right !== size) {
      camera.left = -size;
      camera.right = size;
      camera.top = size;
      camera.bottom = -size;
      camera.updateProjectionMatrix();
    }
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
