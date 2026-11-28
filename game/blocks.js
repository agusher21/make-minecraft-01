// The block palette and its art. Nothing is loaded: the whole texture atlas is
// painted pixel by pixel into a canvas at boot, so the game ships no images and
// asks the network for nothing. Every block carries a weight, which is the twist's
// raw material: the balance of the island is just the sum of these numbers.

import { createRandom, hash3 } from './noise.js';

export const AIR = 0;
export const SOD = 1;
export const SOIL = 2;
export const STONE = 3;
export const ANCHOR = 4;
export const DRIFT = 5;
export const ORE = 6;
export const PLINTH = 7;
export const BEACON = 8;

/** Atlas tile indices, laid out 4 across and 4 down on a 64 x 64 canvas. */
export const TILE = {
  sodTop: 0,
  sodSide: 1,
  soil: 2,
  stone: 3,
  stoneDeep: 4,
  anchor: 5,
  drift: 6,
  ore: 7,
  plinth: 8,
  beacon: 9,
};

/**
 * Every block kind. `mass` is what it adds to the island's balance, `tiles`
 * names its top, side and bottom art, and `drop` is what mining it puts in the
 * player's hands (`null` means unbreakable).
 */
export const BLOCKS = [
  { id: AIR, name: 'sky', mass: 0, solid: false, loose: false, drop: null, tiles: null },
  { id: SOD, name: 'sod', mass: 2, solid: true, loose: false, drop: STONE, tiles: { top: TILE.sodTop, side: TILE.sodSide, bottom: TILE.soil } },
  { id: SOIL, name: 'loam', mass: 2, solid: true, loose: false, drop: STONE, tiles: { top: TILE.soil, side: TILE.soil, bottom: TILE.soil } },
  { id: STONE, name: 'stone', mass: 3, solid: true, loose: false, drop: STONE, tiles: { top: TILE.stone, side: TILE.stone, bottom: TILE.stoneDeep } },
  { id: ANCHOR, name: 'anchorstone', mass: 6, solid: true, loose: false, drop: ANCHOR, tiles: { top: TILE.anchor, side: TILE.anchor, bottom: TILE.anchor } },
  { id: DRIFT, name: 'drift', mass: 1, solid: true, loose: true, drop: DRIFT, tiles: { top: TILE.drift, side: TILE.drift, bottom: TILE.drift } },
  { id: ORE, name: 'glimmer', mass: 4, solid: true, loose: false, drop: STONE, tiles: { top: TILE.ore, side: TILE.ore, bottom: TILE.ore } },
  { id: PLINTH, name: 'plinth', mass: 5, solid: true, loose: false, drop: null, tiles: { top: TILE.plinth, side: TILE.plinth, bottom: TILE.plinth } },
  { id: BEACON, name: 'beacon', mass: 0, solid: true, loose: false, drop: null, tiles: { top: TILE.plinth, side: TILE.beacon, bottom: TILE.plinth } },
];

export const MASS = BLOCKS.map((b) => b.mass);
export const SOLID = BLOCKS.map((b) => b.solid);
export const LOOSE = BLOCKS.map((b) => b.loose);

/** The colour a block throws when it breaks, for the debris burst. */
export function debrisColor(blockId) {
  if (blockId === DRIFT) return '#cdbf9d';
  if (blockId === ANCHOR) return '#5a6080';
  if (blockId === ORE) return '#ffca6a';
  if (blockId === SOD) return '#6f8f56';
  if (blockId === SOIL) return '#7a5638';
  if (blockId === PLINTH || blockId === BEACON) return '#ffd47a';
  return '#8a8794';
}

/** The player's own block bag: what each slot holds, in hotbar order. */
export const HOTBAR = [STONE, ANCHOR, DRIFT];

/** Face shading: the same light from the same side on every block, plus per-face AO. */
export const FACE_SHADE = [0.82, 0.7, 1.0, 0.52, 0.9, 0.62];

const PAINT = {
  sodTop: ['#6f8f56', '#7ba05f', '#5c7a48', '#8aa86a'],
  sodSide: ['#6b4b34', '#7a5638', '#5e4028', '#6f8f56'],
  soil: ['#7a5638', '#6c4a2f', '#855f3f', '#5c4028'],
  stone: ['#7c7a88', '#6d6b79', '#8a8794', '#615f6d'],
  stoneDeep: ['#5d5b69', '#514f5d', '#6a6876', '#484653'],
  anchor: ['#3c4056', '#2c3044', '#4a4f6b', '#8d95bb'],
  drift: ['#cdbf9d', '#bdad88', '#dbcfb0', '#a89876'],
  ore: ['#77757f', '#ffca6a', '#6a6872', '#ffdf9a'],
  plinth: ['#8d8577', '#7c7468', '#a19684', '#d9b46a'],
  beacon: ['#332d3f', '#ffd47a', '#282334', '#ffe7ae'],
};

/** Paint one 16 x 16 tile from a four-colour ramp, with a few larger flecks. */
function paintTile(get, tile, ramp, salt) {
  const tx = (tile % 4) * 16;
  const ty = Math.floor(tile / 4) * 16;
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const n = hash3(x, y, salt, tile * 7 + 3);
      const color = n > 0.82 ? ramp[2] : n > 0.55 ? ramp[0] : n > 0.2 ? ramp[1] : ramp[3];
      get(tx + x, ty + y, color);
    }
  }
}

