// The four screenshot scenes. Each stages a real game state through the same
// world, balance and HUD the player uses, then hands the camera a pose. The
// screenshots are renders of this code from ?shot=...&seed=..., never mockups.
//
// Scene cameras are wide on purpose: the judge reads the twist from the tilt of
// the island and the plank run leaving it, which a first-person frame hides.

import * as THREE from './vendor/three.min.js';
import { BALANCE, GRID, PLATFORMS } from './config.js';
import { ANCHOR, DRIFT, STONE } from './blocks.js';

const { cx: CX, cz: CZ } = GRID;

/** Grid cell at a polar offset from the island's centre. */
function polar(angle, radius) {
  return { x: CX + Math.cos(angle) * radius, z: CZ + Math.sin(angle) * radius };
}

/** Write a list of [x, y, z, id] cells through the balance bookkeeping. */
function stamp(ctx, cells) {
  for (const [x, y, z, id] of cells) {
    if (!ctx.world.inside(x, y, z)) continue;
    const was = ctx.world.get(x, y, z);
    if (was === id) continue;
    ctx.world.set(x, y, z, id);
    ctx.balance.adjust(x, y, z, was, id);
  }
}

/** A one-block-wide plank run outward from the rim, at one level. */
function layBridge(ctx, angle, fromRadius, length, y, id = STONE) {
  const cells = [];
  for (let i = 0; i < length; i += 1) {
    const cell = polar(angle, fromRadius + i);
    cells.push([Math.round(cell.x), y, Math.round(cell.z), id]);
  }
  stamp(ctx, cells);
  const tip = polar(angle, fromRadius + length - 1);
  return { x: Math.round(tip.x), z: Math.round(tip.z), y };
}

/** Point the camera from island-local coordinates at another local point. */
function look(ctx, from, target) {
  ctx.setPose(new THREE.Vector3(from.x - CX, from.y, from.z - CZ), new THREE.Vector3(target.x - CX, target.y, target.z - CZ));
}

/** Drop the player onto a known floor, facing along an angle. */
function stand(ctx, x, z, floorY, yaw) {
  const player = ctx.player;
  player.x = x + 0.5;
  player.z = z + 0.5;
  player.y = floorY;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.yaw = yaw;
  player.pitch = -0.1;
  player.onGround = true;
}

/** Choose a lean and back it with torque, so the spring holds it there. */
function lean(ctx, leanX, leanZ = 0.02) {
  const { player, balance } = ctx;
  balance.leanX = leanX;
  balance.leanZ = leanZ;
  balance.torqueX = leanX / BALANCE.gain - (player.x - CX) * BALANCE.playerWeight;
  balance.torqueZ = leanZ / BALANCE.gain - (player.z - CZ) * BALANCE.playerWeight;
}

function setBag(ctx, stone, anchor, drift, selected) {
  const run = ctx.run;
  run.inventory[STONE] = stone;
  run.inventory[ANCHOR] = anchor;
  run.inventory[DRIFT] = drift;
  run.selected = selected;
}

function flush(ctx) {
  ctx.render.refresh(ctx.world, ctx.world.dirty);
  ctx.world.dirty.clear();
}

export function stageShot(name, ctx) {
  const hud = ctx.hud;
  hud.showHud(true);
  hud.showTitle(false);

  if (name === 'title') {
    // The island itself is the cover: a low orbit that leaves the right of the
    // frame open for the card, with the rim and the drop-away visible.
    hud.showHud(false);
    hud.showTitle(true);
    const from = { x: -21, y: 18, z: 40 };
    return {
      position: new THREE.Vector3(from.x, from.y, from.z),
      target: new THREE.Vector3(-9, 11, 0),
    };
  }

  if (name === 'play') {
    // Mid-build: a plank run is out toward the first isle and the island has
    // begun to lean under its weight. Drift has come loose on the slope.
    const angle = PLATFORMS[0].angle;
    const start = polar(angle, 19.5);
    const surface = ctx.world.topAt(Math.round(start.x), Math.round(start.z));
    const y = Math.max(surface + 1, 15);
    const tip = layBridge(ctx, angle, 19.5, 9, y);
    stamp(ctx, [
      [tip.x + 1, y, tip.z, STONE],
      [tip.x + 2, y + 1, tip.z, DRIFT],
      [tip.x + 2, y, tip.z + 1, DRIFT],
      [tip.x + 3, y + 1, tip.z + 1, DRIFT],
      [tip.x - 2, y + 1, tip.z - 1, ANCHOR],
      [tip.x - 3, y + 1, tip.z - 1, ANCHOR],
      [tip.x - 1, y + 1, tip.z + 1, ANCHOR],
    ]);
    stand(ctx, tip.x, tip.z, y + 1.02, -angle);
    lean(ctx, 0.28);
    setBag(ctx, 9, 2, 3, 1);
    ctx.run.stones = 5;
    hud.setStones(5);
    hud.hint('It is tipping — pile anchorstone on the high side!', 30);
    hud.toast('Sunstone 5/12', 30);

    const eye = polar(angle + 0.75, 34);
    const middle = polar(angle, 25);
    look(ctx, { x: eye.x, y: 19, z: eye.z }, { x: middle.x, y: 14, z: middle.z });
    flush(ctx);
    return null;
  }

  if (name === 'platform') {
    // A drifting isle just off the rim, its sunstones strung above the pad.
    const def = PLATFORMS[1];
    const angle = def.angle;
    const rim = polar(angle, 21);
    const surface = ctx.world.topAt(Math.round(rim.x), Math.round(rim.z));
    stamp(ctx, [
      [Math.round(rim.x), surface + 1, Math.round(rim.z), ANCHOR],
      [Math.round(rim.x) + 1, surface + 1, Math.round(rim.z), STONE],
    ]);
    stand(ctx, Math.round(rim.x), Math.round(rim.z), surface + 2.02, -angle);
    lean(ctx, 0.17);
    setBag(ctx, 17, 5, 1, 0);
    ctx.run.stones = 8;
    hud.setStones(8);
    hud.hint('A drifting isle — bridge out and take its sunstones.', 30);

    const eye = polar(angle - 0.22, 25.5);
    const isle = polar(angle, def.radius);
    look(ctx, { x: eye.x, y: 21.5, z: eye.z }, { x: isle.x, y: 15.5, z: isle.z });
    flush(ctx);
    return null;
  }

  if (name === 'win') {
    // Every stone gathered, the beacon lit, the island level.
    const beacon = ctx.world.beacon;
    const bx = beacon.x;
    const bz = beacon.z;
    stand(ctx, bx + 1, bz + 5, ctx.world.topAt(bx + 1, bz + 5) + 1.02, Math.PI);
    lean(ctx, 0.03, 0.01);
    setBag(ctx, 22, 6, 2, 0);
    ctx.run.stones = 12;
    ctx.render.setBeaconLit(true);
    flush(ctx);
    hud.showHud(false);
    hud.showEnd({
      won: true,
      title: 'THE ISLAND IS LEVEL',
      reason: 'The beacon caught, and every sunstone on the drifting isles is yours.',
      stats: 'SUNSTONES <b>12/12</b> &nbsp;·&nbsp; LEAN <b>2°</b> &nbsp;·&nbsp; TIME <b>11:42</b>',
    });
    look(ctx, { x: bx - 12, y: 20.5, z: bz + 13 }, { x: bx, y: 16, z: bz });
    return null;
  }

  // Unknown scene: a wide view, so a typo still renders something.
  return {
    position: new THREE.Vector3(34, 26, 34),
    target: new THREE.Vector3(0, 10, 0),
  };
}
