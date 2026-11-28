// Small deterministic random and value-noise helpers. Nothing in the game reads
// Math.random or the clock: a seed plus a step count reproduces every frame,
// which is what keeps two runs of the hand-in byte-identical.

/** mulberry32: a tiny, fast, seedable generator with a 32-bit state. */
export function createRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable 0..1 hash of a lattice point and a salt, for per-block variation. */
export function hash3(x, y, z, salt = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise in 0..1, period-free but deterministic. */
export function value2(x, y, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash3(xi, yi, seed, 1);
  const b = hash3(xi + 1, yi, seed, 1);
  const c = hash3(xi, yi + 1, seed, 1);
  const d = hash3(xi + 1, yi + 1, seed, 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/**
 * Three octaves of value noise: rolling ground, not a checkerboard. Each seed
 * also shifts the lattice, so two seeds are two islands and not one island with
 * its hills nudged.
 */
export function fbm2(x, y, seed = 0) {
  const ox = (seed % 97) * 0.137;
  const oy = (seed % 89) * 0.173;
  const px = x + ox;
  const py = y + oy;
  return value2(px, py, seed) * 0.6 + value2(px * 2.1, py * 2.1, seed + 17) * 0.28 + value2(px * 4.3, py * 4.3, seed + 41) * 0.12;
}

/** A small ordered pick helper, used for scatter decisions. */
export function pick(random, list) {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}
