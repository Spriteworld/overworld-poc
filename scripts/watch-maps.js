import { statSync, existsSync, readdirSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const worlds = resolve(root, 'worlds');
const STAGES = [['', 'outdoor'], ['_inside', 'inside'], ['_dungeons', 'dungeons']];

// One watch per master of every world with a mapbuild.json; each runs
// `worlds/_mapbuild/update_maps.py <world> <stage>`.
const worldWatches = () => readdirSync(worlds).flatMap((world) => {
  const configPath = resolve(worlds, world, 'master/maps/mapbuild.json');
  if (!existsSync(configPath)) return [];
  const { name } = JSON.parse(readFileSync(configPath, 'utf8'));
  return STAGES.map(([suffix, stage]) => ({
    file:  resolve(worlds, world, `master/maps/${name}${suffix}.json`),
    args:  [resolve(worlds, '_mapbuild', 'update_maps.py'), world, stage],
    label: `${name}${suffix}.json`,
  }));
});

// Legacy region outside worlds/, still on its own per-stage scripts.
const legacy = (file, script) => ({
  file:  resolve(root, `src/maps/spriteworld/${file}`),
  args:  [resolve(root, `src/maps/spriteworld/${script}`)],
  label: file,
});

const WATCHES = [
  ...worldWatches(),
  legacy('spriteworld.json',          'update_spriteworld.py'),
  legacy('spriteworld_inside.json',   'update_spriteworld_insides.py'),
  legacy('spriteworld_dungeons.json', 'update_spriteworld_dungeons.py'),
];

const POLL_MS = 2000;
const DEBOUNCE_MS = 500;
const ts = () => new Date().toLocaleTimeString('en-GB');
const log = (...args) => console.log(`[${ts()}]`, ...args);
const logErr = (...args) => console.error(`[${ts()}]`, ...args);

function run(entry) {
  log(`[watch-maps] ${entry.label} changed — running ${entry.args.join(' ')}`);
  const proc = Bun.spawn(['python3', ...entry.args], {
    cwd:    root,
    stdout: 'inherit',
    stderr: 'inherit',
  });
  proc.exited.then(code => {
    if (code !== 0) {
      logErr(`[watch-maps] ${entry.label}: script exited with code ${code}`);
    } else {
      log(`[watch-maps] ${entry.label}: done`);
    }
  });
}

function snap(path) {
  try {
    const s = statSync(path);
    return { mtimeMs: s.mtimeMs, size: s.size, ino: s.ino };
  } catch {
    return null;
  }
}

const active = [];

for (const entry of WATCHES) {
  const s = snap(entry.file);
  if (!s) {
    log(`[watch-maps] skipping ${entry.label} (file not found)`);
    continue;
  }
  active.push({ ...entry, prev: s, timer: null });
  log(`[watch-maps] watching ${entry.label}`);
}

setInterval(() => {
  for (const entry of active) {
    const curr = snap(entry.file);
    if (!curr) continue;
    if (curr.mtimeMs !== entry.prev.mtimeMs || curr.size !== entry.prev.size || curr.ino !== entry.prev.ino) {
      entry.prev = curr;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => run(entry), DEBOUNCE_MS);
    }
  }
}, POLL_MS);

log('[watch-maps] ready — waiting for changes');
