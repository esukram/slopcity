import {
  AdditiveBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import type { SharedUniforms } from "./uniforms.ts";

// Each pose drives one patch of light on the road and four camera-facing lamps.
const QUADS = 5;

/** Night traffic in one draw, depth-tested against the vehicles, buildings and ground. */
export class VehicleLights {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  private readonly centre: InstancedBufferAttribute;
  private readonly forward: InstancedBufferAttribute;

  constructor(
    private readonly shared: SharedUniforms,
    capacity: number,
  ) {
    const poses = () =>
      new InstancedBufferAttribute(new Float32Array(capacity * 4), 4, false, QUADS).setUsage(DynamicDrawUsage);
    this.centre = poses();
    this.forward = poses();
    const quad = new PlaneGeometry(2, 2);
    const g = new InstancedBufferGeometry();
    g.setIndex(quad.index);
    g.setAttribute("position", quad.attributes.position);
    g.setAttribute("iCentre", this.centre);
    g.setAttribute("iForward", this.forward);
    const material = new ShaderMaterial({
      uniforms: { uPixel: shared.uPixel, uNight: shared.uNight },
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      vertexShader: /* glsl */ `
attribute vec4 iCentre;
attribute vec4 iForward;
uniform float uPixel;
varying vec2 vPoint;
varying float vEnd;
void main() {
  int part = gl_InstanceID % ${QUADS};
  vec3 right = vec3(-iForward.z, 0.0, iForward.x);
  vec3 p = iCentre.xyz;
  if (part == 0) {
    vEnd = 0.0;
    vPoint = vec2(0.5 + 0.5*position.x, position.y);
    p += iForward.xyz * (iCentre.w + 0.4*vPoint.x) - right * (0.16*vPoint.y);
    p.y += 0.009;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  } else {
    vEnd = part <= 2 ? 1.0 : -1.0;
    vPoint = position.xy;
    p += iForward.xyz * (vEnd > 0.0 ? iCentre.w : -iForward.w);
    p += right * (part % 2 == 0 ? 0.026 : -0.026);
    p.y += 0.042;
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    // Keep a soft core at play zoom without turning distant traffic into markers.
    view.xy += vPoint * clamp(3.6*uPixel, 0.056, 0.105);
    gl_Position = projectionMatrix * view;
  }
}`,
      fragmentShader: /* glsl */ `
uniform float uNight;
varying vec2 vPoint;
varying float vEnd;
void main() {
  vec3 color;
  float light;
  if (vEnd == 0.0) {
    // Two soft beams widen and meet just ahead of the bumper.
    float t = vPoint.x;
    float side = abs(vPoint.y) - 0.16*(1.0 - smoothstep(0.02, 0.58, t));
    float fan = 1.0 - smoothstep(0.0, 0.27 + 0.73*t, abs(side));
    light = 0.5 * fan * smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.02, 1.0, t));
    color = vec3(1.0, 0.72, 0.38);
  } else {
    float r2 = dot(vPoint, vPoint);
    light = 1.05*exp(-20.0*r2) + 0.27*exp(-4.5*r2);
    color = vec3(1.0, 0.85, 0.61);
    if (vEnd < 0.0) {
      color = vec3(1.0, 0.035, 0.009);
      light *= 0.72;
    }
  }
  gl_FragColor = vec4(color, light*uNight);
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.mesh.visible = false;
    this.mesh.geometry.instanceCount = 0;
  }

  add(model: string, x: number, y: number, z: number, dx: number, rise: number, dz: number): void {
    if (this.shared.uNight.value === 0) return;
    const g = this.mesh.geometry;
    const i = g.instanceCount / QUADS;
    if (i === 0) {
      this.mesh.visible = true;
      this.centre.needsUpdate = true;
      this.forward.needsUpdate = true;
    }
    // Distances to the front and rear lamps of the models in structures.ts.
    this.centre.setXYZW(i, x, y, z, model === "car" ? 0.08 : model === "truck" ? 0.132 : 0.14);
    this.forward.setXYZW(i, dx, rise, dz, model === "car" ? 0.08 : 0.14);
    g.instanceCount += QUADS;
  }
}
