import { defineConfig, loadEnv } from 'vite';
import { relative, resolve, sep } from 'path';
import { execFileSync } from 'child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'fs';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';


// Saving a world's Tiled master re-runs the matching stage of the map
// pipeline: worlds/<world>/master/maps/<name>[_inside|_dungeons].json →
// `python3 worlds/_mapbuild/update_maps.py <world> <stage>`, where <name> comes from
// that world's mapbuild.json.
const WORLDS_DIR = resolve(__dirname, 'worlds');

// The worlds are symlinks (worlds/kanto -> ../../worlds/world-kanto). Vite resolves a module to its real path,
// which is outside this project, and a `?url` import (the lazy sprite globs) of a file outside server.fs.allow
// falls through to the static server: the browser gets the raw PNG, not the URL module, and the sprite never
// loads. Allow each world's real directory.
const WORLD_REAL_DIRS = readdirSync(WORLDS_DIR, { withFileTypes: true })
  .filter(d => d.isSymbolicLink() || d.isDirectory())
  .map(d => { try { return realpathSync(resolve(WORLDS_DIR, d.name)); } catch { return null; } })
  .filter(Boolean);
const STAGE_SUFFIXES = [['', 'outdoor'], ['_inside', 'inside'], ['_dungeons', 'dungeons']];

function worldMapStage(file) {
  const rel = relative(WORLDS_DIR, file).split(sep);
  if (rel.length !== 4 || rel[1] !== 'master' || rel[2] !== 'maps' || !rel[3].endsWith('.json')) return null;
  const configPath = resolve(WORLDS_DIR, rel[0], 'master/maps/mapbuild.json');
  if (!existsSync(configPath)) return null;
  const { name } = JSON.parse(readFileSync(configPath, 'utf8'));
  const stem = rel[3].slice(0, -'.json'.length);
  const match = STAGE_SUFFIXES.find(([suffix]) => stem === name + suffix);
  return match ? { world: rel[0], stage: match[1] } : null;
}

// Saving a master in a world's `extras.masters` folder (the test maps in
// src/maps/random/master/) re-runs that world's extras stage.
function extrasStage(file) {
  for (const world of readdirSync(WORLDS_DIR)) {
    const configPath = resolve(WORLDS_DIR, world, 'master/maps/mapbuild.json');
    if (!existsSync(configPath)) continue;
    const { extras } = JSON.parse(readFileSync(configPath, 'utf8'));
    if (extras && file.endsWith('.json') && resolve(file, '..') === resolve(__dirname, extras.masters)) {
      return { world, stage: 'extras' };
    }
  }
  return null;
}

// Legacy region outside worlds/, still on its own per-stage scripts.
const LEGACY_MAP_REBUILDS = [
  ['spriteworld/spriteworld.json', 'spriteworld/update_spriteworld.py'],
  ['spriteworld/spriteworld_inside.json', 'spriteworld/update_spriteworld_insides.py'],
  ['spriteworld/spriteworld_dungeons.json', 'spriteworld/update_spriteworld_dungeons.py'],
];

function mapRebuildPlugin() {
  return {
    name: 'map-rebuild',
    handleHotUpdate({ file, server }) {
      const log = server.config.logger;
      let label, args;
      const target = worldMapStage(file) ?? extrasStage(file);
      if (target) {
        label = `${target.world} ${target.stage}`;
        args = [resolve(WORLDS_DIR, '_mapbuild', 'update_maps.py'), target.world, target.stage];
      } else {
        const legacy = LEGACY_MAP_REBUILDS.find(([mapFile]) => file === resolve(__dirname, 'src/maps', mapFile));
        if (!legacy) return;
        label = legacy[0];
        args = [resolve(__dirname, 'src/maps', legacy[1])];
      }
      log.info(`[map-rebuild] ${relative(__dirname, file)} changed — rebuilding ${label}`);
      try {
        execFileSync('python3', args, { cwd: __dirname, stdio: 'inherit' });
        log.info(`[map-rebuild] ${label}: done`);
      } catch (e) {
        log.error(`[map-rebuild] ${label}: script failed (exit ${e.status})`);
      }
    },
  };
}

function phaserHmrPlugin() {
  return {
    name: 'phaser-hmr-full-reload',
    handleHotUpdate({ file, server }) {
      if (
        file.includes('/scenes/') ||
        file.includes('/objects/') ||
        file.includes('/worlds/') ||
        file.includes('/data/config') ||
        file.includes('@spriteworld')
      ) {
        server.ws.send({ type: 'full-reload' });
        return [];
      }
    },
  };
}

// The multiplayer relay's port (server/index.js, .env.local). The client connects to /ws/ on the page's origin;
// in production nginx passes that through, and here the dev server does.
function relayPort(mode) {
  return loadEnv(mode, __dirname, 'VITE_MULTIPLAYER_').VITE_MULTIPLAYER_PORT || '2567';
}

export default defineConfig(({ mode }) => ({
  plugins: [
    tailwindcss(),
    vue(),
    mapRebuildPlugin(),
    phaserHmrPlugin(),
  ],
  resolve: {
    dedupe: ['phaser'],
    alias: {
      // Force every `import 'phaser'` to the root copy. Without this, the
      // nested copy at @spriteworld/battle/node_modules/phaser gets bundled
      // alongside the root one — esbuild emits Frame2/Text2 class duplicates
      // and Text instances created by one copy crash inside Frame methods
      // from the other (null `frame.data.drawImage`).
      phaser: resolve(__dirname, 'node_modules/phaser'),
      // worlds/* are symlinks to ../worlds/<repo>; vite resolves them to their real path, where no
      // node_modules sits above, so bare imports from a world must be pointed at ours.
      '@spriteworld/data': resolve(__dirname, 'node_modules/@spriteworld/data'),
      '@': resolve(__dirname, 'src'),
      '@Data': resolve(__dirname, 'src/data/'),
      '@Maps': resolve(__dirname, 'src/maps/'),
      '@Objects': resolve(__dirname, 'src/objects/'),
      '@Tileset': resolve(__dirname, 'worlds/_base/tileset/'),
      '@Scenes': resolve(__dirname, 'src/scenes/'),
      '@Utilities': resolve(__dirname, 'src/utilities/'),
      '@Worlds': resolve(__dirname, 'worlds/'),
    }
  },
  appType: 'mpa',
  server: {
    host: '0.0.0.0',
    port: 8085,
    allowedHosts: true,
    fs: {
      allow: [__dirname, ...WORLD_REAL_DIRS],
    },
    watch: {
      ignored: ['!**/src/**', '!**/worlds/**'],
    },
    proxy: {
      '/ws/': {
        target: `ws://127.0.0.1:${relayPort(mode)}`,
        ws: true,
        rewrite: (path) => path.replace(/^\/ws/, ''),
      },
    },
  },
  define: {
    'process.env': {}
  },
  build: {
    assetsInlineLimit: 0,
    minify: true,
    rollupOptions: {
      input: {
        main:         resolve(__dirname, 'index.html'),
        test:         resolve(__dirname, 'test.html'),
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      }
    }
  },

  clearScreen: false,
}));
