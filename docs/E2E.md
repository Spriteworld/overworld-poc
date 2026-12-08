# Browser tests (Playwright)

`e2e/*.spec.js` play the game in headless Chromium: they walk the player around real maps, press Z on things, fight
battles through the real `BattleScenePR`, and check what ends up in the save (Vuex store).

```bash
npm run test:e2e                         # all specs; Vite is started on port 8090 (8085 stays free for npm run dev)
npx playwright test e2e/battles.spec.js  # one file
npx playwright test -g "cut tree"        # by test name
E2E_WORKERS=1 npm run test:e2e           # fewer workers on a slow machine (default 3)
```

`@playwright/test` is pinned to 1.64.1, so its Chromium build matches the one installed in `~/.cache/ms-playwright`.
After changing that version, run `npx playwright install chromium`.
A failed test keeps its trace in `test-results/`, which `npx playwright show-trace <zip>` opens.

The web server runs with `VITE_ASSETS_URL=/` (`playwright.config.js`), so assets come from the test server itself
rather than the asset host in `.env`.

Don't start two `npx playwright test` runs at once. They share `test-results/`, so they delete each other's traces and
fail with `ENOENT` or "Execution context was destroyed". Workers inside one run are fine.

## How the tests reach the game

The tests run on `test.html`, the map test harness (`src/test-main.js`, `src/test-map/TestMapPage.vue`), and not on the
real title screen:

| Hook | Where | What it gives |
|---|---|---|
| `window.__sw = { store, game, getGameDef, setGameDef }` | `src/test-main.js`; `game` is set by `src/PhaserGame.vue` on mount | The Vuex store, the Phaser game and the game definition. Only `test.html` creates it, so the real game has no hook |
| `test.html#<scenario>` | `TestMapPage` `findMap` | A scenario id from `src/test-map/maps.js` (`Test`, `effect-zones`, `darkness-test`, …) with its flags and state |
| `test.html#scene:<SceneKey>` | `TestMapPage` | Any registered map scene with no scenario (`scene:KantoPokeMart`) |
| `player-move-disable` / `player-move-enable` | `TestMapPage` → the player | Movement locks during text and menus, as `App.vue` does in the real game |

`launch()` sets the text speed to instant, so text never typewrites.

## Fixtures (`e2e/fixtures.js`)

| Fixture | Use |
|---|---|
| `test` | Playwright's `test` with an `errors` fixture: any page error (`pageerror`) fails the test. Add `errors` to a test's arguments to use it |
| `launch(page, hash, {party, bag, flags, money, gameDef})` | Open a scenario or `scene:Key`, wait for the map and set up the save. It also starts the event recorder |
| `recordEvents`, `events(page, name)`, `clearEvents`, `waitForEvent(page, name)`, `texts` | Every `game.events.emit` is recorded into `window.__swEvents` as `{name, arg}`, with `arg` reduced to plain data |
| `player`, `teleport(x, y)`, `face(dir)`, `step(dir)`, `standFacing(x, y)`, `waitIdle`, `isFree(x, y)` | Move the player. `step` taps the arrow key until a move starts, then waits for idle. It counts jumps, spins and slides as moves |
| `press(page, key)`, `textboxOpen`, `closeText`, `inputOn` | Keys and the textbox. `closeText` presses Z until the box closes. It waits out the textbox's 500ms close delay so no extra Z gets through |
| `findObjects(page, type)`, `tilesWith(page, prop)` | Map objects (`x`, `y` in tiles; tile objects are anchored at their bottom) and tile properties of the running map |
| `setParty`, `fullParty(lead)`, `STRONG` (L100 Mewtwo), `setFlags`, `storeState` | Save state in and out |
| `battleStatus`, `waitForBattleInput`, `playBattle(page, {choose, send})`, `fightFirstMove`, `waitBackOnMap` | Battles. `playBattle` presses keys until the battle ends. `choose(status)` returns the keys to press at each input screen, and `send(key)` presses each one (the keyboard by default). The default, `fightFirstMove`, presses Up+Left then Z on the command menu, because the menu (FIGHT BAG / POKéMON RUN, no wrap) remembers its cursor between battles, so a bare Z can open the bag |
| `trackPlayer`, `trail` | Record the player's states and tiles every frame (spins, slides and ledge jumps happen between polls) |
| `installGamepad`, `padPress(page, button, holdMs)`, `padStick(page, x, y)`, `padKeys(page)`, `PAD` | A virtual gamepad (see "Gamepad" below). `padKeys` turns the arrow, `z` and `x` key names into pad presses, so it can be `playBattle`'s `send` |

## Specs

