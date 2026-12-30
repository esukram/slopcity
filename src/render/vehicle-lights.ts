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
uniform float uMist;
varying vec2 vPoint;
varying float vEnd;
varying float vWarmth;
varying float vBrake;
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
    // Narrow before an exit and ease back to full width at the end of the ramp.
    float ramp = iRoad.w == 2.0 ? 1.0 - iRoad.x : abs(iRoad.w)*4.0*iRoad.x;
    if (iRoad.w == 1.0) ramp = min(ramp, 4.0*(1.0 - iRoad.x));
    float width = mix(0.18 + min(0.05, 2.0*uPixel), 0.10, smoothstep(0.0, 1.0, ramp));
    float merge = iRoad.w < 0.0 && part < 2 ? 0.15*smoothstep(-0.17, 0.30, d - edge)*smoothstep(0.0, 0.22, iRoad.x) : 0.0;
    p += iForward.xyz * d - right * (width*vPoint.y + merge);
    p.y += 0.019 + max(0.0, d - iRoad.x) * (iRoad.y - iForward.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  } else {
    vEnd = part < 5 ? 1.0 : -1.0;
    vPoint = position.xy;
    // On sloping ramps the model only tilts with the ramp itself.
    vec3 heading = iForward.xyz;
    if (abs(iRoad.w) == 1.0) heading.y = 0.3*iRoad.w;
    p += heading * (vEnd > 0.0 ? iCentre.w : -rear);
    p += right * (part % 2 == 0 ? 0.026 : -0.026);
    p.y += 0.042 * (1.0 - 0.9*uFlatten);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    // Lamps catch the camera as the car turns.
    float facing = vEnd * (mat3(modelViewMatrix)*heading).z;
    float brake = vEnd < 0.0 ? vBrake : 0.0;
    vEnd *= (0.14 + 1.08*smoothstep(-0.62, 0.82, facing)) * (1.0 + 0.29*brake) * (1.0 - 0.5*uMist);
    // Mist spreads the glow and dims its core.
    view.xy += vPoint * clamp(3.6*uPixel, 0.055, 0.126) * (1.0 + 0.15*brake) * (1.0 + 0.8*uMist);
    gl_Position = projectionMatrix * view;
  }
}`,
      fragmentShader: /* glsl */ `
uniform float uNight;
varying vec2 vPoint;
varying float vEnd;
varying float vWarmth;
varying float vBrake;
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
    light = (0.66 - 0.13*vBrake) * fan * smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.08, 1.0, t));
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
    const exit = v.net === "highway" && next >= 0 && maps.ramp[next] - 1 === (v.to + 2) % 4;
    // Interpolate congestion so the tail glow carries across tile boundaries.
    const here = v.net === "road" ? maps.loadRoad[v.tile] : 0;
    const ahead = exit || (v.net === "road" && v.climb !== 1) ? (maps.loadRoad[next] ?? 0) : 0;
    const load = here * edge + ahead * v.t;
    const brake = Math.max(2 * Math.abs(dx * dz), clamp((load - 55) / 95, 0, 0.74));
    // Bumper offsets follow wheeled() in models/structures.ts.
    this.centre.setXYZW(i, x, y, z, v.model === "car" ? 0.08 : v.model === "truck" ? 0.132 : 0.14);
    // The slip deck inherits the terrain grade in addition to the vehicle tilt.
    if (v.climb) {
      const end = maps.surface(v.climb === 1 ? "highway" : "road", v.tile, x + dx * edge, z + dz * edge);
      rise = (end - y) / Math.max(0.001, edge);
    }
    this.forward.setXYZW(i, dx, rise, dz, brake);
    let slope = 0;
    if (edge < REACH - 0.001 && next >= 0) {
      const tip = maps.surface(v.climb === 1 ? "highway" : v.net, next, x + dx * REACH, z + dz * REACH);
      slope = (tip - y - edge * rise) / (REACH - edge) - (exit ? 0.3 : 0);
    }
    this.road.setXYZW(i, edge, slope, v.seed, exit ? 2 : v.climb);
    g.instanceCount++;
  }
}
