import { Color, type IUniform } from "three";

/** Uniforms shared by all materials. */
export interface SharedUniforms {
  [name: string]: IUniform;
  uTime: IUniform<number>;
  /** 0 by day, 1 at night. */
  uNight: IUniform<number>;
  /** 1 while the underground view is on. */
  uUnderground: IUniform<number>;
  /** 1 while a data overlay is shown. */
  uFlatten: IUniform<number>;
  /** World units per pixel, for detail that fades with distance. */
  uPixel: IUniform<number>;
  uSky: IUniform<Color>;
}

export function createUniforms(): SharedUniforms {
  return {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uUnderground: { value: 0 },
    uFlatten: { value: 0 },
    uPixel: { value: 0.02 },
    uSky: { value: new Color(0x9fc4dd) },
  };
}
