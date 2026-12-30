import { OrthographicCamera, Vector3 } from "three";
import { clamp, SIZE } from "../sim/grid.ts";
import { surfaceHeight } from "../sim/terrain.ts";
import { ELEVATION, STEP } from "./constants.ts";

export const DISTANCE = 260;
export const MIN_ZOOM = 5;
export const MAX_ZOOM = 190;

/** Fixed-angle orthographic camera with four rotations, smooth zoom and panning. */
export class CityCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, DISTANCE * 2);
  /** Ground point in the middle of the screen. */
  readonly target = new Vector3(SIZE / 2, 0, SIZE / 2);
  /** Pixels per tile. */
  zoom = 26;
  /** 0..3, in steps of 90 degrees. */
  rotation = 0;
  private angle = Math.PI / 4;
  private goalZoom = 26;
  private width = 1;
  private height = 1;

  get azimuth(): number {
    return this.angle;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  rotate(steps: number): void {
    this.rotation = (this.rotation + steps + 4) % 4;
    this.goalAngle += (steps * Math.PI) / 2;
  }
  private goalAngle = Math.PI / 4;

  zoomBy(factor: number): void {
    this.goalZoom = clamp(this.goalZoom * factor, MIN_ZOOM, MAX_ZOOM);
  }

  /** Zooms in smoothly if the view is further away than this. */
  zoomAtLeast(zoom: number): void {
    this.goalZoom = Math.max(this.goalZoom, zoom);
  }

  setZoom(zoom: number): void {
    this.goalZoom = this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  }

  /** Zooms at once and keeps the ground under a screen pixel in place. */
  zoomAround(factor: number, px: number, py: number): void {
    const before = this.zoom;
    this.setZoom(before * factor);
    const grown = this.zoom / before - 1;
    this.pan((px - this.width / 2) * grown, (py - this.height / 2) * grown);
  }

  /** Moves the view by screen pixels. */
  pan(dx: number, dy: number): void {
    const right = dx / this.zoom;
    const down = dy / (this.zoom * Math.sin(ELEVATION));
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    this.target.x = clamp(this.target.x + right * s + down * c, 0, SIZE);
    this.target.z = clamp(this.target.z - right * c + down * s, 0, SIZE);
  }

  centreOn(x: number, y: number): void {
    this.target.x = clamp(x, 0, SIZE);
    this.target.z = clamp(y, 0, SIZE);
  }

  /** Jumps to the end of all running animations. */
  settle(): void {
    this.angle = this.goalAngle;
    this.zoom = this.goalZoom;
  }

  update(dt: number, heights: Uint8Array): void {
    const ease = 1 - Math.exp(-dt * 12);
    this.zoom += (this.goalZoom - this.zoom) * ease;
    this.angle += (this.goalAngle - this.angle) * ease;
    const ground = surfaceHeight(heights, this.target.x, this.target.z) * STEP;
    this.target.y += (ground - this.target.y) * ease;
    const c = this.camera;
    c.left = -this.width / 2 / this.zoom;
    c.right = -c.left;
    c.top = this.height / 2 / this.zoom;
    c.bottom = -c.top;
    const flat = Math.cos(ELEVATION) * DISTANCE;
    c.position.set(
      this.target.x + Math.cos(this.angle) * flat,
      this.target.y + Math.sin(ELEVATION) * DISTANCE,
      this.target.z + Math.sin(this.angle) * flat,
    );
    c.lookAt(this.target);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  /** Ground positions of the four screen corners, ignoring hills. */
  corners(): [number, number][] {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const right = this.width / 2 / this.zoom;
    const down = this.height / 2 / this.zoom / Math.sin(ELEVATION);
    return (
      [
        [-right, -down],
        [right, -down],
        [right, down],
        [-right, down],
      ] as const
    ).map(([r, d]) => [this.target.x + r * s + d * c, this.target.z - r * c + d * s]);
  }

  /** Map position under a screen pixel, or null outside the map. `surface` gives world heights. */
  pick(px: number, py: number, surface: (x: number, y: number) => number): { x: number; y: number } | null {
    const from = new Vector3((px / this.width) * 2 - 1, 1 - (py / this.height) * 2, -1).unproject(this.camera);
    const dir = new Vector3();
    this.camera.getWorldDirection(dir);
    // Walk down the ray from above the highest terrain until it dips below the surface.
    const start = (32 * STEP - from.y) / dir.y;
    const p = from.addScaledVector(dir, start);
    const step = 0.04;
    for (let travelled = 0; travelled < 40; travelled += step) {
      p.addScaledVector(dir, step);
      if (p.y < -0.1) return null;
      if (p.x < 0 || p.z < 0 || p.x >= SIZE || p.z >= SIZE) continue;
      if (p.y <= surface(p.x, p.z)) return { x: p.x, y: p.z };
    }
    return null;
  }
}
