// The voxel world: a flat byte grid, the island that fills it, a mesher that
// emits only the faces you can see (with a little ambient occlusion so the
// blocks read as solid), and a DDA ray for mining and placing.
//
// Coordinates are "island local": x and z run 0..47 with the centre at 24, but
// every vertex is written shifted by -centre so the island turns about its own
// middle. y stays 0..23.

import * as THREE from './vendor/three.min.js';
import { GRID } from './config.js';
import { AIR, ANCHOR, BEACON, BLOCKS, DRIFT, FACE_SHADE, ORE, PLINTH, SOD, SOIL, SOLID, STONE, TILE, tileUV } from './blocks.js';
import { createRandom, fbm2, hash3, value2 } from './noise.js';

const { sx: SX, sy: SY, sz: SZ, cx: CX, cz: CZ, chunk: CH } = GRID;

const FACES = [
  { dir: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { dir: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [0, 0, -1], corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];

const CORNER_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** The four brightness steps a corner takes from its neighbours. */
const AO_SHADE = [0.58, 0.74, 0.88, 1];

export class VoxelWorld {
  constructor(width, height, depth, centreX, centreZ) {
    this.sx = width;
    this.sy = height;
    this.sz = depth;
    this.cx = centreX;
    this.cz = centreZ;
    this.data = new Uint8Array(width * height * depth);
    this.dirty = new Set();
    this.resetDirty();
  }

  index(x, y, z) {
    return (y * this.sz + z) * this.sx + x;
  }

  inside(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  get(x, y, z) {
    if (!this.inside(x, y, z)) return AIR;
    return this.data[this.index(x, y, z)];
  }

  solid(x, y, z) {
    if (!this.inside(x, y, z)) return false;
    return SOLID[this.data[this.index(x, y, z)]] === true;
  }

  /** Write a cell and flag its chunk (and neighbours on a seam) for remeshing. */
  set(x, y, z, id) {
    if (!this.inside(x, y, z)) return false;
    const i = this.index(x, y, z);
    if (this.data[i] === id) return false;
    this.data[i] = id;
    const c = GRID.chunk;
    const chunkX = Math.floor(x / c);
    const chunkY = Math.floor(y / c);
    const chunkZ = Math.floor(z / c);
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = (x % c === 0 && dx < 0) || (x % c === c - 1 && dx > 0);
          const ny = (y % c === 0 && dy < 0) || (y % c === c - 1 && dy > 0);
          const nz = (z % c === 0 && dz < 0) || (z % c === c - 1 && dz > 0);
          if (dx !== 0 && !nx) continue;
          if (dy !== 0 && !ny) continue;
          if (dz !== 0 && !nz) continue;
          this.dirty.add(`${chunkX + dx},${chunkY + dy},${chunkZ + dz}`);
        }
      }
    }
    return true;
  }

  resetDirty() {
    this.dirty.clear();
    for (let y = 0; y < this.sy; y += CH) {
      for (let z = 0; z < this.sz; z += CH) {
        for (let x = 0; x < this.sx; x += CH) {
          this.dirty.add(`${Math.floor(x / CH)},${Math.floor(y / CH)},${Math.floor(z / CH)}`);
        }
      }
    }
  }

  /** Topmost solid cell in a column, or -1 for open sky. Takes block coords. */
  topAt(x, z) {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    for (let y = this.sy - 1; y >= 0; y -= 1) if (this.solid(bx, y, bz)) return y;
    return -1;
  }
}

// ---------------------------------------------------------------------------
// Island generation
// ---------------------------------------------------------------------------

/**
 * Fill a world with a floating island: a noisy disc of stone topped with sod,
 * thinning to a tip at the rim, heavy anchorstone under the crust, glimmer
 * veins for the miners, and drift patches that will slide when it leans.
 */
export function generateIsland(seed) {
  const world = new VoxelWorld(SX, SY, SZ, CX, CZ);
  const random = createRandom(seed);
  const edge = [];

  for (let z = 0; z < SZ; z += 1) {
    for (let x = 0; x < SX; x += 1) {
      const dx = x + 0.5 - CX;
      const dz = z + 0.5 - CZ;
      const dist = Math.hypot(dx, dz);
      const angle = Math.atan2(dz, dx);
      // A wobbling rim: noise on the circle so the island is a shard, not a coin.
      const rim = GRID.radius - 1.2 + fbm2(Math.cos(angle) * 2.2 + 11, Math.sin(angle) * 2.2 + 11, seed) * 4.4;
      if (dist > rim) continue;

      const inward = 1 - dist / rim;
      const top = 13 + Math.round(fbm2(x * 0.085, z * 0.085, seed + 7) * 4.6 - 1.4);
      const thickness = Math.max(2, Math.round(1.5 + inward * 10.5 + value2(x * 0.3, z * 0.3, seed + 3) * 2.4));
      const bottom = Math.max(1, top - thickness);

      for (let y = bottom; y <= top; y += 1) {
        let id = STONE;
        if (y === top) id = SOD;
        else if (y >= top - 2) id = SOIL;
        else if (y <= bottom + 1 && y > 1 && random() < 0.72) id = ANCHOR;
        else if (y < bottom + 3) id = STONE;
        if (id === STONE && y < top - 3 && random() < 0.045) id = ORE;
        world.set(x, y, z, id);
      }

      // Drift: pale loose rubble scattered on the open ground. It slides first.
      if (random() < 0.05) world.set(x, top, z, DRIFT);
    }
  }

  scatterBoulders(world, random, seed);
  carveShafts(world, random, seed);
  raiseBeacon(world);
  return world;
}

