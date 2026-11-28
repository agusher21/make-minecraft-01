// The twist, in numbers: the island is a scale. Every block the player adds or
// removes changes the weight on each side of the centre, and the island leans
// toward the heavier side. Leaning far enough starts the loose drift sliding,
// and leaning past the red line rolls the whole thing over.
//
// The balance is kept incrementally: `adjust` is called with the block that was
// replaced, so a day of mining never re-scans the grid.

import { BALANCE, GRID } from './config.js';
import { AIR, DRIFT, LOOSE, MASS, SOLID } from './blocks.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Balance {
  constructor(world) {
    this.world = world;
    this.torqueX = 0;
    this.torqueZ = 0;
    this.leanX = 0;
    this.leanZ = 0;
    this.capsizing = 0;
    this.slideClock = 0;
    this.slideCursor = 0;
    this.onSlide = null;
    this.onCapsize = null;
    this.frozen = false;
  }

  /** Fold one changed cell into the running weight totals. */
  adjust(x, y, z, wasId, nowId) {
    const mass = MASS[nowId] - MASS[wasId];
    if (mass === 0) return;
    this.torqueX += mass * (x + 0.5 - GRID.cx);
    this.torqueZ += mass * (z + 0.5 - GRID.cz);
  }

  /** Signed lean in radians, x for roll and z for pitch, with the player counted. */
  target(playerX, playerZ) {
    const px = (playerX - GRID.cx) * BALANCE.playerWeight;
    const pz = (playerZ - GRID.cz) * BALANCE.playerWeight;
    return {
      x: clamp((this.torqueX + px) * BALANCE.gain, -1.7, 1.7),
      z: clamp((this.torqueZ + pz) * BALANCE.gain, -1.7, 1.7),
    };
  }

  get amount() {
    return Math.hypot(this.leanX, this.leanZ);
  }

  get overLine() {
    return this.amount > BALANCE.redLine;
  }

  get danger() {
    return this.amount > BALANCE.capsize;
  }

  /** How close the island is to going over, 0 (settled) to 1 (capsize), for sound. */
  get severity() {
    const floor = 0.12;
    return clamp((this.amount - floor) / (BALANCE.capsize - floor), 0, 1);
  }

  reset() {
    this.torqueX = 0;
    this.torqueZ = 0;
    this.leanX = 0;
    this.leanZ = 0;
    this.capsizing = 0;
    this.slideClock = 0;
    this.slideCursor = 0;
  }

  /**
   * Advance the lean one step. Returns 'capsized' the step the island goes over,
   * 'settled' when it comes back inside the line, otherwise null.
   */
  update(dt, playerX, playerZ) {
    const goal = this.target(playerX, playerZ);
    if (this.capsizing > 0) {
    // Nothing the player does now can pull it back: the roll runs away.
      // Past the point of no return: the lean runs away to a full roll.
      this.capsizing += dt;
      const t = clamp(this.capsizing / 1.5, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const dirX = Math.sign(this.leanX) || 1;
      const dirZ = Math.sign(this.leanZ) || 1;
      this.leanX = dirX * (Math.abs(this.leanX) + (1.55 - Math.abs(this.leanX)) * ease * 0.14);
      this.leanZ = dirZ * (Math.abs(this.leanZ) + (0.5 - Math.min(0.5, Math.abs(this.leanZ))) * ease * 0.05);
      return 'capsizing';
    }

    const k = Math.min(1, dt * BALANCE.spring);
    this.leanX += (goal.x - this.leanX) * k;
    this.leanZ += (goal.z - this.leanZ) * k;

    if (this.danger) {
      this.capsizing = 0.0001;
      if (this.onCapsize) this.onCapsize();
      return 'capsized';
    }
    if (this.overLine) {
      this.slideClock += dt * (1 + (this.amount - BALANCE.redLine) * 4);
      if (this.slideClock > BALANCE.slideEvery) {
        this.slideClock = 0;
        this.slideLoose();
      }
    } else {
      this.slideClock = 0;
    }
    return null;
  }

  /**
   * Move a handful of loose blocks one cell down-slope. Each move changes the
   * weight totals, so a bad lean feeds itself if it is left alone.
   */
  slideLoose() {
    const dirX = Math.abs(this.leanX) >= Math.abs(this.leanZ) ? Math.sign(this.leanX) : 0;
    const dirZ = dirX === 0 ? Math.sign(this.leanZ) : 0;
    if (dirX === 0 && dirZ === 0) return;
    let moved = 0;
    const total = this.world.sx * this.world.sy * this.world.sz;
    // Start a little further along each time, so slides creep across the slope.
    this.slideCursor = (this.slideCursor + 977) % total;
    for (let n = 0; n < total && moved < BALANCE.slideMax; n += 1) {
      const i = (this.slideCursor + n) % total;
      const x = i % this.world.sx;
      const z = Math.floor(i / this.world.sx) % this.world.sz;
      const y = Math.floor(i / (this.world.sx * this.world.sz));
      const id = this.world.get(x, y, z);
      if (id === AIR || !LOOSE[id]) continue;
      const nx = x + dirX;
      const nz = z + dirZ;
      if (!this.world.inside(nx, y, nz) || this.world.get(nx, y, nz) !== AIR) continue;
      const under = this.world.get(nx, y - 1, nz);
      if (!SOLID[under] && y > 1) continue;
      this.world.set(x, y, z, AIR);
      this.world.set(nx, y, nz, DRIFT);
      this.torqueX += MASS[DRIFT] * ((nx + 0.5 - GRID.cx) - (x + 0.5 - GRID.cx));
      this.torqueZ += MASS[DRIFT] * ((nz + 0.5 - GRID.cz) - (z + 0.5 - GRID.cz));
      moved += 1;
      if (this.onSlide) this.onSlide(nx, y, nz);
    }
  }
}
