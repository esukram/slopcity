import {
  AmbientLight,
  DirectionalLight,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { modelFor } from "../models/catalogue.ts";
import { createBuildingMaterial } from "./building-material.ts";
import { createUniforms } from "./uniforms.ts";

/** Renders pictures of models for the tool menu, with the same models and shader as the game. */
export function renderThumbnails(
  models: readonly { key: string; size: number }[],
  pixels: number,
): Map<string, string> {
  const canvas = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(pixels, pixels, false);
  const scene = new Scene();
  const sun = new DirectionalLight(0xfff0d8, 2.6);
  sun.position.set(-0.4, 1.5, 1.6);
  scene.add(sun, new AmbientLight(0xc8d8ec, 1.5));
  const holder = new Group();
  scene.add(holder);
  const material = createBuildingMaterial(createUniforms());
  const out = new Map<string, string>();
  for (const { key, size } of models) {
    const model = modelFor(`${key}:0`);
    holder.clear();
    const used = [];
    for (const source of model.props ? [model.main, model.props] : [model.main]) {
      const g = source.clone();
      g.setAttribute("iTint", new InstancedBufferAttribute(new Float32Array([1, 1, 1, 0]), 4));
      g.setAttribute("iState", new InstancedBufferAttribute(new Float32Array([0.4, 1, 0, 0.8]), 4));
      const mesh = new InstancedMesh(g, material, 1);
      mesh.setMatrixAt(0, new Matrix4());
      mesh.frustumCulled = false;
      holder.add(mesh);
      used.push(g);
    }
    const reach = Math.max(size * 0.78, model.height * 0.62 + size * 0.3);
    const middle = Math.max(0, model.height / 2 - size * 0.12);
    const camera = new OrthographicCamera(-reach, reach, reach, -reach, 0.1, 100);
    camera.position.set(20, 16 + middle, 20);
    camera.lookAt(0, middle, 0);
    renderer.render(scene, camera);
    out.set(key, canvas.toDataURL("image/png"));
    for (const g of used) g.dispose();
  }
  material.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
