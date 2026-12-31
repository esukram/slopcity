import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  Points,
  ShaderMaterial,
  SRGBColorSpace,
  UniformsLib,
  UniformsUtils,
  type Vector3,
} from "three";
import { hash2 } from "../sim/rng.ts";
import { CLOUDS } from "./clouds.ts";
import { ELEVATION } from "./constants.ts";
import { FIRE_LIGHT } from "./fire-light.ts";
import { NOISE } from "./glsl.ts";
import type { SharedUniforms } from "./uniforms.ts";

/**
 * Slots end here for plumes, for fires and small dust, and for the dust of falling buildings. So a fire that burns on
 * during a pause never uses up the plumes, and an earthquake never uses up the flames.
 */
const ENDS = [5000, 6400, 7600];
const PLUMES = ENDS[0];
const MAX = ENDS[2];

export type PuffKind = "smoke" | "steam" | "soot" | "flame" | "dust" | "grit" | "burst";
/** Colours are linear light, so they look much brighter on screen than the numbers suggest. */
const LOOK: Record<
  PuffKind,
  { color: [number, number, number]; life: number; rise: number; size: number; grow: number; alpha: number }
> = {
  // Chimney smoke and steam are lit, so theirs is the colour of the puff itself.
  smoke: { color: [0.34, 0.32, 0.31], life: 6.2, rise: 0.5, size: 0.24, grow: 0.15, alpha: 0.64 },
  steam: { color: [0.75, 0.77, 0.79], life: 7, rise: 0.5, size: 0.5, grow: 0.19, alpha: 0.85 },
  // Smoke of a burning building.
  soot: { color: [0.055, 0.052, 0.055], life: 4.2, rise: 0.42, size: 0.16, grow: 0.17, alpha: 0.5 },
  flame: { color: [1, 0.063, 0.003], life: 0.73, rise: 0.98, size: 0.39, grow: -0.44, alpha: 1 },
  dust: { color: [0.62, 0.52, 0.4], life: 1.1, rise: 0.25, size: 0.2, grow: 0.5, alpha: 0.6 },
  // What a rising building stirs up at its foot.
  grit: { color: [0.44, 0.37, 0.27], life: 0.9, rise: 0.12, size: 0.3, grow: 0.5, alpha: 0.3 },
  // What rolls away from a falling one. It is lit like a plume.
  burst: { color: [0.5, 0.44, 0.35], life: 1.7, rise: 0.16, size: 0.62, grow: 0.5, alpha: 0.7 },
};

const isPlume = (kind: PuffKind) => kind === "smoke" || kind === "steam";

/** Billowing chimney plumes, and flames, soot and dust as soft round sprites. Purely visual, so plain random is fine. */
export class Particles {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly position = new Float32Array(MAX * 3);
  private readonly look = new Float32Array(MAX * 4);
  private readonly shape = new Float32Array(MAX * 3);
  private readonly speed = new Float32Array(MAX * 3);
  private readonly grow = new Float32Array(MAX);
  private readonly age = new Float32Array(MAX).fill(1e9);
  /** Where a puff comes from. NaN for smoke whose building is gone. */
  private readonly home = new Float32Array(MAX * 2);
  private readonly kind: PuffKind[] = new Array(MAX).fill("smoke");
  /** Slots in drawing order: plumes from back to front, then everything else. */
  private readonly order = new Uint16Array(MAX);
  private readonly depth = new Float32Array(PLUMES);
  private readonly next = [0, ENDS[0], ENDS[1]];
  private readonly scale = { value: 30 };
  private readonly wind: { value: number };

