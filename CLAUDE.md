# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Proof-of-concept recreation of Gen3 Pokemon overworld and battle mechanics using Phaser 3. Things change frequently — it's a POC. Each region is a world under `worlds/` (kanto is the playable one) plus random test maps. Every world, `worlds/_base` and `worlds/_mapbuild` is a separate repo checked out as a git submodule (`docs/world-repos.md`): commit world changes inside the submodule, and never import across repos with relative paths (use `@Worlds/<id>/...`). Battles run on `../battle` (`src/battle/`, docs/BattleWiring.md).

## Commands

```bash
npm run dev       # Start dev server at http://localhost:8085
npm run build     # Production build (outputs to dist/)
npm run preview   # Preview production build
npx jest          # Run tests: src/, plus each checked-out world's own tests (worlds/<id>/*.test.js; docs/world-repos.md)
npm run test:e2e  # Playwright browser tests (e2e/, docs/E2E.md); Vite on port 8090
npm run gifs:fx   # Re-record the effect GIFs in docs/screenshots/ (docs/Weather.md)
npm run gifs:fx:gpu  # Same, on the real GPU in a visible window; add -- --url=http://<host>:8085 to use a running dev server (Windows on the Linux checkout)
npm run shots:ui  # Screenshot every UI screen × window theme × UI scale into docs/screenshots/ui/ (docs/Screenshots.md)
```

No lint script is configured. Tests use Jest with jest-canvas-mock for canvas support.

## Architecture

**Two-layer system:** Vue 3 (control panel / HUD) + Phaser 3 (game engine), bridged via `EventBus`.

### Vue ↔ Phaser Bridge
- `src/utilities/EventBus.js` — custom pub/sub; all cross-boundary communication goes through here
- `src/components/PhaserGame.vue` — instantiates the Phaser game, listens to EventBus for coordinate/map/state updates
- Key events documented in `docs/Events.md`

### Scene Hierarchy
All playable maps extend `GameMap` (`src/objects/GameMap.js`), which handles tilemap loading, layer management, and plugin initialization. Scenes are registered in `src/data/config.js` and pre-created in `src/scenes/misc/Preload.js`.

```
Preload → [Test | Kanto | HeroHouseF1 | ...] + OverworldUI + TimeOverlay
```

### Interactable Plugin System
`GameMap.initPlugins()` instantiates 22 map plugins, mostly from `src/objects/interactables/`. Each plugin follows the interface:
- `init()` — called on scene create
- `update(time, delta)` — called each frame
- `event()` — sets up event listeners / subscriptions
- `destroy()` — cleans up subscriptions

Interaction objects are defined in Tiled maps on an "interactions" object layer. Types and properties are declared in `worlds/_base/tileset/objecttypes.json`.

### Character Inheritance
```
MovableSprite → Character → Player | NPC | PkmnOverworld
```
All characters use `StateMachine` (`src/objects/StateMachine.js`) for state transitions. Player states: IDLE, MOVE, BIKE, SPIN, SLIDE, JUMP, JUMP_LEDGE.

### Path Aliases (from vite.config.js)
| Alias | Path |
|---|---|
| `@` | `src/` |
| `@Data` | `src/data/` |
| `@Maps` | `src/maps/` |
| `@Objects` | `src/objects/` |
| `@Tileset` | `worlds/_base/tileset/` |
| `@Scenes` | `src/scenes/` |
| `@Utilities` | `src/utilities/` |
| `@Worlds` | `worlds/` |

### Key Config Files
- `src/data/config.js` — Phaser game config (plugins, scenes, renderer settings)
- `src/data/debug.js` — debug flags (console logging, visual overlays, StateMachine logging)
- `src/data/gameFlags.js` — base game-flag defaults (HMs, Pokédex, follower, debug); each world adds its story flags with `registerWorld({ flags })` (`worlds/<id>/flags.js`)

### Map Format
Tiled Editor JSON. Required layers: `sky`, `top`, `ground`, `floor`. Interaction objects go on an "interactions" object layer. World maps are generated from Tiled masters by `python3 worlds/_mapbuild/update_maps.py <world> [stage]` (see `docs/editing-maps.md`). The random test maps in `src/maps/random/` are generated too: edit `src/maps/random/master/` and run `python3 worlds/_mapbuild/update_maps.py kanto extras`.

### Local Dependency
`@spriteworld/data` is a local package at `../data` (sibling directory) — must exist for install to succeed.
`@spriteworld/battle` is a local package at `../battle` (sibling directory) — must exist for install to succeed.
