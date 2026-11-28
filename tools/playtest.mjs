// Development playtest: drives the real game in Chrome and asserts the core
// loop works -- walking, mining, placing, leaning, collecting, winning and
// capsizing. Run from the repo:
//   node tools/playtest.mjs http://localhost:8123 20261128
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_CORE ?? 'puppeteer-core');

const base = process.argv[2] ?? 'http://localhost:8123';
const seed = process.argv[3] ?? '20261128';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
page.on('console', (msg) => {
  if (msg.type() === 'error' && !msg.text().includes('404')) errors.push(msg.text());
});

await page.goto(`${base}/index.html?seed=${seed}`, { waitUntil: 'load' });
await page.waitForFunction('window.__tilt && window.__tilt.mode === "title"', { timeout: 20000 });

const state = () =>
  page.evaluate(() => {
    const t = window.__tilt;
    return {
      mode: t.mode,
      player: { x: t.run.player.x, y: t.run.player.y, z: t.run.player.z, onGround: t.run.player.onGround },
      lean: t.run.balance.leanX,
      amount: t.run.balance.amount,
      stones: t.run.stones,
      inventory: { ...t.run.inventory },
      selected: t.run.selected,
      titleHidden: document.getElementById('title').hidden,
      endHidden: document.getElementById('over').hidden,
      endTitle: document.getElementById('overTitle').textContent,
    };
  });

// 1. Start.
await page.click('#begin');
await new Promise((r) => setTimeout(r, 400));
let s = await state();
check('begins on the island', s.mode === 'play' && s.titleHidden, `mode=${s.mode} y=${s.player.y.toFixed(2)}`);
check('spawns on solid ground', s.player.y > 5, `y=${s.player.y.toFixed(2)}`);

// 2. Walk forward.
const before = s.player;
await page.keyboard.down('KeyW');
await new Promise((r) => setTimeout(r, 900));
await page.keyboard.up('KeyW');
s = await state();
const moved = Math.hypot(s.player.x - before.x, s.player.z - before.z);
check('walking moves the player', moved > 1.5, `moved ${moved.toFixed(2)} blocks`);

// 3. Mine the block under the crosshair.
await page.evaluate(() => {
  const t = window.__tilt;
  t.run.player.pitch = -1.2;
  t.run.player.yaw = 0;
  t.run.player.onGround = true;
});
await new Promise((r) => setTimeout(r, 120));
const stoneBefore = (await state()).inventory[3];
await page.mouse.move(640, 360);
await page.mouse.down();
await new Promise((r) => setTimeout(r, 500));
await page.mouse.up();
s = await state();
check('mining adds blocks', s.inventory[3] > stoneBefore, `stone ${stoneBefore} -> ${s.inventory[3]}`);

// 4. Place a block.
await page.evaluate(() => {
  window.__tilt.run.selected = 0;
  window.__tilt.run.player.pitch = -0.55;
});
const stoneNow = s.inventory[3];
await page.mouse.down({ button: 'right' });
await new Promise((r) => setTimeout(r, 400));
await page.mouse.up({ button: 'right' });
s = await state();
check('placing spends blocks', s.inventory[3] < stoneNow, `stone ${stoneNow} -> ${s.inventory[3]}`);

// 5. The twist: adding weight far from the centre leans the island.
const lean0 = s.amount;
const lean1 = await page.evaluate(() => {
  const t = window.__tilt;
  const w = t.run.world;
  const cx = 36;
  const cz = 36;
  for (let i = 0; i < 8; i += 1) {
    const x = cx + 20 + (i % 2);
    const z = cz + Math.round(i / 2) - 3;
    const was = w.get(x, 15, z);
    w.set(x, 15, z, 4);
    t.run.balance.adjust(x, 15, z, was, 4);
  }
  return new Promise((resolve) => setTimeout(() => resolve(t.run.balance.amount), 900));
});
s = await state();
check('weight on one side leans the island', lean1 > lean0 + 0.1, `lean ${lean0.toFixed(2)} -> ${lean1.toFixed(2)}`);

// 6. Collect a sunstone by standing next to one.
const pickup = await page.evaluate(() => {
  const t = window.__tilt;
  const stone = t.render.sunstones.find((x) => !x.taken);
  if (!stone) return { ok: false };
  const local = t.render.islandGroup.worldToLocal(stone.world.clone());
  const p = t.run.player;
  p.x = local.x + 36;
  p.z = local.z + 36;
  p.y = local.y - 0.6;
  return { ok: true, stones: t.run.stones };
});
await new Promise((r) => setTimeout(r, 500));
s = await state();
check('sunstones are collected', s.stones > 0, `stones=${s.stones}`);

// 7. The beacon refuses while the island leans, then wins when level.
await page.evaluate(() => {
  const t = window.__tilt;
  const p = t.run.player;
  p.x = t.run.world.beacon.x + 0.5;
  p.z = t.run.world.beacon.z + 0.5;
  p.y = t.run.world.topAt(p.x, p.z) + 1.02;
  t.run.stones = 12;
  const b = t.run.balance;
  b.leanX = 0.3;
  b.leanZ = 0;
  b.torqueX = 0.3 / 0.00035;
  b.torqueZ = 0;
  b.capsizing = 0;
});
await page.keyboard.press('KeyE');
await new Promise((r) => setTimeout(r, 250));
s = await state();
check('leaning beacon refuses to light', s.mode === 'play' && s.endHidden, `mode=${s.mode}`);

await page.evaluate(() => {
  const t = window.__tilt;
  t.run.balance.leanX = 0.02;
  t.run.balance.leanZ = 0.01;
  t.run.balance.torqueX = 0;
  t.run.balance.torqueZ = 0;
  t.run.balance.capsizing = 0;
});
await page.keyboard.press('KeyE');
await new Promise((r) => setTimeout(r, 400));
s = await state();
check('level beacon wins the run', s.mode === 'over' && !s.endHidden && /LEVEL/i.test(s.endTitle), `end="${s.endTitle}"`);

// 8. Capsize loses the run.
await page.click('#again');
await new Promise((r) => setTimeout(r, 500));
await page.evaluate(() => {
  const t = window.__tilt;
  t.run.balance.torqueX = 0.7 / 0.00035;
});
await new Promise((r) => setTimeout(r, 2000));
s = await state();
const capsizing = s.mode === 'capsizing' || s.mode === 'over';
check('too much weight capsizes the island', capsizing, `mode=${s.mode}`);
await new Promise((r) => setTimeout(r, 2600));
s = await state();
check('capsize shows the lose screen', s.mode === 'over' && /CAPSIZE/i.test(s.endTitle), `end="${s.endTitle}"`);

check('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
