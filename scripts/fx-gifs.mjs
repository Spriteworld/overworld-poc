// Render animated GIFs of the shader effects into docs/screenshots/.
//
//   npm run gifs:fx                # every clip, software WebGL (headless; any machine)
//   npm run gifs:fx -- water       # only clips whose name contains "water"
//   npm run gifs:fx:gpu            # use the real GPU (opens a Chromium window)
//   npm run gifs:fx:gpu -- water
//   npm run gifs:fx:gpu -- --url=http://myserver:8085
//                                  # record from a dev server that's already
//                                  # running (npm run dev) instead of starting Vite
//
// --url is for a machine that can't run Vite itself, e.g. Windows using a
// checkout whose node_modules was installed on Linux (esbuild and Rollup
// ship per-platform binaries). Then only the browser and the GIF step run
// locally, and Vite stays on the server.
//
// For each clip it starts Vite on a spare port, opens the map in Chromium,
// presses the clip's keys and records frames with the DevTools screencast.
// scripts/frames_to_gif.py then turns the frames into a GIF (needs Python 3
// with Pillow: pip install -r worlds/_mapbuild/requirements.txt).
//
// Software WebGL (the default) runs the game at roughly 5–15 fps, so those
// GIFs are choppy; each frame still keeps its real duration. --gpu drops the
// software renderer and shows a visible window, because headless Chromium
// often falls back to software rendering anyway. Keep the window on screen
// while it records. Frames are capped at MAX_FPS in the GIF to bound file size.
//
// Runs on Linux, macOS and Windows. Playwright's Chromium must be installed
// once per machine: npx playwright install chromium
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'docs/screenshots');
const VIEWPORT = { width: 1000, height: 800 };
const IS_WINDOWS = process.platform === 'win32';
const MAX_FPS = 12;   // GIF frame-rate cap: more frames = much bigger water GIFs

const READY_TIMEOUT_MS = 120000;  // software WebGL boots KantoWorld slowly
const SETTLE_MS = 4000;           // after the map is ready: fade-in, weather ramp-up

/**
 * name:     output file, docs/screenshots/<name>.gif
 * hash:     test.html#<hash>: a test-map id from src/test-map/maps.js, or
 *           scene:<SceneKey> for any scene (the e2e tests use the same hashes)
 * recordMs: how long to record, once the map is ready and has settled
 * keys:     "Key:ms" holds, run in order while recording; "wait:ms" pauses
 * time:     time of day to pin (morning/day/evening/night), default 'day', so
 *           the GIFs don't depend on the clock when the script runs
 */
const CLIPS = [
  { name: 'weather-light-rain', hash: 'weather-light-rain', recordMs: 4000 },
  { name: 'weather-heavy-rain', hash: 'weather-heavy-rain', recordMs: 4500 },
  {
    // Short: the water shader changes nearly every pixel, so each frame is big.
    name: 'waterfx-surf-trail', hash: 'waterfx-compare', recordMs: 6000,
    keys: ['wait:300', 'ArrowUp:2000', 'ArrowRight:800', 'ArrowDown:2000'],
  },
  {
    name: 'kantoworld-rain', hash: 'scene:KantoWorld', recordMs: 5000,
    keys: ['wait:300', 'ArrowDown:1500', 'ArrowRight:1500'],
  },
];

