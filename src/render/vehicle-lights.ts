import {
  AdditiveBlending,
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";
import { NEXT } from "../sim/grid.ts";
import type { SharedUniforms } from "./uniforms.ts";
import type { NetworkMaps, Vehicle } from "./vehicles.ts";

const REACH = 0.54;

/** Night traffic in one draw, depth-tested against the vehicles, buildings and ground. */
export class VehicleLights {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  private readonly centre: InstancedBufferAttribute;
  private readonly forward: InstancedBufferAttribute;
  private readonly road: InstancedBufferAttribute;

  constructor(
    private readonly shared: SharedUniforms,
    capacity: number,
  ) {
    // One instance per vehicle. The third component identifies two road patches and four lamps.
    const parts = [0, 1, 2, 3, 4, 5];
    const corners = parts.flatMap((p) => [-1, 1, p, 1, 1, p, -1, -1, p, 1, -1, p]);
    const g = new InstancedBufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(corners), 3));
    g.setIndex(parts.flatMap((p) => [0, 2, 1, 2, 3, 1].map((i) => p * 4 + i)));
    const poses = (name: string, size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      g.setAttribute(name, a.setUsage(DynamicDrawUsage));
      return a;
    };
    this.centre = poses("iCentre", 4);
    this.forward = poses("iForward", 4);
    this.road = poses("iRoad", 3);
    const material = new ShaderMaterial({
      uniforms: shared,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      vertexShader: /* glsl */ `
attribute vec4 iCentre;
attribute vec4 iForward;
attribute vec3 iRoad;
uniform float uPixel;
uniform float uFlatten;
varying vec2 vPoint;
varying float vEnd;
varying float vWarmth;
void main() {
  int part = int(position.z);
  vec3 right = vec3(-iForward.z, 0.0, iForward.x);
  vec3 p = iCentre.xyz;
  vWarmth = iRoad.z;
  if (part < 2) {
    vEnd = 0.0;
    // Break the beam at the tile edge, just above the paint and ramp deck.
    float edge = clamp(iRoad.x, iCentre.w, ${REACH});
    vec2 span = part == 0 ? vec2(iCentre.w, edge) : vec2(edge, ${REACH});
    float d = position.x < 0.0 ? span.x : span.y;
    vPoint = vec2((d - iCentre.w) / (${REACH} - iCentre.w), position.y);
    p += iForward.xyz * d - right * (0.16*vPoint.y);
    p.y += 0.017 + max(0.0, d - iRoad.x) * (iRoad.y - iForward.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  } else {
    vEnd = part < 4 ? 1.0 : -1.0;
    vPoint = position.xy;
    p += iForward.xyz * (vEnd > 0.0 ? iCentre.w : -iForward.w);
    p += right * (part % 2 == 0 ? 0.026 : -0.026);
    p.y += 0.042 * (1.0 - 0.9*uFlatten);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    // Lamps catch the camera as the car turns. Tails brighten into the bend.
    float facing = vEnd * (mat3(modelViewMatrix)*iForward.xyz).z;
    float turn = vEnd < 0.0 ? abs(iForward.x*iForward.z)*2.0 : 0.0;
    vEnd *= (0.45 + 0.65*smoothstep(-0.55, 0.82, facing)) * (1.0 + 0.45*turn);
    view.xy += vPoint * clamp(3.6*uPixel, 0.057, 0.126) * (1.0 + 0.26*turn);
    gl_Position = projectionMatrix * view;
  }
}`,
      fragmentShader: /* glsl */ `
uniform float uNight;
varying vec2 vPoint;
varying float vEnd;
varying float vWarmth;
void main() {
  vec3 color;
  float light;
  if (vEnd == 0.0) {
    // Two soft beams widen and meet just ahead of the bumper.
    float t = vPoint.x;
    float side = abs(vPoint.y) - 0.16*(1.0 - smoothstep(0.02, 0.58, t));
    float fan = 1.0 - smoothstep(0.0, 0.27 + 0.73*t, abs(side));
    light = 0.44 * fan * smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.02, 1.0, t));
    color = mix(vec3(1.0, 0.82, 0.56), vec3(1.0, 0.63, 0.28), vWarmth);
  } else {
    float r2 = dot(vPoint, vPoint);
    light = abs(vEnd) * (0.95*exp(-19.0*r2) + 0.31*exp(-4.5*r2));
    color = vEnd < 0.0 ? vec3(0.88, 0.026, 0.008) : vec3(1.0, 0.86, 0.68 - 0.23*vWarmth);
  }
  gl_FragColor = vec4(color, light*uNight);
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  begin(traffic: boolean): void {
    this.mesh.visible = traffic && this.shared.uNight.value > 0;
    this.mesh.geometry.instanceCount = 0;
    if (this.mesh.visible) this.centre.needsUpdate = this.forward.needsUpdate = this.road.needsUpdate = true;
  }

  add(v: Vehicle, maps: NetworkMaps, x: number, y: number, z: number, dx: number, rise: number, dz: number): void {
    if (!this.mesh.visible) return;
    const g = this.mesh.geometry;
    const i = g.instanceCount;
    if (i >= this.centre.count) return;
    // Distances to the front and rear lamps of the models in structures.ts.
    this.centre.setXYZW(i, x, y, z, v.model === "car" ? 0.08 : v.model === "truck" ? 0.132 : 0.14);
    this.forward.setXYZW(i, dx, rise, dz, v.model === "car" ? 0.08 : 0.14);
    const edge = 1 - v.t;
    const next = NEXT[v.tile * 4 + v.to];
    const slope =
      edge < REACH && next >= 0 && !v.climb
        ? (maps.surface(v.net, next, x + dx * REACH, z + dz * REACH) - y - edge * rise) / (REACH - edge)
        : 0;
    this.road.setXYZ(i, edge, slope, v.seed);
    g.instanceCount++;
  }
}