/** A handful of standing stones and glimmer outcrops to draw the eye outward. */
function scatterBoulders(world, random, seed) {
  for (let i = 0; i < 14; i += 1) {
    const angle = random() * Math.PI * 2;
    const dist = 6 + random() * (GRID.radius - 9);
    const x = Math.round(CX + Math.cos(angle) * dist);
    const z = Math.round(CZ + Math.sin(angle) * dist);
    const top = world.topAt(x, z);
    if (top < 2) continue;
    if (hash3(x, z, seed, 4) > 0.55) continue;
    const height = 1 + Math.floor(random() * 3);
    const id = random() < 0.3 ? DRIFT : ANCHOR;
    for (let y = 1; y <= height; y += 1) world.set(x, top + y, z, id);
  }
  // Exposed glimmer: a few bright clusters on the underside's lip.
  for (let i = 0; i < 10; i += 1) {
    const angle = random() * Math.PI * 2;
    const dist = GRID.radius * (0.55 + random() * 0.35);
    const x = Math.round(CX + Math.cos(angle) * dist);
    const z = Math.round(CZ + Math.sin(angle) * dist);
    const top = world.topAt(x, z);
    if (top < 2) continue;
    for (let k = 0; k < 3; k += 1) world.set(x + (k % 2), top - 1 - Math.floor(k / 2), z, ORE);
  }
}

/** Two short natural shafts down toward the ore, so the underside is reachable. */
function carveShafts(world, random, seed) {
  for (let s = 0; s < 2; s += 1) {
    const angle = seed * 0.37 + s * 2.8;
    const dist = 7 + random() * 5;
    const x = Math.round(CX + Math.cos(angle) * dist);
    const z = Math.round(CZ + Math.sin(angle) * dist);
    const top = world.topAt(x, z);
    for (let y = 3; y < top - 1; y += 1) {
      world.set(x, y, z, AIR);
      world.set(x + 1, y, z, AIR);
    }
  }
}

/** The beacon: a 3 x 3 plinth levelled at the centre with an ember pillar on top. */
function raiseBeacon(world) {
  let top = 0;
  for (let z = CZ - 1; z <= CZ + 1; z += 1) {
    for (let x = CX - 1; x <= CX + 1; x += 1) top = Math.max(top, world.topAt(x, z));
  }
  for (let z = CZ - 1; z <= CZ + 1; z += 1) {
    for (let x = CX - 1; x <= CX + 1; x += 1) {
      for (let y = top + 1; y < SY; y += 1) world.set(x, y, z, AIR);
      world.set(x, top, z, PLINTH);
      world.set(x, top - 1, z, STONE);
    }
  }
  world.set(CX, top + 1, CZ, BEACON);
  world.beacon = new THREE.Vector3(CX, top + 1, CZ);
  world.centreTop = top;
  return world;
}

// ---------------------------------------------------------------------------
// Meshing
// ---------------------------------------------------------------------------

function aoFor(world, x, y, z, face, corner) {
  const [nx, ny, nz] = face.dir;
  const axes = [];
  if (nx === 0) axes.push(0);
  if (ny === 0) axes.push(1);
  if (nz === 0) axes.push(2);
  const [a, b] = axes;
  const sa = corner[a] === 1 ? 1 : -1;
  const sb = corner[b] === 1 ? 1 : -1;
  const p = [x + nx, y + ny, z + nz];
  const side1 = [p[0], p[1], p[2]];
  side1[a] += sa;
  const side2 = [p[0], p[1], p[2]];
  side2[b] += sb;
  const both = [p[0], p[1], p[2]];
  both[a] += sa;
  both[b] += sb;
  const s1 = world.solid(side1[0], side1[1], side1[2]) ? 1 : 0;
  const s2 = world.solid(side2[0], side2[1], side2[2]) ? 1 : 0;
  const c = world.solid(both[0], both[1], both[2]) ? 1 : 0;
  if (s1 && s2) return 0;
  return 3 - (s1 + s2 + c);
}

/**
 * Mesh one chunk into a BufferGeometry. Faces between two solid blocks are
 * dropped; the rest carry their atlas corner, a face shade and a per-corner AO.
 */