const args = process.argv.slice(2);
const GPU = args.includes('--gpu');
const filter = args.find(a => !a.startsWith('--'));
const BASE_URL = args.find(a => a.startsWith('--url='))?.slice('--url='.length).replace(/\/+$/, '');
const clips = CLIPS.filter(c => !filter || c.name.includes(filter));
if (!clips.length) {
  console.error(`No clip matches "${filter}". Clips: ${CLIPS.map(c => c.name).join(', ')}`);
  process.exit(1);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Python is `python3` on Linux/macOS, usually `py` or `python` on Windows
// (where `python3` may be the Microsoft Store stub, which fails).
function findPython() {
  const candidates = IS_WINDOWS
    ? [['py', ['-3']], ['python', []], ['python3', []]]
    : [['python3', []], ['python', []]];
  for (const [cmd, pre] of candidates) {
    const r = spawnSync(cmd, [...pre, '-c', 'import PIL'], { stdio: 'ignore' });
    if (r.status === 0) return [cmd, pre];
  }
  throw new Error('No Python 3 with Pillow found. Install Python 3, then: pip install -r worlds/_mapbuild/requirements.txt');
}

// Run Vite's own entry with this Node, not through npx: no shell needed on
// Windows, and the PID is Vite's.
// A port nothing else is using, so another dev server can't answer for ours.
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

async function startVite(port) {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const vite = spawn(process.execPath, [viteBin, '--port', String(port), '--strictPort'], {
    cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'],
    detached: !IS_WINDOWS, windowsHide: true,
  });
  let stderr = '';
  vite.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
  for (let i = 0; i < 120; i++) {
    if (vite.exitCode !== null) {
      throw new Error(`Vite exited (code ${vite.exitCode}) before serving on port ${port}:\n${stderr.trim()}\n\n`
        + 'If node_modules was installed on another OS (esbuild/Rollup binaries are per-platform), '
        + 'run `npm run dev` on that machine and pass --url=http://<that-host>:8085 here.');
    }
    try { await fetch(`http://localhost:${port}/`); return vite; } catch { await sleep(500); }
  }
  stopVite(vite);
  throw new Error(`Vite did not start on port ${port}`);
}

function stopVite(vite) {
  try {
    if (IS_WINDOWS) spawnSync('taskkill', ['/pid', String(vite.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-vite.pid);   // the whole process group (Vite + esbuild)
  } catch { /* already gone */ }
}

// Same readiness test as e2e/fixtures.js waitForMap: the map scene is active,
// the player is in GridEngine and input is on.
async function waitForMap(page, clip) {
  const start = Date.now();
  while (Date.now() - start < READY_TIMEOUT_MS) {
    const ready = await page.evaluate(() => {
      const game = window.__sw?.game;
      const key = game?.registry.get('map');
      if (!key) return false;
      const scene = game.scene.getScene(key);
      return !!(scene?.sys.isActive() && scene.gridEngine?.hasCharacter('player')
        && game.registry.get('player_input') !== false);
    }).catch(() => false);
    if (ready) return;
    await page.waitForTimeout(500);
  }
  throw new Error(`${clip.name}: map not ready after ${READY_TIMEOUT_MS / 1000}s`);
}

async function record(browser, clip, url, framesDir) {
  // Scale factor 1 so frames are in CSS pixels, matching the crop, even on a
  // Windows display scaled to 125–200%.
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.warn(`  [${clip.name}] page error: ${e.message}`));
  // Always close the page: one left open keeps running the game and slows
  // every later clip.
  try {
    return await recordPage(page, clip, url, framesDir);
  } finally {
    await page.close().catch(() => {});
  }
}

async function recordPage(page, clip, url, framesDir) {
  await page.goto(url, { timeout: READY_TIMEOUT_MS });
  await waitForMap(page, clip);
  // Same look on every run: pin the time of day (TimeOverlay re-reads it
  // each update) and clear the map-name toast. Waiting it out isn't
  // reliable: under software WebGL game time runs slower than real time.
  await page.evaluate((time) => {
    const game = window.__sw.game;
    game.config.debug.forceTimeOfDay = time;
    game.config.debug.toasts = false;
    const toast = game.scene.getScene('OverworldUI')?.toast;
    if (toast) {
      toast._tween?.stop();
      toast._timer?.remove();
      toast._bg.setAlpha(0);
      toast._text.setAlpha(0);
    }
  }, clip.time ?? 'day');
  await page.waitForTimeout(SETTLE_MS);

  // The game's own canvas: the page may hold other canvases.
  const box = await page.evaluate(() => {
    const r = window.__sw.game.canvas.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const crop = [box.x, box.y,
    Math.min(box.width, VIEWPORT.width - box.x), Math.min(box.height, VIEWPORT.height - box.y)];

  const cdp = await page.context().newCDPSession(page);
  const times = [];
  const t0 = Date.now();
  cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
    const t = Date.now() - t0;
    if (t <= clip.recordMs) {
      fs.writeFileSync(path.join(framesDir, `f${String(times.length).padStart(4, '0')}.png`),
        Buffer.from(data, 'base64'));
      times.push(t);
    }
    try { await cdp.send('Page.screencastFrameAck', { sessionId }); } catch { /* page closed */ }
  });
  await cdp.send('Page.startScreencast', {
    format: 'png', everyNthFrame: 1, maxWidth: VIEWPORT.width, maxHeight: VIEWPORT.height,
  });

  const presses = (async () => {
    for (const step of clip.keys ?? []) {
      const [key, ms] = step.split(':');
      if (key === 'wait') { await page.waitForTimeout(+ms); continue; }
      await page.keyboard.down(key);
      await page.waitForTimeout(+ms);
      await page.keyboard.up(key);
    }
  })();
  await page.waitForTimeout(clip.recordMs);
  await cdp.send('Page.stopScreencast');
  await presses;

  fs.writeFileSync(path.join(framesDir, 'times.json'), JSON.stringify(times));
  return crop;
}

const [python, pythonArgs] = findPython();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-gifs-'));
const browser = await chromium.launch(GPU
  ? { headless: false, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'] }
  : { args: ['--use-gl=swiftshader', '--enable-webgl'] });
console.log(GPU ? 'Rendering on the GPU (keep the Chromium window visible).' : 'Rendering with software WebGL.');
let failed = 0;
try {
  let base = BASE_URL;
  let vite = null;
  if (!base) {
    const port = await freePort();
    vite = await startVite(port);
    base = `http://localhost:${port}`;
  } else {
    console.log(`Using the dev server at ${base}`);
  }
  try {
    for (const clip of clips) {
      console.log(`Recording ${clip.name}…`);
      const framesDir = path.join(tmp, clip.name);
      fs.mkdirSync(framesDir);
      try {
        const crop = await record(browser, clip, `${base}/test.html#${clip.hash}`, framesDir);
        const gif = spawnSync(python, [...pythonArgs,
          path.join(ROOT, 'scripts', 'frames_to_gif.py'), framesDir,
          path.join(OUT_DIR, `${clip.name}.gif`), crop.join(','), '640', String(MAX_FPS),
        ], { stdio: 'inherit' });
        if (gif.status !== 0) failed++;
      } catch (e) {
        console.error(`  ${e.message}`);
        failed++;
      }
    }
  } finally {
    if (vite) stopVite(vite);
  }
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
