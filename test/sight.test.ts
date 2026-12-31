import { expect, test } from "bun:test";
import { Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from "three";
import { modelFor } from "../src/models/catalogue.ts";
import { CityCamera } from "../src/render/camera.ts";
import { Daylight } from "../src/render/daylight.ts";
import { Instances } from "../src/render/instances.ts";
import { Sight } from "../src/render/sight.ts";
import { createUniforms } from "../src/render/uniforms.ts";
import { SIZE, VSIZE } from "../src/sim/grid.ts";

const [WIDTH, HEIGHT] = [960, 600];
const flat = new Uint8Array(VSIZE * VSIZE);

/** One tree on every tile, seen by a camera that a test can move. */
function setUp() {
  const camera = new CityCamera();
  camera.resize(WIDTH, HEIGHT);
  camera.setZoom(45);
  const light = new Daylight(createUniforms());
  const sight = new Sight();
  const trees = new Instances(new MeshBasicMaterial(), modelFor, undefined, true);
  const plain = { y: 0, turn: 0, tint: [1, 1, 1], seed: 0, powered: 0, abandoned: 0, occupancy: 0 } as const;
  for (let i = 0; i < SIZE * SIZE; i++)
    trees.add("tree:0", { ...plain, x: (i % SIZE) + 0.5, z: Math.floor(i / SIZE) + 0.5 });
  trees.end();
  const mesh = trees.group.children.find((o) => o instanceof InstancedMesh)!;
  const frame = (hour: number) => {
    camera.update(1 / 60, flat);
    light.update(hour, 0, camera, WIDTH, HEIGHT);
    sight.update(camera.camera, light.shadowCamera, camera.zoom);
    trees.look(sight);
  };
  const tiles = () => {
    const at = mesh.instanceMatrix.array;
    return new Set(Array.from({ length: mesh.count }, (_, i) => `${at[i * 16 + 12]} ${at[i * 16 + 14]}`));
  };
  /** The tiles whose trees are drawn for the shadows, and then for the camera. */
  const drawn = () => {
    const shadows = tiles();
    Reflect.apply(mesh.onBeforeRender, mesh, []);
    const view = tiles();
    Reflect.apply(mesh.onAfterRender, mesh, []);
    return { shadows, view };
  };
  return { camera, light, sight, frame, drawn };
}

test("whatever the camera or the light sees is drawn, also between two refills", () => {
  const { camera, light, frame, drawn } = setUp();
  const p = new Vector3();
  for (let k = 0; k < 90; k++) {
    camera.pan(9, k % 30 < 15 ? 7 : -4);
    if (k === 30) camera.zoomBy(0.6);
    if (k === 60) camera.rotate(1);
    frame(8 + k / 20);
    const shown = drawn();
    const pairs = [
      [camera.camera, shown.view],
      [light.shadowCamera, shown.shadows],
    ] as const;
    for (const [c, trees] of pairs) {
      const space = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse),
      );
      for (let x = 0.5; x < SIZE; x++) {
        for (let z = 0.5; z < SIZE; z++) {
          if (!space.containsPoint(p.set(x, 0.4, z))) continue;
          if (!trees.has(`${x} ${z}`)) throw new Error(`frame ${k}: no tree at ${x} ${z}`);
        }
      }
    }
  }
});

test("most of the map is left out up close, and nothing is refilled while the view rests", () => {
  const { sight, frame, drawn } = setUp();
  for (let k = 0; k < 60; k++) frame(12);
  const { version } = sight;
  for (let k = 0; k < 60; k++) frame(12);
  expect(sight.version).toBe(version);
  expect(drawn().shadows.size).toBeGreaterThan(500);
  expect(drawn().shadows.size).toBeLessThan((SIZE * SIZE) / 4);
});
