// Development screenshot driver: opens each staged scene in the installed
// Chrome, waits for window.__shotReady and saves a JPEG. Run from the repo:
//   node tools/shoot.mjs http://localhost:8123 20261128
// It is a build tool, not part of the game; game/ never loads it.

import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Install it with `npm i puppeteer-core` here, or point PUPPETEER_CORE at an install.
const puppeteer = require(process.env.PUPPETEER_CORE ?? 'puppeteer-core');

const base = process.argv[2] ?? 'http://localhost:8123';
const seed = process.argv[3] ?? '20261128';
const outDir = process.argv[4] ?? 'screenshots';
const only = process.argv[5] ?? '';

const SCENES = [
  { name: '1-title.jpg', shot: 'title', full: true },
  { name: '2-play.jpg', shot: 'play' },
  { name: '3-sunstone-isle.jpg', shot: 'platform' },
  { name: '4-beacon-lit.jpg', shot: 'win' },
];

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--no-sandbox',
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error' || msg.type() === 'warning') errors.push(`[${msg.type()}] ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));
page.on('requestfailed', (req) => errors.push(`[requestfailed] ${req.url()} ${req.failure()?.errorText}`));
page.on('request', (req) => {
  const url = req.url();
  if (!url.startsWith(base) && !url.startsWith('data:')) errors.push(`[network] ${url}`);
});

for (const scene of SCENES) {
  if (only && !scene.name.includes(only)) continue;
  const url = `${base}/index.html?shot=${scene.shot}&seed=${seed}`;
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  try {
    await page.waitForFunction('window.__shotReady === true', { timeout: 20000 });
  } catch {
    errors.push(`[timeout] ${scene.shot} never signalled __shotReady`);
  }
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: `${outDir}/${scene.name}`, type: 'jpeg', quality: 92 });
  const info = await page.evaluate(() => ({ ready: window.__shotReady, canvas: [document.getElementById('view').width, document.getElementById('view').height] }));
  console.log(`${scene.name}: ${JSON.stringify(info)}`);
}

console.log(errors.length ? `ISSUES:\n${errors.join('\n')}` : 'no console or network issues');
await browser.close();
