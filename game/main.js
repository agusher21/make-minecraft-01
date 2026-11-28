// Boot and the one loop. The game advances in fixed 1/60 s steps, reads the
// keyboard and mouse, and paints what the island has become. One run is one
// island: gather the sunstones, keep it level, light the beacon.
//
// ?seed=N pins the island. ?shot=title|play|platform|win stages that scene and
// sets window.__shotReady for a screenshot instead of running the loop.

import * as THREE from './vendor/three.min.js';
import { BALANCE, GOAL, GRID, PLATFORMS, PLAYER, STEP } from './config.js';
import { createRandom } from './noise.js';
import { ANCHOR, BLOCKS, debrisColor, DRIFT, getAtlas, HOTBAR, STONE } from './blocks.js';
import { buildPlatformGrid, generateIsland, raycast } from './world.js';
import { createRender } from './render.js';
import { Balance } from './island.js';
import { Player } from './player.js';
import { createSound } from './sound.js';
import { createHud } from './hud.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('view');
const params = new URLSearchParams(window.location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const baseSeed = Number.isInteger(seedParam) ? seedParam : 4111;
const shotName = params.get('shot');

const hud = createHud();
const sound = createSound();
const render = createRender(canvas, getAtlas());

const keys = new Set();
const mouse = { down0: false, down2: false, dx: 0, dy: 0 };

let run = null;
let mode = shotName ? 'shot' : 'title';
let runCount = 0;
let clock = 0;
let accumulator = 0;
let lastNow = 0;
let capTimer = 0;
let mineCooldown = 0;
let placeCooldown = 0;
let lastStones = -1;
let stepDistance = 0;
let currentHint = '';
let hintClock = 0;
let fpsAvg = 60;
let shotPose = null;
let painted = 0;

const rayOrigin = new THREE.Vector3();
const rayDir = new THREE.Vector3();
const eyeWorld = new THREE.Vector3();

// ---------------------------------------------------------------------------
// One island, one run
// ---------------------------------------------------------------------------

function buildRun(seed) {
  const world = generateIsland(seed);
  const balance = new Balance(world);
  const player = new Player(world);
  player.spawn(4.5, 3.5, Math.atan2(4.5, 3.5));
  balance.onSlide = (x, y, z) => render.burst(x, y, z, debrisColor(DRIFT), 4);
  balance.onCapsize = () => {
    if (mode === 'play') enterCapsize();
  };

  render.buildChunks(world);
  render.clearPlatforms();
  render.placeBeacon(world.beacon);

  const platforms = PLATFORMS.map((def, index) => {
    const random = createRandom(seed + 101 * (index + 1));
    const grid = buildPlatformGrid(random);
    const angle = def.angle;
    const position = new THREE.Vector3(Math.cos(angle) * def.radius, 9.8 + index * 0.7, Math.sin(angle) * def.radius);
    const stones = [];
    for (let i = 0; i < def.stones; i += 1) {
      const spread = (i / Math.max(1, def.stones - 1) - 0.5) * 2.3;
      const a = angle + Math.PI + spread;
      const rad = 1.3 + (i % 2) * 1.2;
      stones.push({ x: Math.cos(a) * rad, y: 8.0 + (i % 2) * 0.7, z: Math.sin(a) * rad });
    }
    render.addPlatform(grid, position, stones, index);
    return { position, angle, radius: def.radius };
  });

  return {
    world,
    balance,
    player,
    platforms,
    inventory: { [STONE]: 14, [ANCHOR]: 3, [DRIFT]: 0 },
    selected: 0,
    stones: 0,
    time: 0,
    finished: false,
  };
}

function startRun(count) {
  runCount = count;
  run = buildRun(baseSeed + count * 7919);
  mode = 'play';
  capTimer = 0;
  mineCooldown = 0;
  placeCooldown = 0;
  lastStones = -1;
  currentHint = '';
  hud.hideEnd();
  hud.showPause(false);
  hud.showTitle(false);
  hud.showHud(true);
  hud.setPlaying(true);
  hud.hint('Mine stone for blocks, then bridge to a sunstone isle.', 9);
  sound.unlock();
  lockPointer();
}

function beginPlay() {
  if (!run) startRun(0);
  else {
    mode = 'play';
    hud.showTitle(false);
    hud.showHud(true);
    hud.setPlaying(true);
    sound.unlock();
    lockPointer();
  }
}

function newIsland() {
  startRun(runCount + 1);
}

function lockPointer() {
  if (shotName) return;
  if (canvas.requestPointerLock) {
    const maybe = canvas.requestPointerLock();
    if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
  }
}

function unlockPointer() {
  if (document.pointerLockElement) document.exitPointerLock();
}

// ---------------------------------------------------------------------------
// Losing and winning
// ---------------------------------------------------------------------------

function enterCapsize() {
  if (mode !== 'play') return;
  mode = 'capsizing';
  capTimer = 0;
  hud.setPlaying(false);
  unlockPointer();
  sound.capsize();
  hud.toast('THE ISLAND ROLLS', 2);
}

function fail(title, reason) {
  if (mode === 'over') return;
  mode = 'over';
  hud.setPlaying(false);
  unlockPointer();
  hud.showHud(false);
  hud.showEnd({
    won: false,
    title,
    reason,
    stats: `SUNSTONES <b>${run.stones}/${GOAL.sunstones}</b> &nbsp;·&nbsp; TIME <b>${formatTime(run.time)}</b>`,
  });
}

function win() {
  mode = 'over';
  run.finished = true;
  hud.setPlaying(false);
  unlockPointer();
  render.setBeaconLit(true);
  sound.win();
  hud.showEnd({
    won: true,
    title: 'THE ISLAND IS LEVEL',
    reason: 'The beacon caught, and every sunstone on the drifting isles is yours.',
    stats: `SUNSTONES <b>${GOAL.sunstones}/${GOAL.sunstones}</b> &nbsp;·&nbsp; LEAN <b>${Math.round(run.balance.amount * 180 / Math.PI)}°</b> &nbsp;·&nbsp; TIME <b>${formatTime(run.time)}</b>`,
  });
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function pickTarget() {
  const camera = render.camera;
  // The camera sits in island-local space (centred on the island); the grid is
  // not. Shift the ray's origin back into grid coordinates before marching it.
  rayOrigin.set(camera.position.x + GRID.cx, camera.position.y, camera.position.z + GRID.cz);
  rayDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
  return raycast(run.world, rayOrigin, rayDir, PLAYER.reach);
}

function mine(hit) {
  if (!hit) return;
  const { world, balance } = run;
  const id = world.get(hit.x, hit.y, hit.z);
  const def = BLOCKS[id];
  if (!def.drop) {
    sound.denied();
    hud.toast('That stone will not yield.', 1.8);
    return;
  }
  world.set(hit.x, hit.y, hit.z, 0);
  balance.adjust(hit.x, hit.y, hit.z, id, 0);
  const gained = id === 6 ? 2 : 1;
  run.inventory[def.drop] = (run.inventory[def.drop] ?? 0) + gained;
  render.burst(hit.x, hit.y, hit.z, debrisColor(id), 8);
  sound.mine();
  if (id === 6) hud.toast('Glimmer seam — +2 stone', 1.6);
  mineCooldown = 0.16;
}

function place(hit) {
  if (!hit) return;
  const { world, balance } = run;
  const x = hit.x + hit.nx;
  const y = hit.y + hit.ny;
  const z = hit.z + hit.nz;
  if (!world.inside(x, y, z)) return;
  if (world.get(x, y, z) !== 0) return;
  if (run.player.occupies(x, y, z)) return;
  const id = HOTBAR[run.selected];
  if ((run.inventory[id] ?? 0) <= 0) {
    sound.denied();
    hud.toast(`No ${BLOCKS[id].name} left — mine more.`, 1.8);
    return;
  }
  world.set(x, y, z, id);
  balance.adjust(x, y, z, 0, id);
  run.inventory[id] -= 1;
  sound.place();
  placeCooldown = 0.2;
}

function tryLightBeacon() {
  const { player, balance } = run;
  const beacon = run.world.beacon;
  const dist = Math.hypot(player.x - (beacon.x + 0.5), player.z - (beacon.z + 0.5));
  if (dist > GOAL.beaconRadius) {
    hud.toast('Stand at the beacon to light it.', 2);
    return;
  }
  if (run.stones < GOAL.sunstones) {
    sound.denied();
    hud.toast(`The beacon needs all ${GOAL.sunstones} sunstones.`, 2.2);
    return;
  }
  if (balance.amount > GOAL.level) {
    sound.denied();
    hud.toast('It will not catch while the island leans — steady it.', 2.6);
    return;
  }
  win();
}

function collectStones() {
  if (run.stones >= GOAL.sunstones) return;
  render.islandGroup.updateMatrixWorld(true);
  eyeWorld.set(run.player.x - GRID.cx, run.player.y + 0.9, run.player.z - GRID.cz);
  render.islandGroup.localToWorld(eyeWorld);
  for (const stone of render.sunstones) {
    if (stone.taken) continue;
    if (eyeWorld.distanceTo(stone.world) > 4.0) continue;
    render.takeStone(stone);
    run.stones += 1;
    sound.chime();
    hud.setStones(run.stones);
    hud.toast(`Sunstone ${run.stones}/${GOAL.sunstones}`, 1.8);
    render.burst(stone.world.x + GRID.cx, stone.world.y, stone.world.z + GRID.cz, '#ffd47a', 10);
  }
}

function updateHint() {
  const { balance } = run;
  let text;
  if (run.stones >= GOAL.sunstones) text = 'All twelve gathered — stand on the plinth and press E.';
  else if (balance.amount > BALANCE.redLine) text = 'It is tipping — pile anchorstone on the high side!';
  else if (run.stones === 0) text = 'Left click mines, right click places. Bridge out to a drifting isle.';
  else text = 'Mind your weight at the bridge end. Anchorstone steadies the far side.';
  if (text !== currentHint) {
    currentHint = text;
    hud.hint(text, 9);
  }
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

function simulate(dt) {
  const { player, balance } = run;
  if (mode === 'play') run.time += dt;

  balance.update(dt, player.x, player.z);
  if (mode === 'capsizing') {
    capTimer += dt;
    sound.setCreak(1);
    if (capTimer > 2.1) {
      hud.showHud(false);
      hud.showEnd({
        won: false,
        title: 'CAPSIZED',
        reason: 'The island rolled past its red line and shook you into the dark. Symmetry, or anchorstone, would have held it.',
        stats: `SUNSTONES <b>${run.stones}/${GOAL.sunstones}</b> &nbsp;·&nbsp; TIME <b>${formatTime(run.time)}</b>`,
      });
      hud.setPlaying(false);
      mode = 'over';
    }
    return;
  }

  if (mode !== 'play') return;

  const sprint = keys.has('ShiftLeft') ? 1.5 : 1;
  const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const shake = forward !== 0 || strafe !== 0 ? 1 : 0;
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  const wishX = (-sin * forward + cos * strafe) * (shake ? 1 : 0) * sprint;
  const wishZ = (-cos * forward - sin * strafe) * (shake ? 1 : 0) * sprint;

  const wasAir = !player.onGround;
  const move = player.update(dt, wishX, wishZ, keys.has('Space'));
  if (move.jumped) sound.jump();
  if (move.landed && wasAir) sound.land();
  // Footfalls every stride and a half, only while actually on the deck.
  stepDistance += Math.hypot(player.vx, player.vz) * dt;
  if (player.onGround && stepDistance > 1.5) {
    stepDistance = 0;
    sound.step();
  }

  mineCooldown -= dt;
  placeCooldown -= dt;
  const target = pickTarget();
  if (target) render.showHighlight(target.x, target.y, target.z);
  else render.hideHighlight();
  if (mouse.down0 && mineCooldown <= 0) mine(target);
  if (mouse.down2 && placeCooldown <= 0) place(target);

  collectStones();
  updateHint();

  hud.setDepth(player.y);
  sound.setCreak(balance.severity);

  if (player.y < -8) {
    fail('INTO THE DARK', 'You stepped off the island and fell until the sky ran out.');
  }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

window.addEventListener('keydown', (event) => {
  if (event.code === 'Tab') event.preventDefault();
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'KeyM') {
    sound.setEnabled(!sound.enabled);
    hud.setMuted(!sound.enabled);
  }
  if (event.code === 'KeyR') {
    if (mode !== 'title') newIsland();
    return;
  }
  if (event.code === 'KeyE' && mode === 'play') tryLightBeacon();
  if (event.code === 'Escape' && mode === 'play') {
    mode = 'paused';
    hud.setPlaying(false);
    hud.showPause(true);
    unlockPointer();
  }
  if (mode === 'play') {
    if (event.code === 'Digit1') run.selected = 0;
    if (event.code === 'Digit2') run.selected = 1;
    if (event.code === 'Digit3') run.selected = 2;
  }
});

window.addEventListener('keyup', (event) => keys.delete(event.code));

canvas.addEventListener('mousedown', (event) => {
  if (mode === 'title') return;
  if (mode === 'paused') return;
  if (!document.pointerLockElement && mode === 'play') lockPointer();
  if (event.button === 0) mouse.down0 = true;
  if (event.button === 2) mouse.down2 = true;
});

window.addEventListener('mouseup', (event) => {
  if (event.button === 0) mouse.down0 = false;
  if (event.button === 2) mouse.down2 = false;
});

canvas.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('mousemove', (event) => {
  if (mode !== 'play' || !document.pointerLockElement) return;
  run.player.look(event.movementX, event.movementY);
});

document.addEventListener('pointerlockchange', () => {
  if (mode !== 'play') return;
  if (!document.pointerLockElement && !shotName) {
    mode = 'paused';
    hud.setPlaying(false);
    hud.showPause(true);
    mouse.down0 = false;
    mouse.down2 = false;
  }
});

document.getElementById('begin').addEventListener('click', beginPlay);
document.getElementById('again').addEventListener('click', newIsland);
const resumeButton = document.getElementById('resume');
if (resumeButton) {
  resumeButton.addEventListener('click', () => {
    mode = 'play';
    hud.showPause(false);
    hud.setPlaying(true);
    lockPointer();
  });
}
document.getElementById('mute').addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  hud.setMuted(!sound.enabled);
});

window.addEventListener('resize', () => render.resize());

// ---------------------------------------------------------------------------
// Presenting
// ---------------------------------------------------------------------------

function presentCamera(dt) {
  const camera = render.camera;
  if (mode === 'title') {
    const a = clock * 0.09 + 0.7;
    camera.position.set(Math.cos(a) * 47, 25 + Math.sin(clock * 0.35) * 1.5, Math.sin(a) * 47);
    camera.lookAt(0, 9.5, 0);
    return;
  }
  if (mode === 'shot' && shotPose) {
    camera.position.copy(shotPose.position);
    render.islandGroup.updateMatrixWorld(true);
    const aim = shotPose.target.clone().applyMatrix4(render.islandGroup.matrixWorld);
    camera.lookAt(aim);
    return;
  }
  const { player, balance } = run;
  camera.position.set(player.x - GRID.cx, player.y + PLAYER.eye, player.z - GRID.cz);
  camera.rotation.order = 'YXZ';
  // Counter-roll most of the island's lean so the horizon tips without spinning
  // the player's view: you feel the tilt and still see the ground lean under you.
  camera.rotation.set(player.pitch - balance.leanZ * 0.55, player.yaw, balance.leanX * 0.55);
}

function present(dt) {
  const { balance } = run;
  render.setTilt(balance.leanX, balance.leanZ);
  presentCamera(dt);
  render.updateSunstones(clock);
  render.updateBeacon(clock);
  render.updateDebris(dt);

  if (mode === 'play' || mode === 'paused' || mode === 'capsizing' || mode === 'shot') {
    hud.setLean(balance.leanX, balance.amount);
    hud.setInventory(run.inventory, run.selected);
    hud.setDepth(run.player.y);
    if (run.stones !== lastStones) {
      lastStones = run.stones;
      hud.setStones(run.stones);
    }
  }
  if (mode !== 'play' && mode !== 'capsizing') sound.setCreak(0);
  hud.tickTimers(dt);

  fpsAvg += (1 / Math.max(dt, 0.0001) - fpsAvg) * 0.05;
  if (Math.floor(clock * 4) % 4 === 0) hud.setFps(fpsAvg);

  render.render();
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!lastNow) lastNow = now;
  const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  clock += dt;

  if (mode === 'play' || mode === 'capsizing') {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= STEP && steps < 6) {
      simulate(STEP);
      accumulator -= STEP;
      steps += 1;
    }
    if (accumulator > STEP * 8) accumulator = 0;
  } else if (mode === 'paused') {
    hud.setLean(balance ? balance.leanX : 0, 0);
  }

  present(dt);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

run = buildRun(baseSeed);
// A read-only seam for the development play-test in tools/; the game never uses it.
window.__tilt = {
  render,
  hud,
  mouse,
  get run() { return run; },
  get mode() { return mode; },
  pick: () => pickTarget(),
};

if (shotName) {
  mode = 'shot';
  hud.showHud(true);
  hud.showTitle(false);
  hud.setPlaying(false);
  const staged = stageShot(shotName, {
    run,
    render,
    hud,
    player: run.player,
    balance: run.balance,
    world: run.world,
    camera: render.camera,
    setPose(position, target) {
      shotPose = { position, target };
    },
  });
  if (staged) shotPose = staged;
  function paintShot() {
    painted += 1;
    present(1 / 60);
    if (painted < 3) requestAnimationFrame(paintShot);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paintShot);
} else {
  hud.showHud(false);
  hud.showTitle(true);
  requestAnimationFrame(frame);
}
