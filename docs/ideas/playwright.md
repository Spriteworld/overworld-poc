# Playwright E2E Testing

> **Status (2026-12-07):** implemented, in a different shape — see [docs/E2E.md](../E2E.md); this page is the
> original plan. There is no `src/test-bridge.js`: `src/test-main.js` sets `window.__sw` (store, game, gameDef) on
> `test.html`. Specs are `e2e/*.spec.js` with shared helpers in `e2e/fixtures.js` (no `e2e/specs/` or
> `e2e/helpers/`), and `npm run test:e2e` starts Vite on port 8090.

The game has 12 Jest unit tests that mock Phaser, but no E2E tests that exercise the real game in a browser. Phaser renders to canvas, so we need a test bridge that exposes game state for Playwright assertions. The existing test harness (`test.html` + `TestMapPage.vue` + `maps.js`) already supports launching specific scenes with preconfigured flags, debug settings, and player positions — we can leverage that directly.

## Test Bridge — `src/test-bridge.js`

Exports `initTestBridge(game)`. When `isTestMode()` is true, attaches `window.__SPRITEWORLD__` with:
- `game`, `scene` (updated on each `current-scene-ready`)
- `getPlayerPosition()` — from `gridEngine.getPosition('player')`
- `getPlayerState()` — from player's `stateMachine.currentState.name`
- `getSceneName()` — from `scene.sys.settings.key`
- `getGameFlags()` — from `store.state.game.gameFlags`
- `isPlayerInputEnabled()` — from `scene.registry.get('player_input')`
- `eventBus` — the EventBus instance

Uses: `src/data/testMode.js` (`isTestMode`), `src/utilities/EventBus.js`

## Wire Bridge — `src/PhaserGame.vue`

One-line addition in `mounted()`, after EventBus listeners:
```js
import { initTestBridge } from './test-bridge.js';
// at end of mounted():
initTestBridge(this.game);
```

The bridge self-gates behind `isTestMode()` — no conditional at the call site.

## Playwright Config — `playwright.config.js`

- `webServer`: `npm run dev` on port 8085, `reuseExistingServer: true`
- `baseURL`: `http://localhost:8085`
- `viewport`: `{ width: 1920, height: 1024 }`
- `timeout`: 30s (asset preloading is slow)
- `testDir`: `./e2e/specs`
- Single Chromium project

## Test Helpers — `e2e/helpers/game-helpers.js`

| Helper | Purpose |
|---|---|
| `launchScene(page, sceneId)` | Navigate to `test.html#${sceneId}`, wait for `__SPRITEWORLD__.scene` |
| `waitForSceneReady(page, name?)` | Wait until scene is loaded (optionally a specific scene) |
| `getPlayerPosition(page)` | Returns `{ x, y, charLayer }` |
| `getSceneName(page)` | Returns current scene key |
| `getGameFlag(page, flag)` | Returns a specific game flag |
| `movePlayer(page, direction, tiles)` | Press arrow key, wait for position change per tile |
| `waitForPlayerIdle(page)` | Wait for player state machine to be `idle` |
| `pressConfirm(page)` | Press Z (action key) |

Key detail: `launchScene` clicks the canvas after load to ensure Phaser has keyboard focus.

## Example Test Specs

**`e2e/specs/spawn.spec.js`** — Player spawns at correct position on Base map and at a custom position on `time-grid` scenario.

**`e2e/specs/movement.spec.js`** — Player moves down 1 tile, moves right 3 tiles, position updates correctly.

**`e2e/specs/warp.spec.js`** — On KantoHeroHouseF1, walk to the door warp, verify scene changes to KantoPalletTown.

## Package Changes

Install `@playwright/test` as devDependency, then `npx playwright install chromium`.

Scripts:
```json
"test:e2e": "npx playwright test",
"test:e2e:headed": "npx playwright test --headed",
"test:e2e:ui": "npx playwright test --ui"
```

## Files Summary

Create:
- `src/test-bridge.js`
- `playwright.config.js`
- `e2e/helpers/game-helpers.js`
- `e2e/specs/spawn.spec.js`
- `e2e/specs/movement.spec.js`
- `e2e/specs/warp.spec.js`

Modify:
- `src/PhaserGame.vue` — import + call `initTestBridge(this.game)` in `mounted()`
- `package.json` — add scripts + devDependency
- `.gitignore` — add `test-results/` and `playwright-report/`
