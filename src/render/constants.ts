import { SEA_LEVEL } from "../sim/grid.ts";

/** World height of one terrain step. One tile is one world unit wide. */
export const STEP = 0.42;
/** The water surface sits a little below sea level, so shore tiles never coincide with it. */
export const WATER_Y = (SEA_LEVEL - 0.3) * STEP;
/** Camera elevation. The steepest corner slope is 31 degrees and stays visible from behind. */
export const ELEVATION = (35 * Math.PI) / 180;
