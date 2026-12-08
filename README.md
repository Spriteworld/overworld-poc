## Intro

A POC recreation of Gen3 Pokemon overworld and battle mechanics using Phaser 3 and Vue 3. Things change frequently — it's a POC.

- **Worlds:** each region is a self-contained world under `worlds/`, each its own repo checked out as a git submodule
  (clone with `--recurse-submodules`; see [docs/worlds.md](docs/worlds.md) and [docs/world-repos.md](docs/world-repos.md)). Kanto
  is the playable world.
- **Battles** run on [`../battle-pr`](../battle-pr) (`@spriteworld/battle`). Each world's `gameDef.js` picks its game
  (which sets the battle generation) and lists its battle features: ability versions, modern status rules, later weather rules and the rest
  ([docs/gameDef.md](docs/gameDef.md), [docs/BattleWiring.md](docs/BattleWiring.md)).
- **Overworld:** Tiled maps, scriptable events, overworld weather and lighting effects, day/night, multiplayer.

> For fun. PRs and contributions welcome. Discord: tZeFkKK3bA

## Getting Started

```bash
npm install        # installs deps — requires ../data and ../battle-pr sibling dirs
npm run dev        # dev server at http://localhost:8085
npm run build      # production build → dist/
npx jest           # run tests
npm run test:e2e   # Playwright browser tests: walking, interactions, battles (docs/E2E.md)
npm run server     # multiplayer relay on 127.0.0.1:8087 (.env.local)
npm run start      # dev server and relay together
npm run maps -- <world>  # rebuild a world's maps from its Tiled masters (docs/editing-maps.md)
npm run shots:ui   # screenshot every UI screen (docs/Screenshots.md)
npm run gifs:fx    # re-record the weather effect GIFs (docs/Weather.md)
```

The game connects to the relay at `/ws/` on its own origin (`wss://` over https). nginx passes `/ws/` through to
the relay in production, and `npm run dev` does the same (`server.proxy` in vite.config.js), so the relay's port is
never opened to browsers. `VITE_MULTIPLAYER_URL` points the client somewhere else.

On the dev host the relay runs under supervisord as `char-sw-relay` (`/etc/supervisor/conf.d/char-sw-relay.conf`, copied from `server/supervisor.conf.example`;
log in `/srv/www/linky/logs/char-sw-relay.log`). It starts at boot and restarts if it exits. After changing
`server/` or `.env.local`, run `sudo supervisorctl restart char-sw-relay`.

## Directory Structure

```
src/
├── battle/        # Game ↔ battle engine glue: toBattleConfig, applyBattleResult
├── components/    # Vue components (mobile controls, debug panels)
├── data/          # Game config, game def, debug flags, game state, items, dex
├── maps/          # Random test maps (random/) and the merged-world build
├── multiplayer/   # Relay client, remote players, room sync
├── objects/       # Game objects — characters, items, menus, party, interactable plugins, weather FX, GameMap
├── scenes/        # Phaser scenes — maps, misc (Preload, OverworldUI, TimeOverlay)
├── scriptrunner/  # Script commands for Tiled-authored events (docs/scriptables.md)
├── store/         # Vuex store (save data, options)
├── utilities/     # EventBus, audio, input, prompts, tile helpers
└── worlds/        # World registry
worlds/            # Submodules, one repo each (docs/world-repos.md); manifest.js is this repo's
├── _base/         # Shared assets: tilesets, sprites, battle scene art, UI, fonts, sounds
├── _mapbuild/     # Map pipeline: update_maps.py rebuilds a world's maps from its masters
└── <world>/       # One world: index.js, gameDef.js, flags, items, maps (generated) and master/ (Tiled sources)
server/            # Multiplayer relay
e2e/, shots/       # Playwright tests and screenshot specs
```

Two sibling packages are required:
- `../data` (`@spriteworld/pokemon-data`) — Pokédex, moves, abilities, items, battle rules
- `../battle-pr` (`@spriteworld/battle`) — battle engine, battle scene and the shared party / summary screens

The world editor (`../worldeditor`) edits `worlds/` in the browser or as a desktop app: see
[docs/world-editor.md](docs/world-editor.md).

## Building a Map

Maps are Tiled JSON files. A world's playable maps are generated from its master maps
(`worlds/<world>/master/maps/`): edit the masters, then run `npm run maps -- <world>` (see
[docs/editing-maps.md](docs/editing-maps.md) and [docs/master-maps.md](docs/master-maps.md)). Required layers
(bottom to top):

| Layer | Purpose |
|-------|---------|
| `floor` | Walkable base layer |
| `ground` | Furniture, buildings, signs |
| `top` | Renders in front of characters (tree tops, roofs) |
| `sky` | Background sky layer |

Additional layers can be inserted between these as needed.

### Interactions Object Layer

Every dynamic object goes on an object layer named `interactions`. Object type definitions (used by both Phaser and Tiled) are in `worlds/_base/tileset/objecttypes.json`.

| Type | Description |
|------|-------------|
| `playerSpawn` | Player starting position |
| `npc` | NPC/trainer — facing direction, movement config |
| `pkmn` | Overworld Pokémon sprite |
| `sign` | Readable sign — `text` property |
| `warp` | Teleport to another map or position |
| `layerTransition` | Move player between render layers |
| `encounters` | Wild Pokémon zone (rectangle or polygon) |
| `slidetile` | Ice slide tile |
| `spintile` | Spin tile |
| `ledge` | Jumpable ledge |
| `cuttree` | Requires Cut HM |
| `strengthboulder` | Requires Strength HM |
| `item` | Collectible item |
| `light` | Lighting overlay zone |

See `worlds/_base/tileset/objecttypes.json` for the full property list for each type, and
[docs/scriptables.md](docs/scriptables.md) for scripted events.

## Architecture

See [docs/Architecture.md](docs/Architecture.md) for a full breakdown of the two-layer Vue/Phaser system, scene hierarchy, interactable plugin system, and battle integration.

More docs: [worlds](docs/worlds.md), [world repos (submodules)](docs/world-repos.md), [game definitions](docs/gameDef.md), [battle wiring](docs/BattleWiring.md),
[overworld weather](docs/Weather.md), [audio](docs/Audio.md), [menus and themes](docs/MenuThemes.md),
[browser tests](docs/E2E.md).

## Events

See [docs/Events.md](docs/Events.md) for all EventBus and game.events signals.

## UI screenshots

`npm run shots:ui` screenshots every UI screen in every window theme and UI scale, with a gallery page: see [docs/Screenshots.md](docs/Screenshots.md).

## Controls

Keyboard, gamepad (d-pad or left stick, A / B / Start / Select) and the on-screen controls: see [docs/Controls.md](docs/Controls.md).