export function meshChunk(world, chunkX, chunkY, chunkZ) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const ox = chunkX * CH;
  const oy = chunkY * CH;
  const oz = chunkZ * CH;
  const centreX = world.cx;
  const centreZ = world.cz;
  const maxX = Math.min(world.sx, ox + CH);
  const maxY = Math.min(world.sy, oy + CH);
  const maxZ = Math.min(world.sz, oz + CH);

  for (let y = oy; y < maxY; y += 1) {
    for (let z = oz; z < maxZ; z += 1) {
      for (let x = ox; x < maxX; x += 1) {
        const id = world.get(x, y, z);
        if (id === AIR) continue;
        const def = BLOCKS[id];
        if (!def.solid || !def.tiles) continue;
        const tint = 0.94 + hash3(x, y, z, 5) * 0.12;

        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          const [dx, dy, dz] = face.dir;
          if (world.solid(x + dx, y + dy, z + dz)) continue;

          const tile = dy > 0 ? def.tiles.top : dy < 0 ? def.tiles.bottom : def.tiles.side;
          const uv = tileUV(tile);
          const base = positions.length / 3;

          for (let c = 0; c < 4; c += 1) {
            const corner = face.corners[c];
            positions.push(x + corner[0] - centreX, y + corner[1], z + corner[2] - centreZ);
            normals.push(dx, dy, dz);
            const cu = CORNER_UV[c][0];
            const cv = CORNER_UV[c][1];
            uvs.push(cu === 0 ? uv.u0 : uv.u1, cv === 0 ? uv.v0 : uv.v1);
            const ao = AO_SHADE[aoFor(world, x, y, z, face, corner)];
            const light = FACE_SHADE[f] * ao * tint;
            colors.push(light, light, light);
          }
          if (positions.length / 3 - base === 4) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
    }
  }

  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Every chunk key this world has, so the renderer can build its meshes once. */
export function chunkKeys(world) {
  const keys = [];
  for (let y = 0; y < world.sy; y += CH) {
    for (let z = 0; z < world.sz; z += CH) {
      for (let x = 0; x < world.sx; x += CH) {
        keys.push({ x: Math.floor(x / CH), y: Math.floor(y / CH), z: Math.floor(z / CH) });
      }
    }
  }
  return keys;
}

// ---------------------------------------------------------------------------
// Raycast
// ---------------------------------------------------------------------------

/**
 * March a ray through the grid (Amanatides & Woo) and return the first solid
 * cell it enters: `{ x, y, z, nx, ny, nz }`, or null within `reach`.
 */
export function raycast(world, origin, direction, reach) {
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);
  const stepX = Math.sign(direction.x);
  const stepY = Math.sign(direction.y);
  const stepZ = Math.sign(direction.z);
  const tDeltaX = stepX !== 0 ? Math.abs(1 / direction.x) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / direction.y) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / direction.z) : Infinity;
  const boundX = stepX > 0 ? x + 1 - origin.x : origin.x - x;
  const boundY = stepY > 0 ? y + 1 - origin.y : origin.y - y;
  const boundZ = stepZ > 0 ? z + 1 - origin.z : origin.z - z;
  let tMaxX = stepX !== 0 ? boundX * tDeltaX : Infinity;
  let tMaxY = stepY !== 0 ? boundY * tDeltaY : Infinity;
  let tMaxZ = stepZ !== 0 ? boundZ * tDeltaZ : Infinity;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let travelled = 0;

  for (let guard = 0; guard < 256; guard += 1) {
    if (x >= 0 && y >= 0 && z >= 0 && x < world.sx && y < world.sy && z < world.sz && SOLID[world.get(x, y, z)]) {
      return { x, y, z, nx, ny, nz, distance: travelled };
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      travelled = tMaxX;
      tMaxX += tDeltaX;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      travelled = tMaxY;
      tMaxY += tDeltaY;
      nx = 0;
      ny = -stepY;
      nz = 0;
    } else {
      z += stepZ;
      travelled = tMaxZ;
      tMaxZ += tDeltaZ;
      nx = 0;
      ny = 0;
      nz = -stepZ;
    }
    if (travelled > reach) return null;
    if (y < -2 || y > world.sy + 2) return null;
  }
  return null;
}

/**
 * Build one small drifting isle: a round pad that tapers to a point underneath,
 * so it reads as a shard of the same rock the main island is made of.
 */
export function buildPlatformGrid(random) {
  const size = 11;
  const centre = 5;
  const world = new VoxelWorld(size, 9, size, centre, centre);
  // Widest at the rim of the top, narrowing to a keel below.
  const radiusAt = { 6: 4.2, 5: 4.0, 4: 3.5, 3: 2.6, 2: 1.5, 1: 0.7 };
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - centre, z - centre);
      for (let y = 1; y <= 6; y += 1) {
        if (d > radiusAt[y]) continue;
        let id = STONE;
        if (y === 6) id = d > 3.4 ? DRIFT : SOD;
        else if (y === 5 && d > 3.2) id = SOIL;
        else if (y <= 3) id = ANCHOR;
        else if (random() < 0.08) id = ORE;
        world.set(x, y, z, id);
      }
    }
  }
  return world;
}
