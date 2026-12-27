import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  Points,
  ShaderMaterial,
  SRGBColorSpace,
} from "three";
import type { SharedUniforms } from "./uniforms.ts";

const MAX = 1400;

export type PuffKind = "smoke" | "steam" | "flame" | "dust";
/** Colours are linear light, so they look much brighter on screen than the numbers suggest. */
const LOOK: Record<
  PuffKind,
  { color: [number, number, number]; life: number; rise: number; size: number; grow: number; alpha: number }
> = {
  smoke: { color: [0.055, 0.052, 0.055], life: 4.2, rise: 0.42, size: 0.16, grow: 0.17, alpha: 0.5 },
  steam: { color: [0.92, 0.94, 0.97], life: 4.5, rise: 0.36, size: 0.42, grow: 0.22, alpha: 0.42 },
  flame: { color: [1, 0.063, 0.003], life: 0.73, rise: 0.98, size: 0.39, grow: -0.44, alpha: 1 },
  dust: { color: [0.62, 0.52, 0.4], life: 1.1, rise: 0.25, size: 0.2, grow: 0.5, alpha: 0.6 },
};

/** Smoke, steam, flames and dust as soft round sprites. Purely visual, so plain random is fine. */
export class Particles {
  readonly points: Points;
  private readonly position = new Float32Array(MAX * 3);
  private readonly look = new Float32Array(MAX * 4);
  private readonly shape = new Float32Array(MAX * 2);
  private readonly speed = new Float32Array(MAX * 3);
  private readonly age = new Float32Array(MAX).fill(1e9);
  private readonly kind: PuffKind[] = new Array(MAX).fill("smoke");
  private next = 0;
  private readonly scale = { value: 30 };

  constructor(shared: SharedUniforms) {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
    g.setAttribute("look", new BufferAttribute(this.look, 4).setUsage(DynamicDrawUsage));
    g.setAttribute("shape", new BufferAttribute(this.shape, 2).setUsage(DynamicDrawUsage));
    const material = new ShaderMaterial({
      uniforms: { uScale: this.scale, uNight: shared.uNight, uTime: shared.uTime },
      vertexShader: /* glsl */ `
attribute vec4 look;
attribute vec2 shape;
uniform float uScale;
varying vec4 vLook;
varying float vGlow;
varying float vPhase;
void main() {
  vLook = look;
  vGlow = shape.y;
  vPhase = float(gl_VertexID)*2.4;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Flames never shrink below a few pixels, so a fire is visible from any height.
  gl_PointSize = max(shape.x * uScale, shape.y * 7.0);
}`,
      fragmentShader: /* glsl */ `
uniform float uNight;
uniform float uTime;
varying vec4 vLook;
varying float vGlow;
varying float vPhase;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d = length(p);
  float a = vLook.a * (1.0 - smoothstep(0.25, 1.0, d));
  if (a < 0.01) discard;
  vec3 color = vLook.rgb * (1.0 - uNight * 0.7);
  if (vGlow > 0.5) {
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

  emit(kind: PuffKind, x: number, y: number, z: number, size = 1): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    const jitter = () => (Math.random() - 0.5) * 0.12;
    this.position.set([x + jitter(), y, z + jitter()], i * 3);
    const { rise } = LOOK[kind];
    this.speed.set([0.1 + jitter() * 0.6, rise * (0.8 + Math.random() * 0.4), 0.07 + jitter() * 0.6], i * 3);
    this.kind[i] = kind;
    this.age[i] = 0;
    this.shape[i * 2] = LOOK[kind].size * size;
    this.shape[i * 2 + 1] = kind === "flame" ? 1 : 0;
  }

  update(dt: number, pixelsPerUnit: number): void {
    this.scale.value = pixelsPerUnit;
    for (let i = 0; i < MAX; i++) {
      const l = LOOK[this.kind[i]];
      this.age[i] += dt;
      const t = this.age[i] / l.life;
      if (t >= 1) {
        this.shape[i * 2] = 0;
        this.look[i * 4 + 3] = 0;
        continue;
      }
      for (let k = 0; k < 3; k++) this.position[i * 3 + k] += this.speed[i * 3 + k] * dt;
      this.shape[i * 2] = Math.max(0.02, this.shape[i * 2] + l.grow * dt);
      this.look.set([l.color[0], l.color[1], l.color[2], l.alpha * Math.min(1, t * 6) * (1 - t)], i * 4);
    }
    for (const name of ["position", "look", "shape"]) this.points.geometry.getAttribute(name).needsUpdate = true;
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