| File | Covers |
|---|---|
| `interactions.spec.js` | Press-Z interactions: sign, PC, nothing, NPC (faces the player, talked-to flag), overworld Pokémon, item ball (bag, collected, gone), cut tree (with and without CUT), strength boulder, interact trigger (mart counter → shop). Debug plugin: click-to-move (off by default, on with `debug.clickToMove`), `debug.noTrainerSight` |
| `movement.spec.js` | Warp, ledge jump (one way), spin tiles, ice, grass rustle, lights, player spawn, layer transitions (Skyland's bridge, both ways), every weather/effect zone, zone weather and zone music cross-fades, placeables (Vermilion Gym lasers) |
| `save.spec.js` | Continuing a save from the title screen: a map entered with a warp variant (Oak's lab, `oak_gives_mon`) comes back with it. Test mode never writes saves, so the test writes the slot itself |
| `ui.spec.js` | The YES/NO choice prompt sits just above the right end of the textbox at UI scale 0.8, 1 and 1.5, follows a scale change or window resize while it is open, has as much space below its text as above and its cursor centred on the label beside it (both measured on a screenshot), and stays on screen at 1.5 on a 480×360 window |
| `battles.spec.js` | Wild battle, catch into the box with a full party, white-out, level-up evolution, trainer (sight → intro → battle → prize money → defeated flag → post-defeat text), the Old Man tutorial, nuzlocke zones, overworld encounters (walk into a visible wild Pokémon → battle → it is removed) |
| `gamepad.spec.js` | The game on a virtual pad alone: d-pad and stick walking, Start / B on the pause menu (the player stays put), Select uses the registered item, a wild battle walked into with the stick and won on the pad (the overworld doesn't react to the battle's presses), and the title screen's menus after F1. See [Controls.md](Controls.md) |

## Gamepad

Headless Chromium has no gamepads. `installGamepad(page)`, called before `launch`, replaces
`navigator.getGamepads` with one connected standard-mapping pad (17 buttons, 4 axes) and exposes
`window.__swPad.button(index, down)` and `window.__swPad.stick(x, y)`. Phaser's gamepad plugin polls `getGamepads`
every frame, so setting a button there is what a real pad does: the pad goes through the same plugin, InputManager
and battle InputController code.

- The pad's `timestamp` must be `performance.now()` on every change. Phaser skips a pad whose last input is older
  than its own Gamepad object, and every scene builds a new one, so a timestamp that counts from 0 makes buttons
  silently do nothing.
- `padPress` holds a button for 80 ms, about five frames, so a scene that polls (`JustDown`) or listens (`'down'`)
  sees it.
- A stick lean stays until `padStick(page, 0, 0)`.
- A scene created while a pad button is held gets a `'down'` on its first frame. Let go before a scene change.

## UI screenshots

`npm run shots:ui` uses these fixtures to screenshot every UI screen in every window theme and UI scale. It has its
own config (`playwright.shots.config.js`, folder `shots/`) and is not part of `npm run test:e2e`. See
[Screenshots.md](Screenshots.md).

## Known failing

`every Kanto item ball names a registered item` is marked `test.fail()`. The Kanto maps place item balls for items
that `resolveItemId` does not know: the TMs, berries, held items and valuables. Picking one up does nothing. When
the items are registered, the test reports "unexpectedly passed"; then remove the `test.fail()`.

## Game bugs these tests found

- After the pause menu was closed with Z or X, the next Enter did not open it. Enter is bound to both CONFIRM and
  MENU, so OverworldUI's CONFIRM/CANCEL handlers set `_suppressMenuOpen` to stop the same press reopening the menu.
  A Z or X press has no MENU, so the flag stayed set and swallowed the next Enter. The flag now holds the frame it
  was set on and only suppresses MENU in that frame. Found by the UI screenshots ([Screenshots.md](Screenshots.md)).

- A trainer never saw a player who walked into its line of sight. `Character.canSeeCharacter` cached its result per
  `GameMap._tileSeq`, which bumps when a step *starts*, but the player's sight rect only moves when the step *ends*.
  The cache key now includes the target's rect (`Character.sight.test.js`).
- After a layer transition the player could not walk on the new layer. `MovableSprite.canMove` checked the spawn
  layer (`config['char-layer']`); it now checks the live layer, or the layer a transition on the target tile leads
  to, as GridEngine does (`MovableSprite.canMove.test.js`).
- `interactables/player.js` registered each `layerTransition` object one way only, and reversed it if the player
  started on its `to` layer. It now registers each object exactly as written: one object is one direction, and a
  two-way crossing is a pair of objects (Skyland's bridge). The Test map's stairs and bridge only have one direction
  of each (`mountains->ground`, `bridge->mountains`), so they cannot be climbed yet.

## Writing a test

- Use a map's own objects (`findObjects`) rather than hard-coded tiles, so a map edit doesn't break the test.
  The `Test` map is the exception: it is a fixture map (`src/maps/random/master/test.json`).
- Wait for a state (`expect.poll`, `waitForEvent`) rather than a fixed time.
- Listen before emitting: at instant text speed, `textbox-ready` fires inside the `textbox-changedata` emit.
- A check that only reads a page variable can be done with `page.evaluate`, but a test should drive the game with keys,
  as a player would.
