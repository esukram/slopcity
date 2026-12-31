import { type Camera, Frustum, Matrix4, Vector3 } from "three";

/** How far the view may move, in pixels, before everything is looked through again. */
const SLACK = 48;
/** Wind bends trees out of their place. */
const SWAY = 0.5;

/** A camera's space with some room around it, which stays the same while the camera moves only a little. */
class Space {
  readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly corner = new Vector3();

  private set({ projectionMatrix, matrixWorldInverse }: Camera): Matrix4 {
    return this.matrix.multiplyMatrices(projectionMatrix, matrixWorldInverse);
  }

  holds(camera: Camera): boolean {
    const back = this.set(camera).invert();
    for (let i = 0; i < 8; i++) {
      this.corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).applyMatrix4(back);
      // The room for swaying is no room to move in.
      for (const plane of this.frustum.planes) if (plane.distanceToPoint(this.corner) < SWAY) return false;
    }
    return true;
  }

  take(camera: Camera, slack: number): void {
    this.frustum.setFromProjectionMatrix(this.set(camera));
    for (const plane of this.frustum.planes) plane.constant += slack + SWAY;
  }
}

/** What the camera sees and what can throw a shadow into it. Changes only in steps, so that pools seldom refill. */
export class Sight {
  readonly view = new Space();
  readonly light = new Space();
  /** Counts the steps. */
  version = 0;
  private zoom = 0;

  update(camera: Camera, light: Camera, zoom: number): void {
    // After zooming in, the old space would hold the new one but let far too much through.
    const near = zoom > 1.15 * this.zoom || zoom < this.zoom;
    if (!near && this.view.holds(camera) && this.light.holds(light)) return;
    this.zoom = zoom;
    this.view.take(camera, SLACK / zoom);
    this.light.take(light, SLACK / zoom);
    this.version++;
  }
}