  constructor(shared: SharedUniforms) {
    this.wind = shared.uWind;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
    g.setAttribute("look", new BufferAttribute(this.look, 4).setUsage(DynamicDrawUsage));
    g.setAttribute("shape", new BufferAttribute(this.shape, 3).setUsage(DynamicDrawUsage));
    // On Windows, gl_VertexID can shift as the lowest live index changes, making every plume flicker.
    // Store a small phase per slot so the noise stays with the puff and keeps its fine detail.
    const phase = Float32Array.from({ length: MAX }, (_, i) => hash2(i, 0, 0) * 64);
    g.setAttribute("phase", new BufferAttribute(phase, 1));
    g.setIndex(new BufferAttribute(this.order, 1).setUsage(DynamicDrawUsage));
    const material = new ShaderMaterial({
      uniforms: {
        ...UniformsUtils.clone(UniformsLib.lights),
        uScale: this.scale,
        uNight: shared.uNight,
        uPlan: shared.uPlan,
        uTime: shared.uTime,
        uWind: shared.uWind,
        uClouds: shared.uClouds,
        uRain: shared.uRain,
        tClouds: shared.tClouds,
        uFire: shared.uFire,
        tFire: shared.tFire,
      },
      lights: true,
      vertexShader: /* glsl */ `
attribute vec4 look;
attribute vec3 shape;
attribute float phase;
uniform float uScale, uPlan;
varying vec4 vLook;
varying float vStyle;
varying float vAge;
varying float vPhase;
varying float vDetail;
varying vec2 vTurn;
varying float vTilt;
varying vec3 vSun;
varying vec3 vFire;
${CLOUDS}
${FIRE_LIGHT}
void main() {
  vLook = vec4(look.rgb, look.a * (1.0 - uPlan) * (1.0 - uPlan));
  vSun = cloudShade(position.xz);
  // Smoke catches the light of a fire from below.
  vFire = uFire > 0.0 ? fireLight(position, -viewMatrix[1].xyz) : vec3(0.0);
  vStyle = shape.y;
  vAge = shape.z;
  vPhase = phase;
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  vTilt = 0.0;
  if (shape.y == 2.0) {
    // A puff stands on its chimney. Fresh wide ones bulge forward, so the mouth doesn't slice them in half.
    seen.y += shape.x * 0.1;
    seen.z += max(0.0, shape.x - 0.41) * 0.7 * max(0.0, 1.0 - vAge * 3.0);
    // Then it turns upright, like the plume it belongs to: its foot lies behind the stacks in front of it.
    vTilt = min(1.0, vAge * 5.0) * shape.x * ${Math.tan(ELEVATION).toFixed(3)} * -0.5 * projectionMatrix[2][2];
  }
  // Dust lies flat, so that the ground doesn't cut it off.
  if (shape.y == 3.0) vTilt = shape.x * ${(0.5 / Math.tan(ELEVATION)).toFixed(3)} * projectionMatrix[2][2];
  gl_Position = projectionMatrix * seen;
  // Flames never shrink below a few pixels, so a fire is visible from any height.
  gl_PointSize = max(shape.x * uScale, shape.y == 1.0 ? 7.0 : 0.0);
  // Small puffs keep their outline, but fine curls would only be grit.
  vDetail = smoothstep(8.0, 45.0, gl_PointSize);
  float turn = vPhase + vAge * (fract(vPhase * 0.618) - 0.5) * 3.0;
  vTurn = 1.7 * vec2(cos(turn), sin(turn));
}`,
      fragmentShader: /* glsl */ `
#include <common>
#include <lights_pars_begin>
${NOISE}
uniform float uNight;
uniform float uTime;
varying vec4 vLook;
varying float vStyle;
varying float vAge;
varying float vPhase;
varying float vDetail;
varying vec2 vTurn;
varying float vTilt;
varying vec3 vSun;
varying vec3 vFire;

// Round bumps with soft creases between them.
float lobe(vec2 q) {
  float n = 2.0 * vnoise(q) - 1.0;
  return sqrt(n * n + 0.04);
}

// Thickness of a puff: a ball with rounded lobes that turn and swell while it ages.
float billow(vec2 p) {
  vec2 q = mat2(vTurn, vec2(-vTurn.y, vTurn.x)) * p + vec2(vPhase * 3.1, vPhase - vAge * 1.5);
  float thick = 1.0 - dot(p, p) + (lobe(q) - 0.4) * 0.8;
  if (vDetail > 0.0) thick += (lobe(q * 2.1 + 5.0) - 0.4) * 0.3 * vDetail;
  return thick;
}

vec4 plume(vec2 p) {
  if (dot(p, p) >= 1.0) discard;
  float thick = billow(p);
  float edge = 1.0 - smoothstep(0.8, 1.0, length(p));
  float a = vLook.a * edge * smoothstep(0.18 + 0.42 * vAge, 0.6 + 0.75 * vAge, thick);
  if (a < 0.01) discard;
  // Lobes that face the sun are bright, the hollows behind them stay in the shade.
  vec3 sun = directionalLights[0].direction;
  float relief = thick - billow(p + sun.xy * 0.22);
  float lit = clamp(0.4 + 0.75 * dot(p, sun.xy) + relief * mix(0.7, 1.25, vDetail), 0.0, 1.0);
  // Pale steam scatters light into its hollows, dark smoke hardly does.
  lit = mix(lit, 1.0, 0.22 * vLook.g);
  vec3 normal = normalize(vec3(p, 0.8));
  // At night the lights of the city add to the sky.
  vec3 sky = getHemisphereLightIrradiance(hemisphereLights[0], normal) + uNight * vec3(0.34, 0.27, 0.22);
  sky *= mix(0.5, 1.1, lit);
  vec3 light = directionalLights[0].color * vSun * lit + sky + vFire * (1.5 - 1.5 * p.y);
  return vec4(vLook.rgb * light * RECIPROCAL_PI, a);
}

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  gl_FragDepth = gl_FragCoord.z + vTilt * 0.5 * p.y;
  if (vStyle > 1.5) {
    gl_FragColor = plume(vec2(p.x, -p.y));
    #include <colorspace_fragment>
    return;
  }
  float d = length(p);
  float a = vLook.a * (1.0 - smoothstep(0.25, 1.0, d));
  if (a < 0.01) discard;
  vec3 color = vLook.rgb * (1.0 - uNight * 0.7) + vFire * vec3(0.2, 0.15, 0.1) * (1.0 + p.y) * (1.0 - vAge);
  if (vStyle > 0.5) {
    // Narrow, wavering tips, with the brightest part at the foot of a flame.
    float wave = sin(6.0*p.y + 11.0*uTime + vPhase);
    p.x += wave * 0.095 * (1.0-p.y);
    float flame = length(vec2(p.x / (0.41 + 0.25*p.y), p.y));
    float core = length(vec2(3.2*p.x, 1.8*(p.y-0.32)));
    color = mix(vLook.rgb, vec3(1.0,0.84,0.19), 1.0-smoothstep(0.18,1.3,core));
    a = 0.18*a + vLook.a*(1.0-smoothstep(0.5,0.98,flame));
  }
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
}`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** `push` is a speed in x and z that dies down soon. */
  emit(kind: PuffKind, x: number, y: number, z: number, size = 1, push = [0, 0]): void {
    const ring = isPlume(kind) ? 0 : kind === "burst" ? 2 : 1;
    const i = this.next[ring];
    this.next[ring] = i + 1 < ENDS[ring] ? i + 1 : (ENDS[ring - 1] ?? 0);
    const jitter = () => (Math.random() - 0.5) * (isPlume(kind) ? 0.06 : 0.12);
    this.position.set([x + jitter(), y, z + jitter()], i * 3);
    const { rise } = LOOK[kind];
    const spread = isPlume(kind) ? 0.16 : 0.4;
    const [vx, vz] = [push[0] + 0.1 + jitter() * 0.6, push[1] + 0.07];
    this.speed.set([vx, rise * (1 + (Math.random() - 0.5) * spread), vz + jitter() * 0.6], i * 3);
    this.kind[i] = kind;
    this.home.set([x, z], i * 2);
    // Small chimneys have slender plumes, and the bulldozer raises thinner dust than a collapse.
    this.grow[i] = LOOK[kind].grow * (ring !== 1 ? Math.min(1, size) : 1);
    this.age[i] = 0;
    this.look.set([...LOOK[kind].color, 0], i * 4);
    this.shape.set(
      [
        Math.max(isPlume(kind) ? 0.22 : 0, LOOK[kind].size * size),
        kind === "flame" ? 1 : isPlume(kind) ? 2 : ring === 2 ? 3 : 0,
        0,
      ],
      i * 3,
    );
  }

  /** Lets the last smoke of a lot rise and thin out faster, also in a pause. */
  release(x: number, z: number, size: number): void {
    const isNear = (i: number, middle: number) => Math.abs(this.home[i] - middle) < size / 2;
    for (let i = 0; i < ENDS[1]; i++)
      if (isNear(i * 2, x) && isNear(i * 2 + 1, z) && LOOK[this.kind[i]].life > 4) this.home[i * 2] = Number.NaN;
  }

  /** Removes everything at once, for another city. */
  clear(): void {
    this.age.fill(1e9);
  }

  /**
   * `plumeDt` is 0 while the game is paused: chimney plumes hold still, but fires burn on.
   * `away` is the direction the camera looks in.
   */
  update(dt: number, plumeDt: number, pixelsPerUnit: number, away: Vector3): void {
    this.scale.value = pixelsPerUnit;
    const drag = Math.exp(-2.6 * dt);
    let plumes = 0;
    let live = 0;
    for (let i = 0; i < MAX; i++) {
      const l = LOOK[this.kind[i]];
      const plume = isPlume(this.kind[i]);
      const step = Number.isNaN(this.home[i * 2]) ? 1.8 * dt : plume ? plumeDt : dt;
      this.age[i] += step;
      const t = this.age[i] / l.life;
      if (t >= 1) continue;
      this.order[live++] = i;
      if (plume && step > 0) this.blow(i, step);
      const burst = this.kind[i] === "burst";
      if (burst) for (let k = 0; k < 3; k += 2) this.speed[i * 3 + k] *= drag;
      for (let k = 0; k < 3; k++) this.position[i * 3 + k] += this.speed[i * 3 + k] * step;
      this.shape[i * 3] = Math.max(0.02, this.shape[i * 3] + this.grow[i] * step);
      this.shape[i * 3 + 2] = t;
      const fade =
        plume || burst ? Math.min(1, 0.15 + t * 20) * (1 - t) ** 2 * (1 + 2 * t) : Math.min(1, t * 6) * (1 - t);
      this.look[i * 4 + 3] = l.alpha * fade * (burst ? Math.min(1, this.grow[i] / l.grow) : 1);
      if (!plume) continue;
      const p = this.position;
      this.depth[i] = p[i * 3] * away.x + p[i * 3 + 1] * away.y + p[i * 3 + 2] * away.z;
      plumes = live;
    }
    this.order.subarray(0, plumes).sort((a, b) => this.depth[b] - this.depth[a]);
    this.points.geometry.setDrawRange(0, live);
    this.points.geometry.index!.needsUpdate = true;
    for (const name of ["position", "look", "shape"]) this.points.geometry.getAttribute(name).needsUpdate = true;
  }

  /** Bends a puff into the wind. Gusts cross the city as slow waves, so neighbouring plumes sway together. */
  private blow(i: number, dt: number): void {
    const wave = this.wind.value * 0.6 - (this.position[i * 3] + this.position[i * 3 + 2]) * 0.12;
    const force = 0.3 + 0.12 * Math.sin(wave);
    const heading = 0.35 + 0.4 * Math.sin(wave * 0.37 + 1);
    const pull = 1 - Math.exp(-dt * 0.8);
    this.speed[i * 3] += (force * Math.cos(heading) - this.speed[i * 3]) * pull;
    this.speed[i * 3 + 2] += (force * Math.sin(heading) - this.speed[i * 3 + 2]) * pull;
    this.speed[i * 3 + 1] *= Math.exp(-dt * 0.12);
  }
}

export type IconKind = "power" | "water" | "fire" | "crew";
const ICONS: readonly IconKind[] = ["power", "water", "fire", "crew"];

/** Blinking warning symbols above buildings and zones. */
export class Icons {
  readonly points: Points;
  private capacity = 0;
  private readonly scale = { value: 20 };
  private readonly fire = { value: 30 };
  private readonly time: { value: number };

  constructor(shared: SharedUniforms) {
    this.time = shared.uTime;
    const material = new ShaderMaterial({
      uniforms: { uSize: this.scale, uFire: this.fire, uTime: this.time, tIcons: { value: iconTexture() } },
      vertexShader: /* glsl */ `
attribute float icon;
uniform float uSize;
uniform float uFire;
varying float vIcon;
void main() {
  vIcon = icon;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = icon > 1.5 ? uFire : uSize;
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D tIcons;
uniform float uTime;
varying float vIcon;
void main() {
  vec4 c = texture2D(tIcons, vec2((gl_PointCoord.x + vIcon) / 4.0, 1.0 - gl_PointCoord.y));
  // Missing supplies blink; a fire stays visible all the time.
  if (c.a < 0.2 || (vIcon < 1.5 && fract(uTime * 0.8) > 0.68)) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.points = new Points(new BufferGeometry(), material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
  }

  set(icons: readonly { x: number; y: number; z: number; kind: IconKind }[]): void {
    const g = this.points.geometry;
    if (icons.length > this.capacity || this.capacity === 0) {
      this.capacity = Math.max(64, icons.length * 2);
      g.dispose();
      this.points.geometry = new BufferGeometry();
      this.points.geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.capacity * 3), 3));
      this.points.geometry.setAttribute("icon", new BufferAttribute(new Float32Array(this.capacity), 1));
    }
    const position = this.points.geometry.getAttribute("position") as BufferAttribute;
    const icon = this.points.geometry.getAttribute("icon") as BufferAttribute;
    icons.forEach((n, i) => {
      position.setXYZ(i, n.x, n.y, n.z);
      icon.setX(i, ICONS.indexOf(n.kind));
    });
    position.needsUpdate = true;
    icon.needsUpdate = true;
    this.points.geometry.setDrawRange(0, icons.length);
  }

  update(zoom: number, pixelRatio: number): void {
    this.scale.value = Math.min(34, Math.max(9, zoom * 0.55)) * pixelRatio;
    // A fire must be found from any height, so its badge hardly shrinks.
    this.fire.value = Math.min(40, Math.max(26, zoom * 0.7)) * pixelRatio;
  }
}

function iconTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const g = canvas.getContext("2d")!;
  const badge = (x: number, color: string, ground = "#1c2430") => {
    g.fillStyle = ground;
    g.beginPath();
    g.arc(x, 32, 29, 0, 7);
    g.fill();
    g.fillStyle = color;
  };
  badge(32, "#ffd24a");
  g.beginPath();
  for (const [x, y] of [
    [36, 10],
    [19, 36],
    [30, 36],
    [26, 54],
    [45, 27],
    [34, 27],
  ])
    g.lineTo(x, y);
  g.fill();
  badge(96, "#62c3f0");
  g.beginPath();
  g.moveTo(96, 11);
  g.quadraticCurveTo(114, 34, 110, 42);
  g.arc(96, 40, 14, 0.2, Math.PI - 0.2);
  g.quadraticCurveTo(78, 34, 96, 11);
  g.fill();
  badge(160, "#ffe08a", "#c8301f");
  g.beginPath();
  g.moveTo(162, 9);
  g.bezierCurveTo(166, 22, 180, 27, 176, 42);
  g.bezierCurveTo(173, 54, 147, 54, 144, 41);
  g.bezierCurveTo(142, 32, 150, 30, 150, 21);
  g.bezierCurveTo(156, 25, 157, 29, 157, 32);
  g.bezierCurveTo(161, 26, 163, 18, 162, 9);
  g.fill();
  // A shield with a cross for crews at work.
  badge(224, "#ffffff", "#1d4b8f");
  g.beginPath();
  g.moveTo(224, 11);
  g.lineTo(241, 17);
  g.quadraticCurveTo(242, 42, 224, 53);
  g.quadraticCurveTo(206, 42, 207, 17);
  g.fill();
  g.fillStyle = "#1d4b8f";
  g.fillRect(220, 20, 8, 24);
  g.fillRect(212, 27, 24, 8);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}