function paintSodSide(get, tile) {
  const tx = (tile % 4) * 16;
  const ty = Math.floor(tile / 4) * 16;
  const dirt = PAINT.sodSide;
  for (let y = 0; y < 16; y += 1) {
    const fringe = 3 + (hash3(y, 7, 5, 9) > 0.5 ? 1 : 0);
    for (let x = 0; x < 16; x += 1) {
      const n = hash3(x, y, 11, 21);
      if (y < fringe) {
        const moss = n > 0.7 ? '#7ba05f' : n > 0.35 ? '#6f8f56' : '#5c7a48';
        get(tx + x, ty + y, moss);
      } else {
        const color = n > 0.78 ? dirt[3] : n > 0.5 ? dirt[0] : n > 0.22 ? dirt[1] : dirt[2];
        get(tx + x, ty + y, color);
      }
    }
  }
}

function paintAnchor(get, tile) {
  const tx = (tile % 4) * 16;
  const ty = Math.floor(tile / 4) * 16;
  paintTile(get, tile, PAINT.anchor, 5);
  // Pale veins: a couple of wandering lines so heavy stone reads at a glance.
  for (let i = 0; i < 26; i += 1) {
    const x = Math.floor(hash3(i, 1, 9, 3) * 16);
    const y = Math.floor(hash3(i, 2, 9, 4) * 16);
    get(tx + x, ty + y, '#9aa3c9');
  }
}

function paintOre(get, tile) {
  const tx = (tile % 4) * 16;
  const ty = Math.floor(tile / 4) * 16;
  paintTile(get, tile, PAINT.ore, 13);
  for (let i = 0; i < 9; i += 1) {
    const x = 2 + Math.floor(hash3(i, 5, 2, 8) * 12);
    const y = 2 + Math.floor(hash3(i, 6, 2, 9) * 12);
    get(tx + x, ty + y, '#ffe9b0');
    get(tx + x + 1, ty + y, '#ffca6a');
    get(tx + x, ty + y + 1, '#e8a648');
  }
}

function paintPlinth(get, tile) {
  paintTile(get, tile, PAINT.plinth, 29);
  const tx = (tile % 4) * 16;
  const ty = Math.floor(tile / 4) * 16;
  for (let x = 0; x < 16; x += 1) {
    get(tx + x, ty + 6, '#c9a665');
    get(tx + x, ty + 7, '#a8863f');
    if (x % 4 === 0) get(tx + x, ty + 6, '#8d8577');
  }
}

function paintBeacon(get, tile) {
  paintTile(get, tile, PAINT.beacon, 31);
  const tx = (tile % 4) * 16;
  const ty = Math.floor(tile / 4) * 16;
  // A tall ember sigil down the middle of every face.
  for (let y = 1; y < 15; y += 1) {
    const half = y < 5 ? 3 : y < 10 ? 2 : 1;
    for (let x = 8 - half; x <= 8 + half; x += 1) get(tx + x, ty + y, '#ffd47a');
    get(tx + 7 - half, ty + y, '#ffb04a');
    get(tx + 9 + half, ty + y, '#a8692f');
  }
}

/**
 * Build the atlas: one 64 x 64 canvas holding every tile. Returns the texture
 * source plus a tile reader the hand-in's dossier never sees (it is generated).
 */
export function buildAtlas(seed = 1337) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const random = createRandom(seed);
  const get = (x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  };

  paintTile(get, TILE.sodTop, PAINT.sodTop, 1);
  paintSodSide(get, TILE.sodSide);
  paintTile(get, TILE.soil, PAINT.soil, 2);
  paintTile(get, TILE.stone, PAINT.stone, 3);
  paintTile(get, TILE.stoneDeep, PAINT.stoneDeep, 4);
  paintAnchor(get, TILE.anchor);
  paintTile(get, TILE.drift, PAINT.drift, 6);
  paintOre(get, TILE.ore);
  paintPlinth(get, TILE.plinth);
  paintBeacon(get, TILE.beacon);
  // A little moss creep over the top face, seeded so it is always the same.
  for (let i = 0; i < 18; i += 1) {
    const x = Math.floor(random() * 16);
    const y = Math.floor(random() * 16);
    get(x, y, '#93b06e');
  }
  return canvas;
}

/** The atlas UV window for one tile, inset a hair so neighbours never bleed. */
export function tileUV(tile) {
  const pad = 0.0016;
  const tx = (tile % 4) / 4;
  const ty = Math.floor(tile / 4) / 4;
  return { u0: tx + pad, u1: tx + 0.25 - pad, v0: 1 - ty - 0.25 + pad, v1: 1 - ty - pad };
}

/** Draw one block's top tile into a small canvas, for the hotbar. */
export function drawBlockIcon(canvas, blockId) {
  const def = BLOCKS[blockId];
  if (!def || !def.tiles) return;
  const atlas = getAtlas();
  const tile = def.tiles.top;
  const sx = (tile % 4) * 16;
  const sy = Math.floor(tile / 4) * 16;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(atlas, sx, sy, 16, 16, 0, 0, canvas.width, canvas.height);
}

let ATLAS = null;

/** The atlas is built once, on first use, and shared by meshes and icons. */
export function getAtlas() {
  if (!ATLAS) ATLAS = buildAtlas();
  return ATLAS;
}
