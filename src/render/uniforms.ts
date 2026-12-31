import { Color, type DataTexture, type IUniform, Vector2, Vector4 } from "three";
import { createCloudTexture } from "./clouds.ts";
import { CREW_MAP } from "./crew-light.ts";
import { createFireTexture } from "./fire-light.ts";
import { createGlowTexture } from "./lamp-glow.ts";
import { createMistTexture, tileTexture } from "./tile-textures.ts";

/** Uniforms shared by all materials. */
export interface SharedUniforms {
  [name: string]: IUniform;
  uTime: IUniform<number>;
  /** Seconds of wind so far, for trees and chimney plumes. Stands still while the game is paused. */
  uWind: IUniform<number>;
  /** 0 by day, 1 at night. */
  uNight: IUniform<number>;
  /** 1 in the middle of dusk and dawn, 0 by day and at night. */
  uDusk: IUniform<number>;
  /** Hours since the last noon, 0 to 24, so that a night is one stretch. */
  uSinceNoon: IUniform<number>;
  /** Seconds in which single windows could switch. Stands still in a pause, at dusk, at bedtime and at dawn. */
  uStir: IUniform<number>;
  /** 1 while the underground view is on. */
  uUnderground: IUniform<number>;
  /** 1 while a data overlay is shown. */
  uFlatten: IUniform<number>;
  /** 1 while either of the two is on, with the light of noon. Dims all lamps on the way there. */
  uPlan: IUniform<number>;
  /** How far the data colours have changed from those before to the present ones, 0 to 1. */
  uChange: IUniform<number>;
  /** World units per pixel, for detail that fades with distance. */
  uPixel: IUniform<number>;
  /** Strength of the cloud shadows, 0 to 1. */
  uClouds: IUniform<number>;
  tClouds: IUniform<DataTexture>;
  /** Strength of the light of fires. 0 while nothing burns. */
  uFire: IUniform<number>;
  tFire: IUniform<DataTexture>;
  /** Strength of the light of beacons. 0 while no crew is out. */
  uCrew: IUniform<number>;
  tCrew: IUniform<DataTexture>;
  /** Strength of the morning mist, 0 to 1. 0 for most of the day. */
  uMist: IUniform<number>;
  tMist: IUniform<DataTexture>;
  /** Street lamps with power: position of the head in its tile, place in the switching order and height of the ground. */
  tLamp: IUniform<DataTexture>;
  tGlow: IUniform<DataTexture>;
  /** From pixels to the patches of `tGlow`: shift and scale. Last, the strength of the glow, 0 by day. */
  uGlow: IUniform<Vector4>;
  /** Strength of the rain and how wet the ground is, 0 to 1. */
  uRain: IUniform<number>;
  uWet: IUniform<number>;
  uSky: IUniform<Color>;
  /** Touchdown point for the soft shadow. Negative when the storm is hidden. */
  uTornado: IUniform<Vector2>;
}

export function createUniforms(): SharedUniforms {
  return {
    uTime: { value: 0 },
    uWind: { value: 0 },
    uNight: { value: 0 },
    uDusk: { value: 0 },
    uSinceNoon: { value: 0 },
    uStir: { value: 0 },
    uUnderground: { value: 0 },
    uFlatten: { value: 0 },
    uPlan: { value: 0 },
    uChange: { value: 1 },
    uPixel: { value: 0.02 },
    uClouds: { value: 0 },
    tClouds: { value: createCloudTexture() },
    uFire: { value: 0 },
    tFire: { value: createFireTexture() },
    uCrew: { value: 0 },
    tCrew: { value: createFireTexture(CREW_MAP, CREW_MAP) },
    uMist: { value: 0 },
    tMist: { value: createMistTexture() },
    tLamp: { value: tileTexture() },
    tGlow: { value: createGlowTexture() },
    uGlow: { value: new Vector4(0, 0, 0, 0) },
    uRain: { value: 0 },
    uWet: { value: 0 },
    uSky: { value: new Color(0x9fc4dd) },
    uTornado: { value: new Vector2(-1, -1) },
  };
}
