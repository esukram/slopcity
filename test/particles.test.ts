import { expect, test } from "bun:test";
import { Vector3 } from "three";
import { Particles } from "../src/render/particles.ts";
import { createUniforms } from "../src/render/uniforms.ts";

test("smoke and steam keep their own phase when the draw order reverses and older puffs expire", () => {
  const particles = new Particles(createUniforms());
  const { geometry, material } = particles.points;
  expect(material.vertexShader).toContain("vPhase = phase;");
  expect(material.vertexShader).not.toContain("gl_VertexID");
  const away = new Vector3(1, 0, 0);
  const phases = () =>
    Array.from({ length: geometry.drawRange.count }, (_, i) =>
      geometry.getAttribute("phase").getX(geometry.index!.getX(i)),
    );

  particles.emit("smoke", 0, 0, 0);
  particles.update(6, 6, 60, away);
  particles.emit("steam", 10, 0, 0);
  particles.emit("smoke", 20, 0, 0);
  particles.update(0.1, 0.1, 60, away);
  const [smoke, steam, oldest] = phases();
  expect(new Set([smoke, steam, oldest]).size).toBe(3);

  away.negate();
  particles.update(0, 0, 60, away);
  expect(phases()).toEqual([oldest, steam, smoke]);
  particles.update(0.2, 0.2, 60, away);
  expect(phases()).toEqual([steam, smoke]);
});
