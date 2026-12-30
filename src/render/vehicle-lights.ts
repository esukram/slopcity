import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";
import { rampProfile } from "../models/structures.ts";
import { clamp, DX, DY, NEXT, xOf, yOf } from "../sim/grid.ts";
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
    float reach = iRoad.w;
    float edge = clamp(iRoad.x, iCentre.w, reach);
    vec2 span = part == 0 ? vec2(iCentre.w, edge) : vec2(edge, reach);
    float d = position.x < 0.0 ? span.x : span.y;
    vPoint = vec2((d - iCentre.w) / (reach - iCentre.w), position.y);
    if (part == 2) {
      vPoint.x = 0.5*position.x - 0.5;
      d = -rear + 0.16*vPoint.x;
    }
    float width = (0.18 + min(0.05, 2.0*uPixel)) * reach / ${REACH};
    p += iForward.xyz * d - right * width*vPoint.y;
    p.y += 0.019 + max(0.0, d - iRoad.x) * (iRoad.y - iForward.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  } else {
    vEnd = part < 5 ? 1.0 : -1.0;
    vPoint = position.xy;
    vec3 heading = iForward.xyz;
    p += heading * (vEnd > 0.0 ? iCentre.w : -rear);
    p += right * (part % 2 == 0 ? 0.026 : -0.026);
    p.y += 0.042 * (1.0 - 0.9*uFlatten);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    // Lamps catch the camera as the car turns.
    float facing = vEnd * (mat3(modelViewMatrix)*heading).z;
    float brake = vEnd < 0.0 ? vBrake : 0.0;
    vEnd *= (0.14 + 1.08*smoothstep(-0.62, 0.82, facing)) * (1.0 + 0.29*brake) * (1.0 - 0.3*uMist);
    // Mist spreads the glow and dims its core.
    view.xy += vPoint * clamp(3.6*uPixel, 0.055, 0.126) * (1.0 + 0.15*brake) * (1.0 + 0.4*uMist);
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
    let edge = 1 - v.t;
    const next = NEXT[v.tile * 4 + v.to];
    const exit = v.net === "highway" && next >= 0 && maps.ramp[next] - 1 === (v.to + 2) % 4;
    // Interpolate congestion so the tail glow carries across tile boundaries.
    const here = v.net === "road" ? maps.loadRoad[v.tile] : 0;
    const ahead = exit || (v.net === "road" && v.climb !== 1) ? (maps.loadRoad[next] ?? 0) : 0;
    const load = here * edge + ahead * v.t;
    const brake = Math.max(2 * Math.abs(dx * dz), clamp((load - 55) / 95, 0, 0.74));
    // Bumper offsets follow wheeled() in models/structures.ts.
    this.centre.setXYZW(i, x, y, z, v.model === "car" ? 0.08 : v.model === "truck" ? 0.132 : 0.14);
    this.forward.setXYZW(i, dx, rise, dz, brake);
    // Keep the light on the pavement through tight turns and changes of grade.
    const corner = v.net === "highway" && v.to === (v.from + 3) % 4;
    const reach = v.climb || exit || corner ? 0.34 : REACH;
    let slope = 0;
    if (v.climb) {
      const along = v.t + reach * (dx * DX[v.to] + dz * DY[v.to]);
      const ramp = rampProfile(v.climb === 1 ? Math.min(1, along) : Math.max(0, 1 - along));
      const tip = maps.surface("road", v.tile, x + dx * reach, z + dz * reach) + ramp.height;
      // Bend near the bumper, before its tangent dips below the curved pavement.
      edge = 0.1;
      slope = (tip - y - edge * rise) / (reach - edge);
    } else {
      // On an exit the straight beam reaches the ramp later than the turning vehicle.
      const forward = dx * DX[v.to] + dz * DY[v.to];
      if (exit && corner) {
        const across = (x - xOf(v.tile) - 0.5) * DX[v.to] + (z - yOf(v.tile) - 0.5) * DY[v.to];
        edge = forward > 0 ? (0.5 - across) / forward : reach;
      }
      if (edge < reach - 0.001 && next >= 0) {
        const tip = maps.surface(exit ? "road" : v.net, next, x + dx * reach, z + dz * reach);
        const deck = exit ? rampProfile(1 - (reach - edge) * forward).height : 0;
        if (exit) edge = Math.max(0.1, edge);
        slope = (tip + deck - y - edge * rise) / (reach - edge);
      }
    }
    this.road.setXYZW(i, edge, slope, v.seed, reach);
    g.instanceCount++;
  }
}
