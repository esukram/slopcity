import { BufferAttribute, BufferGeometry, Group, type Material, Mesh, MeshLambertMaterial } from "three";
import { clamp, SIZE, VSIZE, vertexAt } from "../sim/grid.ts";
import { corners, splitsNwSe } from "../sim/terrain.ts";
import { underClouds } from "./clouds.ts";
import { STEP, WATER_Y } from "./constants.ts";
import { NOISE } from "./glsl.ts";
import { createGroundMaterial } from "./ground-material.ts";
import type { TileTextures } from "./tile-textures.ts";
import type { SharedUniforms } from "./uniforms.ts";

const CHUNK = 32;
const FLOOR_Y = -0.7;

/** Terrain surface in chunks, plus the cut edge of the map that shows soil layers. */
export class Ground {
  readonly group = new Group();
  readonly material: Material;
  private readonly chunks: Mesh<BufferGeometry>[] = [];
  private readonly edge: Mesh<BufferGeometry>;
  private shown: Uint8Array | null = null;

  constructor(shared: SharedUniforms, tiles: TileTextures) {
    this.material = createGroundMaterial(shared, tiles);
    for (let i = 0; i < (SIZE / CHUNK) ** 2; i++) {
      const mesh = new Mesh(emptyChunk(i), this.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.chunks.push(mesh);
      this.group.add(mesh);
    }
    this.edge = new Mesh(new BufferGeometry(), createSoilMaterial(shared));
    this.group.add(this.edge);
  }

  /** Rebuilds only the chunks whose heights differ from what is on screen. */
  update(heights: Uint8Array): void {
    let changed = false;
    this.chunks.forEach((mesh, i) => {
      if (this.shown && !this.differs(heights, this.shown, i)) return;
      fillChunk(mesh.geometry, i, heights);
      changed = true;
    });
    if (!changed) return;
    this.edge.geometry.dispose();
    this.edge.geometry = edgeGeometry(heights);
    this.shown = heights.slice();
  }

  private differs(a: Uint8Array, b: Uint8Array, chunk: number): boolean {
    const [x0, y0] = origin(chunk);
    for (let y = y0; y <= y0 + CHUNK; y++) {
      for (let x = x0; x <= x0 + CHUNK; x++) if (a[vertexAt(x, y)] !== b[vertexAt(x, y)]) return true;
    }
    return false;
  }
}

function origin(chunk: number): [number, number] {
  const per = SIZE / CHUNK;
  return [(chunk % per) * CHUNK, Math.floor(chunk / per) * CHUNK];
}

function emptyChunk(chunk: number): BufferGeometry {
  const g = new BufferGeometry();
  const vertices = CHUNK * CHUNK * 6;
  const tile = new Float32Array(vertices * 2);
  const [x0, y0] = origin(chunk);
  for (let i = 0; i < CHUNK * CHUNK; i++) {
    for (let k = 0; k < 6; k++) {
      tile[(i * 6 + k) * 2] = x0 + (i % CHUNK);
      tile[(i * 6 + k) * 2 + 1] = y0 + Math.floor(i / CHUNK);
    }
  }
  g.setAttribute("position", new BufferAttribute(new Float32Array(vertices * 3), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(vertices * 3), 3));
  g.setAttribute("tile", new BufferAttribute(tile, 2));
  return g;
}

/** Corner offsets of the two triangles per tile, counter-clockwise from above. */
const SPLIT_NE_SW = [0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1];
const SPLIT_NW_SE = [0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0];

const FACET = 0.18;

/** Normal at a vertex from the slope between its neighbours. */
function smoothNormal(h: Uint8Array, x: number, y: number): [number, number, number] {
  const at = (px: number, py: number) => h[clamp(py, 0, SIZE) * VSIZE + clamp(px, 0, SIZE)];
  const nx = ((at(x - 1, y) - at(x + 1, y)) * STEP) / 2;
  const nz = ((at(x, y - 1) - at(x, y + 1)) * STEP) / 2;
  const l = Math.hypot(nx, 1, nz);
  return [nx / l, 1 / l, nz / l];
}

function fillChunk(g: BufferGeometry, chunk: number, h: Uint8Array): void {
  const position = g.getAttribute("position") as BufferAttribute;
  const normal = g.getAttribute("normal") as BufferAttribute;
  const p = position.array as Float32Array;
  const n = normal.array as Float32Array;
  const [x0, y0] = origin(chunk);
  let o = 0;
  for (let y = y0; y < y0 + CHUNK; y++) {
    for (let x = x0; x < x0 + CHUNK; x++) {
      const order = splitsNwSe(corners(h, x, y)) ? SPLIT_NW_SE : SPLIT_NE_SW;
      for (let t = 0; t < 2; t++) {
        const start = o;
        for (let k = 0; k < 3; k++) {
          const vx = x + order[t * 6 + k * 2];
          const vy = y + order[t * 6 + k * 2 + 1];
          p[o++] = vx;
          p[o++] = h[vy * VSIZE + vx] * STEP;
          p[o++] = vy;
        }
        const ax = p[start + 3] - p[start];
        const ay = p[start + 4] - p[start + 1];
        const az = p[start + 5] - p[start + 2];
        const bx = p[start + 6] - p[start];
        const by = p[start + 7] - p[start + 1];
        const bz = p[start + 8] - p[start + 2];
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        const l = Math.hypot(nx, ny, nz);
        for (let k = 0; k < 3; k++) {
          // Mostly smooth hills, with a hint of the facet so the grid stays readable.
          const [sx, sy, sz] = smoothNormal(h, p[start + k * 3], p[start + k * 3 + 2]);
          n[start + k * 3] = (nx / l) * FACET + sx * (1 - FACET);
          n[start + k * 3 + 1] = (ny / l) * FACET + sy * (1 - FACET);
          n[start + k * 3 + 2] = (nz / l) * FACET + sz * (1 - FACET);
        }
      }
    }
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
  g.computeBoundingSphere();
}

/** The four sides of the map. `inMapTop` gives the height at each vertex along the side. */
function sides(top: (vertex: number) => number, bottom: (vertex: number) => number): BufferGeometry {
  const position: number[] = [];
  const wall = (ax: number, ay: number, bx: number, by: number) => {
    const a = vertexAt(ax, ay);
    const b = vertexAt(bx, by);
    if (top(a) <= bottom(a) && top(b) <= bottom(b)) return;
    const p = [ax, bottom(a), ay, bx, bottom(b), by, bx, top(b), by, ax, top(a), ay];
    for (const i of [0, 1, 2, 0, 2, 3]) position.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
  };
  for (let i = 0; i < SIZE; i++) {
    wall(i, SIZE, i + 1, SIZE);
    wall(i + 1, 0, i, 0);
    wall(0, i, 0, i + 1);
    wall(SIZE, i + 1, SIZE, i);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.computeVertexNormals();
  return g;
}

const edgeGeometry = (h: Uint8Array): BufferGeometry =>
  sides(
    (v) => h[v] * STEP,
    () => FLOOR_Y,
  );

/** The visible side of the sea where the map is cut. */
export const waterEdgeGeometry = (h: Uint8Array): BufferGeometry =>
  sides(
    (v) => Math.max(WATER_Y, h[v] * STEP),
    (v) => h[v] * STEP,
  );

function createSoilMaterial(shared: SharedUniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    underClouds(shader, shared, "0.0");
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPos;\n${NOISE}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
float along = vPos.x + vPos.z;
float y = vPos.y + (vnoise(vec2(along * 0.35, 2.0)) - 0.5) * 0.5;
float layer = floor(y / 0.38);
vec3 soil = mix(vec3(0.33, 0.215, 0.13), vec3(0.45, 0.32, 0.2), hash12(vec2(layer, 3.0)));
soil = mix(soil, vec3(0.27, 0.25, 0.245), smoothstep(1.7, 0.5, y));
float stones = smoothstep(0.76, 0.83, vnoise(vec2(along * 3.0, y * 7.0)));
diffuseColor.rgb = soil * (0.92 + 0.14 * vnoise(vec2(along * 5.0, y * 9.0))) + stones * 0.06;`,
      );
  };
  material.customProgramCacheKey = () => "slop-city-soil";
  return material;
}
