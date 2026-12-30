import { DoubleSide, Group, InstancedMesh, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { NOISE } from "./glsl.ts";
import type { SharedUniforms } from "./uniforms.ts";

// One continuous surface. A point travels up the funnel, over the lip and down into the eye.
// The wind carries the cloud texture around the axis much faster than the axis itself bends.
const VORTEX = /* glsl */ `
uniform float uTime;
const float TAU = 6.2831853;
vec2 radial(float angle) { return vec2(cos(angle), -sin(angle)); }

vec2 axis(float h) {
  float bend = sin(6.2*h - 0.6 + 0.55*sin(uTime*1.6));
  return vec2(0.52*h - 0.32*bend, -0.22*h + 0.13*sin(8.0*h + uTime)) * smoothstep(0.0, 0.32, h);
}

float widthAt(float h) {
  return 0.075 + h*(0.16 + 0.62*h) + 0.33*pow(h, 6.0);
}

// Coordinates that meet at the seam. One axis follows long spirals, the other crosses them.
vec2 wind(float a, float h) {
  return radial(a) * (1.1 + 0.8*h) + vec2(3.0*h, 29.0*h + 1.6*sin(a + 3.0*h));
}
`;

const bodyVertex = /* glsl */ `
${NOISE}
${VORTEX}
varying vec3 vWind;
varying float vLight;
void main() {
  float a = uv.x * TAU;
  float t = uv.y * 1.55;
  float h = min(t, 1.0);
  float r = widthAt(h);
  float y = 3.55*h;
  if (t > 1.0) {
    // Roll the outer edge over gently, then fall steeply into a dark, hollow centre.
    float p = (t - 1.0)/0.55;
    r = (1.185 + 2.6*p) * (1.0 - p);
    y += p * (1.85 - p * (1.15 + p));
  }
  float spin = a - uTime*2.5 + t*1.9 - 0.9*smoothstep(1.05,1.5,t);
  float swell = fbm(wind(spin, t)*0.55) - 0.5;
  float ripple = sin(3.0*spin - t*33.0 + 2.5*swell);
  float cloud = 0.065*ripple + swell*0.23;
  float rim = smoothstep(0.78,1.08,t);
  r *= 1.0 + cloud*(1.0 - rim*0.45);
  y += (cloud*0.42 + 0.05*sin(spin*4.0 - t*11.0))*rim*r;
  vec2 xz = axis(h) + radial(a)*r;
  vec3 pos = vec3(xz.x, y, xz.y);
  vec2 viewDir = (mat3(modelViewMatrix)*vec3(cos(a),0.0,-sin(a))).xz;
  vLight = 0.5 - 0.47*viewDir.x + 0.12*viewDir.y;
  vWind = vec3(spin,t,cloud);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.0);
}`;

const bodyFragment = /* glsl */ `
${NOISE}
${VORTEX}
uniform float uNight;
uniform float uPlan;
varying vec3 vWind;
varying float vLight;
void main() {
  float a = vWind.x;
  float t = vWind.y;
  vec2 flow = wind(a, t);
  float billow = fbm(flow + vWind.z);
  float streak = fbm(flow * vec2(2.4,4.0) + billow);
  float curl = 0.5 + 0.5*sin(3.0*a - t*33.0 + billow*2.5);
  float crown = smoothstep(0.99,1.20,t);
  float shade = 0.035 + vLight*0.42 + 0.24*curl + 0.43*(billow-0.5) + 0.28*(streak-0.5);
  shade += crown * 0.28;
  shade *= 1.0 - 0.94*smoothstep(1.35,1.54,t);
  vec3 col = mix(vec3(0.032,0.043,0.071),vec3(0.86,0.91,0.95),pow(clamp(shade,0.0,1.0),2.1));
  col = mix(col, vec3(0.24,0.16,0.095), 0.62*(1.0-smoothstep(0.0,0.28,t)));
  col *= mix(vec3(1.0), vec3(0.24,0.33,0.5), uNight);
  gl_FragColor = vec4(col, mix(0.76, 0.98, smoothstep(0.0,0.5,t)) * (1.0-uPlan));
  #include <colorspace_fragment>
}`;

/** One roaming funnel per tornado emergency. All of its motion is local to the touchdown point. */
export class Tornado {
  readonly group = new Group();
  readonly spray = { value: 0 };
  constructor(shared: SharedUniforms) {
    const uniforms = { uTime: shared.uTime, uNight: shared.uNight, uPlan: shared.uPlan };
    const body = new Mesh(
      new PlaneGeometry(1, 1, 80, 96),
      new ShaderMaterial({
        uniforms,
        vertexShader: bodyVertex,
        fragmentShader: bodyFragment,
        transparent: true,
      }),
    );
    body.frustumCulled = false;
    body.renderOrder = 3;
    const wisps = new InstancedMesh(
      new PlaneGeometry(1, 1, 36, 4),
      new ShaderMaterial({
        uniforms,
        vertexShader: wispsVertex,
        fragmentShader: wispsFragment,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
      }),
      24,
    );
    wisps.frustumCulled = false;
    wisps.renderOrder = 4;
    const debris = new InstancedMesh(
      new PlaneGeometry(),
      new ShaderMaterial({
        uniforms: { ...uniforms, uSpray: this.spray },
        vertexShader: debrisVertex,
        fragmentShader: debrisFragment,
        transparent: true,
        depthWrite: false,
      }),
      86,
    );
    debris.frustumCulled = false;
    debris.renderOrder = 4;
    this.group.add(body, wisps, debris);
  }
}

// Tapering arcs of faster air at varying distances from the condensation funnel.
const wispsVertex = /* glsl */ `
${NOISE}
${VORTEX}
varying float vOpacity;
void main(){
  float i = float(gl_InstanceID);
  float seed = hash12(vec2(i, 2.0));
  float across = uv.y;
  float s = uv.x - 0.5;
  float a = i*2.4 + (3.1 + 1.6*seed)*uTime + s*(1.6+seed*3.2);
  float h = 0.085 + 0.92*i/23.0 + s*(0.1+0.12*seed) + 0.027*sin(a+1.6*i);
  float r = widthAt(clamp(h,0.0,1.055)) + 0.03 + seed*0.22 + 0.045*sin(a*2.0 + i);
  float tail = sin(uv.x*3.14159);
  float y = h*3.55 + (across - 0.5) * (0.03 + 0.26*seed) * tail;
  vec2 xz = axis(h) + r*radial(a);
  vOpacity = (0.23 + 0.30*seed) * tail * sin(across*3.14159);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xz.x,y,xz.y,1.0);
}`;

const wispsFragment = /* glsl */ `
uniform float uNight;
uniform float uPlan;
varying float vOpacity;
void main(){
  gl_FragColor = vec4(vec3(0.82,0.87,0.93)*(1.0-0.64*uNight), vOpacity*(1.0-uPlan));
  #include <colorspace_fragment>
}`;

// A low skirt of dust with flecks of wood and leaves lifted up through it.
const debrisVertex = /* glsl */ `
${NOISE}
${VORTEX}
uniform float uNight;
uniform float uPlan;
uniform float uSpray;
varying vec4 vColor;
varying vec2 vUv;
flat varying int vDust;
void main(){
  float i = float(gl_InstanceID);
  float seed = hash12(vec2(i,1.0));
  float j = hash12(vec2(i,3.0));
  float age = fract(hash12(vec2(i,2.0)) + uTime*(0.37 + 0.52*j));
  float a = i * 2.4 + (4.0 + 2.7*j)*uTime;
  float fade = smoothstep(0.0,0.12,age)*(1.0 - smoothstep(0.57,1.0,age));
  float h = age * (0.03 + seed*0.8);
  float radius = widthAt(h) + 0.18 + j*0.62;
  vec2 size = vec2(0.035 + 0.104*seed, 0.019 + 0.036*j);
  vec3 color = mix(vec3(0.084,0.039,0.02), vec3(0.42,0.18,0.08),seed);
  if (j<0.24) color = vec3(0.12,0.19,0.04);
  if (j>0.9) color = vec3(0.73,0.65,0.49);
  vDust = gl_InstanceID < 56 ? 1 : 0;
  if (vDust==1) {
    h = (0.04+0.16*seed)*age;
    radius = 0.12 + j*0.75*(1.0-age) + 0.15*age;
    size = vec2(0.7,0.54)*(0.65+0.65*age);
    color = mix(vec3(0.17,0.105,0.07),vec3(0.72,0.59,0.43),seed);
    color = mix(color, mix(vec3(0.23,0.54,0.6),vec3(0.85,0.96,1.0),seed),uSpray);
    fade *= 0.56 - 0.25*uSpray;
  } else {
    fade *= 1.0-uSpray;
  }
  vec2 xz = axis(h) + radial(a)*radius;
  vec4 pos = modelViewMatrix * vec4(xz.x,h*3.55 + 0.06,xz.y,1.0);
  vec2 turn = radial(a*2.0);
  pos.xy += mat2(turn, -turn.y, turn.x)*(position.xy * size);
  vUv = uv;
  vColor = vec4(color*(1.0-0.77*uNight),fade*(1.0-uPlan));
  gl_Position = projectionMatrix*pos;
}`;

const debrisFragment = /* glsl */ `
varying vec4 vColor;
varying vec2 vUv;
flat varying int vDust;
void main() {
  float alpha = vDust==1 ? 1.0-smoothstep(0.06,0.5,length(vUv-0.5)) : 1.0;
  gl_FragColor = vec4(vColor.rgb, vColor.a*alpha);
  #include <colorspace_fragment>
}`;
