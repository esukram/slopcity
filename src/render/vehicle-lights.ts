import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";
import { clamp, NEXT } from "../sim/grid.ts";
import type { SharedUniforms } from "./uniforms.ts";
import type { NetworkMaps, Vehicle } from "./vehicles.ts";

const REACH = 0.62;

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
    // One instance per vehicle. The third component identifies three road patches and four lamps.
    const parts = [0, 1, 2, 3, 4, 5, 6];
    const corners = parts.flatMap((p) => [-1, 1, p, 1, 1, p, -1, -1, p, 1, -1, p]);
    const g = new InstancedBufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(corners), 3));
    g.setIndex(parts.flatMap((p) => [0, 2, 1, 2, 3, 1].map((i) => p * 4 + i)));
    const poses = (name: string) => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      g.setAttribute(name, a.setUsage(DynamicDrawUsage));
      return a;
    };
    this.centre = poses("iCentre");
    this.forward = poses("iForward");
    this.road = poses("iRoad");
    const material = new ShaderMaterial({
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
attribute vec4 iCentre;
attribute vec4 iForward;
attribute vec4 iRoad;
uniform float uPixel;
uniform float uFlatten;
varying vec2 vPoint;
varying float vEnd;
varying float vWarmth;
varying float vBrake;
varying vec2 vRoad;
void main() {
  int part = int(position.z);
  vec3 right = vec3(-iForward.z, 0.0, iForward.x);
  vec3 p = iCentre.xyz;
  vWarmth = iRoad.z;
  float rear = iCentre.w > 0.1 ? 0.14 : iCentre.w;
  vBrake = iForward.w;
  if (part < 3) {
    vEnd = 0.0;
    // Break the beam at the tile edge, just above the paint and ramp deck.
    float edge = clamp(iRoad.x, iCentre.w, ${REACH});
    vec2 span = part == 0 ? vec2(iCentre.w, edge) : vec2(edge, ${REACH});
    float d = position.x < 0.0 ? span.x : span.y;
    vPoint = vec2((d - iCentre.w) / (${REACH} - iCentre.w), position.y);
    if (part == 2) {
      vPoint.x = 0.5*position.x - 0.5;
      d = -rear + 0.16*vPoint.x;
    }
    float width = mix(0.18 + min(0.05, 2.0*uPixel), 0.085, smoothstep(0.0, 1.0, abs(iRoad.w)));
    float merge = iRoad.w < 0.0 ? 0.16*smoothstep(-0.32, 0.25, d - edge)*smoothstep(0.0, 0.22, iRoad.x) : 0.0;
    p += iForward.xyz * d - right * (width*vPoint.y + merge);
    vRoad = p.xz;
    p.y += 0.019 + max(0.0, d - iRoad.x) * (iRoad.y - iForward.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  } else {
    vEnd = part < 5 ? 1.0 : -1.0;
    vPoint = position.xy;
    p += iForward.xyz * (vEnd > 0.0 ? iCentre.w : -rear);
    p += right * (part % 2 == 0 ? 0.026 : -0.026);
    p.y += 0.042 * (1.0 - 0.9*uFlatten);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    // Lamps catch the camera as the car turns.
    float facing = vEnd * (mat3(modelViewMatrix)*iForward.xyz).z;
    float brake = vEnd < 0.0 ? vBrake : 0.0;
    vEnd *= (0.14 + 1.08*smoothstep(-0.62, 0.82, facing)) * (1.0 + 0.29*brake);
    view.xy += vPoint * clamp(3.6*uPixel, 0.055, 0.126) * (1.0 + 0.15*brake);
    gl_Position = projectionMatrix * view;
  }
}`,
      fragmentShader: /* glsl */ `
uniform float uNight;
varying vec2 vPoint;
varying float vEnd;
varying float vWarmth;
varying float vBrake;
varying vec2 vRoad;
void main() {
  vec3 color;
  float light;
  if (vEnd == 0.0 && vPoint.x < 0.0) {
    // Short, soft red reflection on the pavement.
    vec2 p = vec2(vPoint.x + 0.2, abs(vPoint.y) - 0.14);
    light = (0.14 + 0.14*vBrake)*exp(-dot(p*p, vec2(7.5, 12.0)));
    color = vec3(1.0, 0.04, 0.009);
  } else if (vEnd == 0.0) {
    // Two soft beams widen and meet just ahead of the bumper.
    float t = vPoint.x*(1.0 + 0.2*vWarmth);
    float side = abs(vPoint.y) - 0.16*(1.0 - smoothstep(0.10, 0.65, t));
    float fan = 1.0 - smoothstep(0.0, 0.25 + 0.75*t, abs(side));
    // Headlights stand out more in the gaps between street lamps (ground-material.ts).
    vec2 pool = 0.5 - 0.5*cos(vRoad*6.2832);
    light = (0.74 - 0.28*pool.x*pool.y) * fan * smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.08, 1.0, t));
    color = mix(vec3(1.0, 0.84, 0.62), vec3(1.0, 0.61, 0.23), vWarmth);
  } else {
    float r2 = dot(vPoint, vPoint);
    light = abs(vEnd) * (0.91*exp(-18.0*r2) + 0.33*exp(-4.5*r2));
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
    const edge = 1 - v.t;
    const next = NEXT[v.tile * 4 + v.to];
    // Interpolate congestion so the tail glow carries across tile boundaries.
    const load = v.net === "road" ? maps.loadRoad[v.tile] * edge + (maps.loadRoad[next] ?? 0) * v.t : 0;
    const brake = Math.max(2 * Math.abs(dx * dz), clamp((load - 55) / 95, 0, 0.74));
    // Bumper offsets follow wheeled() in models/structures.ts.
    this.centre.setXYZW(i, x, y, z, v.model === "car" ? 0.08 : v.model === "truck" ? 0.132 : 0.14);
    this.forward.setXYZW(i, dx, rise, dz, brake);
    const exit = v.net === "highway" && next >= 0 && maps.ramp[next] - 1 === (v.to + 2) % 4;
    const ramp = exit ? v.t : v.climb * Math.min(1, edge * 4, v.climb === 1 ? v.t * 4 : 1);
    let slope = 0;
    if (edge < REACH - 0.001 && next >= 0) {
      const tip = maps.surface(v.climb === 1 ? "highway" : v.net, next, x + dx * REACH, z + dz * REACH);
      slope = (tip - y - edge * rise) / (REACH - edge) - (exit ? 0.3 : 0);
    }
    this.road.setXYZW(i, edge, slope, v.seed, ramp);
    g.instanceCount++;
  }
}
