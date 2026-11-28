// The player: a first-person body walked around the island. Movement is solved
// against the voxel grid one axis at a time, with a small auto-step so a single
// block of terrain never stops you dead. The eye sits on the camera, which the
// renderer parents to the island so a lean rolls the view with it.

import { GRID, PLAYER } from './config.js';
import { SOLID } from './blocks.js';

const HALF = PLAYER.width / 2;
/** Grace after walking off a lip in which a jump still counts. */
const COYOTE = 0.12;

export class Player {
  constructor(world) {
    this.world = world;
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.coyote = 0;
    this.walked = 0;
    this.falling = false;
    this.frozen = false;
  }

  /** Drop the body onto the highest solid cell near the island's centre. */
  spawn(offsetX = 3, offsetZ = 3, yaw = Math.PI * 0.75) {
    const x = GRID.cx + offsetX;
    const z = GRID.cz + offsetZ;
    let top = 0;
    for (let cx = x - 1; cx <= x + 1; cx += 1) {
      for (let cz = z - 1; cz <= z + 1; cz += 1) top = Math.max(top, this.world.topAt(cx, cz));
    }
    this.x = x + 0.5;
    this.z = z + 0.5;
    this.y = top + 1.02;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = yaw;
    this.pitch = -0.12;
    this.onGround = false;
    this.falling = false;
    this.frozen = false;
  }

  look(dx, dy, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const limit = Math.PI / 2 - 0.02;
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
  }

  aabbFree(x, y, z) {
    const minX = Math.floor(x - HALF + 0.001);
    const maxX = Math.floor(x + HALF - 0.001);
    const minY = Math.floor(y + 0.001);
    const maxY = Math.floor(y + PLAYER.height - 0.001);
    const minZ = Math.floor(z - HALF + 0.001);
    const maxZ = Math.floor(z + HALF - 0.001);
    for (let cy = minY; cy <= maxY; cy += 1) {
      for (let cz = minZ; cz <= maxZ; cz += 1) {
        for (let cx = minX; cx <= maxX; cx += 1) {
          if (SOLID[this.world.get(cx, cy, cz)]) return false;
        }
      }
    }
    return true;
  }

  /**
   * One step of movement. `wish` is a world-local direction in blocks/second,
   * `jump` asks for a jump this step. Returns what happened, for sound and FX.
   */
  update(dt, wishX, wishZ, jump) {
    const result = { landed: false, stepped: false, jumped: false };
    if (this.frozen) return result;

    const speed = PLAYER.speed;
    const accel = this.onGround ? 18 : 7;
    this.vx += (wishX * speed - this.vx) * Math.min(1, dt * accel);
    this.vz += (wishZ * speed - this.vz) * Math.min(1, dt * accel);

    // A short coyote window keeps a jump from being swallowed at the lip of the
    // bridge, which matters when the lip is a one-block plank over the void.
    if (this.onGround) this.coyote = COYOTE;
    else this.coyote = Math.max(0, this.coyote - dt);
    if (jump && (this.onGround || this.coyote > 0)) {
      this.vy = PLAYER.jump;
      this.onGround = false;
      this.coyote = 0;
      result.jumped = true;
    }
    this.vy -= PLAYER.gravity * dt;
    this.vy = Math.max(-42, this.vy);

    // X axis
    if (this.vx !== 0) {
      const nx = this.x + this.vx * dt;
      if (this.aabbFree(nx, this.y, this.z)) this.x = nx;
      else if (this.tryStep(nx, this.y, this.z)) {
        this.y += 1.02;
        this.x = nx;
        result.stepped = true;
      } else this.vx = 0;
    }
    // Z axis
    if (this.vz !== 0) {
      const nz = this.z + this.vz * dt;
      if (this.aabbFree(this.x, this.y, nz)) this.z = nz;
      else if (this.tryStep(this.x, this.y, nz)) {
        this.y += 1.02;
        this.z = nz;
        result.stepped = true;
      } else this.vz = 0;
    }
    // Y axis
    const ny = this.y + this.vy * dt;
    const wasGround = this.onGround;
    if (this.aabbFree(this.x, ny, this.z)) {
      this.y = ny;
      this.onGround = false;
    } else if (this.vy < 0) {
      // Settle exactly on the cell we bumped into, then test for a floor.
      this.y = Math.floor(this.y) + (this.aabbFree(this.x, Math.floor(this.y), this.z) ? 0 : 1);
      this.onGround = true;
      if (!wasGround) result.landed = true;
      this.vy = 0;
    } else {
      this.vy = 0;
    }

    // Ground check that survives walking off a lip.
    if (this.vy <= 0) {
      const probe = this.y - 0.06;
      this.onGround = !this.aabbFree(this.x, probe, this.z);
    }

    this.walked += Math.hypot(this.vx, this.vz) * dt;
    this.falling = this.y < -6;
    return result;
  }

  /** Auto-step: is there room one block up at the target cell? */
  tryStep(x, y, z) {
    if (!this.onGround) return false;
    const lift = 1.02;
    if (!this.aabbFree(this.x, y + lift, this.z)) return false;
    return this.aabbFree(x, y + lift, z);
  }

  /** Whether the body overlaps a proposed block cell (used to block placement). */
  occupies(bx, by, bz) {
    const minX = this.x - HALF;
    const maxX = this.x + HALF;
    const minZ = this.z - HALF;
    const maxZ = this.z + HALF;
    return bx + 1 > minX && bx < maxX && bz + 1 > minZ && bz < maxZ && by + 1 > this.y && by < this.y + PLAYER.height;
  }
}
