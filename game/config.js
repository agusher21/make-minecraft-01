// Tuning for TILTSTONE: one place for the island's size, the weights that tip it,
// the player's body and reach, and the goal. Blocks are the unit of length.

/** Fixed simulation step. The whole game advances in these, never in raw wall time. */
export const STEP = 1 / 60;

/** The voxel grid: 72 x 24 x 72 cells, with its centre column at (36, 36).
 *  It is wider than the island so bridges can run out past the rim. */
export const GRID = {
  sx: 72,
  sy: 24,
  sz: 72,
  cx: 36,
  cz: 36,
  /** The island's radius in blocks; columns past this are open sky. */
  radius: 22,
  /** Meshing chunk edge, in blocks. 6 x 3 x 6 chunks cover the grid. */
  chunk: 8,
};

/**
 * The balance model. Every block's weight against the centre is added up; the
 * island leans onto whichever side carries more. `gain` converts that offset
 * (in block-units of mass) into radians, `redLine` is where blocks start to
 * slide, and `capsize` is where the island rolls over for good.
 */
export const BALANCE = {
  gain: 0.00035,
  spring: 2.4,
  redLine: 0.32,
  capsize: 0.62,
  slideEvery: 0.4,
  slideMax: 14,
  playerWeight: 9,
};

export const PLAYER = {
  width: 0.62,
  height: 1.78,
  eye: 1.58,
  speed: 5.2,
  sprint: 7.8,
  jump: 8.4,
  gravity: 25,
  reach: 6.2,
  spawnY: 0,
};

export const GOAL = {
  sunstones: 12,
  /** The beacon only catches while the island is within this many radians. */
  level: 0.14,
  beaconRadius: 4.2,
};

/** Three drifting isles, in polar coordinates around the main island. */
export const PLATFORMS = [
  { angle: 0.35, radius: 31.5, stones: 4 },
  { angle: 2.5, radius: 32.5, stones: 4 },
  { angle: 4.35, radius: 31.0, stones: 4 },
];

export const COLORS = {
  skyTop: 0x101a3a,
  skyHorizon: 0xff9a58,
  fog: 0x2a2747,
  sun: 0xffc078,
  fill: 0x4a5b8c,
};
