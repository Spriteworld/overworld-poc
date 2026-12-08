# Architecture

## Two-Layer System

The game runs two parallel rendering layers:

- **Vue 3** — control panel / HUD (coordinate readout, debug overlays)
- **Phaser 3** — game engine (map rendering, characters, physics, battle, pause menu)

Communication between them goes through `src/utilities/EventBus.js`, a shared Phaser EventEmitter instance.

```
Vue (App.vue / PhaserGame.vue)
        ↕  EventBus
Phaser Game (src/data/config.js)
```

## Scene Hierarchy

```
Preload
  └─ adds every scene, loads shared sheets (UI, type icons, gen3 tilesets, trainers)
       ↓
NintendoLogo → CopyrightScene → TitleScreen          ← intro; skipped by VITE_LOAD_MAP / VITE_LOAD_SLOT / test harness
       ↓                                               (VITE_SKIP_INTRO goes straight to the title menu)
Map Scene (e.g. KantoHeroHouseF2, KantoWorld, Test…)  ← sleeps during battle
  + OverworldUI                                       ← always running; owns transition overlay + pause menu
  + TimeOverlay                                       ← optional (debug.time), day/night cycle
  + BattleScene (battle-pr, key 'BattleScenePR')     ← launched per battle, stopped when done
  + EvolutionScene (battle-pr, key 'EvolutionScene') ← after a battle or an overworld item evolution
```

`src/data/config.js` lists only `Preload` and battle-pr's `BattleScene` and `EvolutionScene`. `Preload`
(`src/scenes/misc/Preload.js`) adds the rest: the scenes in `src/scenes/index.js` (OverworldUI, TimeOverlay, the intro
scenes and the test maps) and every loaded world's map scenes (`WORLD_SCENES`, `src/worlds/registry.js`; see
[worlds.md](worlds.md)).

All playable maps extend `GameMap` (`src/objects/GameMap.js`), which handles tilemap loading, layer management, and plugin initialisation.

## Tileset Loading

Tilesets are loaded lazily — each map scene fetches only its own tileset images in `preloadMap()`, not at startup.

**`TILESET_REGISTRY`** (`src/worlds/registry.js`) maps tileset name (derived from the map JSON's external tileset source filename) to its Vite-processed URL and frame dimensions. Shared source tilesets (`gen3_inside`, `gen3_outside`, `rse_*`, `caves`, …) are pre-registered there; each world registers its own compiled tilesets through `registerWorld()` (see `docs/worlds.md`):

```js
'kanto_interactables' → registerWorld({ interactables })  // GIDs 1..C: item tiles + tiles shared by outdoor & indoor maps
'kanto_outside'       → registerWorld({ tilesets })       // gen3_outside tiles used only in outdoor maps
'kanto_inside'        → registerWorld({ tilesets })       // gen3_inside tiles for indoor maps
'kanto_dungeons'      → registerWorld({ tilesets })       // dungeon tiles
```

### Per-world compiled tilesets

Pipeline-built worlds (kanto) use compiled tilesets instead of the raw gen3 sources, all in `worlds/<world>/tilesets/`:

| Tileset | Content | Used by |
|---|---|---|
| `<name>_interactables` | Item tiles + gen3_outside tiles needed by **both** outdoor and indoor maps (GIDs 1..C) | every map in the world |
| `<name>_outside` | gen3_outside tiles needed **only** by outdoor maps (GIDs C+1..) | outdoor and dungeon maps |
| `<name>_inside` | gen3_inside tiles (GIDs C+1..) | indoor maps |
| `<name>_dungeons` | dungeon tiles (after `<name>_outside`) | dungeon maps |

`C` (common tile count) is stored in `worlds/<world>/master/maps/gid_map.json` as `common_count`. Each world has its own interactables tileset, so worlds never share GIDs.

**Outdoor map JSON** — two tilesets:
```json
{ "firstgid": 1,   "source": "../tilesets/kanto_interactables.json" }
{ "firstgid": C+1, "source": "../tilesets/kanto_outside.json" }
```

**Indoor map JSON** — two tilesets:
```json
{ "firstgid": 1,   "source": "../tilesets/kanto_interactables.json" }
{ "firstgid": C+1, "source": "../tilesets/kanto_inside.json" }
```

See `docs/map_building.md` for how to rebuild these tilesets.

**Adjacent map preloading** — after `loadMap()` finishes, `preloadConnectedMaps()` runs automatically. It:
1. Scans the current map's object layers for `warp` property values (auto-derives reachable destinations)
2. Merges any `connections` array declared in the scene config (for connections without warp tiles, e.g. Surf routes)
3. For each destination: caches its tilemap JSON (free) and queues any missing tileset spritesheets via the Loader
4. Calls `this.load.start()` to fetch in the background

**`MAP_REGISTRY`** (`src/worlds/registry.js`; each world adds its maps through `registerWorld({ maps })`) maps every scene key string to its map JSON object — used by `preloadConnectedMaps()` to look up destination map data.

## State Management (Vuex)

All mutable game state lives in a Vuex 4 store (`src/store/index.js`) split into five namespaced modules (the table lists the main mutations):

| Module | State | Key mutations |
|--------|-------|---------------|
| `game` | `playerName`, `playerSprite`, `currentMap`, `gameFlags`, `playtime`, `sessionStart`, `money`, `healLocation`, `textSpeed` | `SET_MAP`, `SET_PLAYER_SPRITE`, `SET_TEXT_SPEED`, `FLUSH_PLAYTIME`, `ADD_MONEY`, `SET_HEAL_LOCATION`, `LOAD` |
| `party` | `list` and `box` (stored Pokémon, `data/docs/StoredMon.md`) | `SWAP`, `SYNC_AFTER_BATTLE`, `ADD_CAUGHT`, `MOVE_TO_BOX`, `WITHDRAW_FROM_BOX`, `APPLY_RARE_CANDY`, `EVOLVE`, `CLEAR_READY_TO_EVOLVE`, `LOAD` |
| `bag` | `items`, `medicine`, `pokeballs`, `tms`, `keyItems` (entries `{ id: 'potion', label, quantity }`, keyed by string item id; see `docs/worlds.md`), `registeredItem`, `pcItems` (PC item storage) | `PICKUP`, `REGISTER_ITEM`, `USE_ITEM`, `DEPOSIT_TO_PC`, `WITHDRAW_FROM_PC`, `RESET`, `LOAD` |
| `pokedex` | `entries: { [natDexId]: { seen, caught } }` | `SEE`, `CATCH`, `LOAD` |
| `overworld` | `collectedItems: Set<string>` | `COLLECT_ITEM`, `LOAD` |

`src/data/gameState.js` is a compatibility shim that exposes a flat `gameState` object over the store using `Object.defineProperties` getters/setters. Existing Phaser code imports `gameState` unchanged; the shim proxies reads/writes to the correct module.

```js
gameState.party      → store.state.party.list   (live reference)
gameState.pokedex    → store.state.pokedex.entries
gameState.currentMap → store.state.game.currentMap  (writable)
```

**One bag for the overworld and battle** (as in the Gen 3 decomps). A battle doesn't own an inventory. battle-pr reads this bag through a `{ list, remove }` adapter (see `../battle-pr/docs/Integration.md`) and removes each item (`bag/USE_ITEM`) at the moment it's used. There's no copy and nothing to sync at the end. Items used in battle aren't refunded on a run or loss. Whether an item can be picked in battle is its `battleUsage` flag in `@spriteworld/pokemon-data`; its effect is the same entry in or out of battle (see `../data/docs/items.md`). Held items live on the party Pokémon and come back in the battle's result party.

Save/load dispatches `store.dispatch('saveGame' | 'loadGame')`, which serialises/deserialises the active save slot (1–3) to `localStorage` across six keys: `sw_game_slot<n>`, `sw_party_slot<n>`, `sw_box_slot<n>`, `sw_bag_slot<n>`, `sw_pokedex_slot<n>`, `sw_overworld_slot<n>`. `sw_active_slot` holds the slot; the global options (text speed, volumes, UI scale, FOV, window theme…) are in `sw_options`. `sw_game` carries `saveFormat` (`SAVE_FORMAT`); a slot saved with another format shows as empty and isn't loaded — old saves are dropped, not migrated.

Pokédex entries are seeded with `{ seen: true, caught: true }` for all default party members on first load.

## Character Inheritance

```
Phaser.GameObjects.Sprite
  └─ MovableSprite      — GridEngine integration (move, look, position queries)
       └─ Character     — StateMachine, frame animations, spin/move config
            ├─ Player   — keyboard input (arrows, Z/X/C), interaction detection
            ├─ NPC      — AI spin/move, vision radius, player tracking
            │    └─ Trainer — line of sight, spot sequence
            └─ PkmnOverworld — overworld Pokémon behaviour
```

All characters use `StateMachine` (`src/objects/StateMachine.js`) for state transitions.

**Player states:** IDLE, MOVE, BIKE, SURF, SPIN, SLIDE, JUMP_LEDGE (`Character` also defines JUMP). Surfing draws the mount with `SurfMount.js`.

### Depths are owned by grid-engine
Grid-engine's `setLayerDepths()` runs during `gridEngine.create()` and reassigns every tilemap-layer depth in JSON order (`floor`=0, `ground`=1, `top`=2, …; layers tagged `ge_alwaysTop` get bumped higher). `updateDepth()` then sets every character sprite's depth each frame based on its `ge_charLayer`. **Calling `setDepth()` on tilemap layers or Character sprites is silently overridden** — to slot a sprite between grid-engine's bands, read the layer's `.depth` after scene init and use a fractional offset (see `Reflection._initRendering` for the pattern).

Non-character sprites (items at depth `1`, grass rustle at `2`) keep explicit depths because grid-engine only owns character depths.

### Reflection helper
`src/objects/characters/Reflection.js` is an opt-in per-character helper. Pass `reflect: true` in the Character config and the constructor spawns a flipped, tinted mirror sprite that tracks pose each frame. Clipping is done by a scene-scoped `GeometryMask` built from every `sw_water`-tagged tile on the `floor` layer, so the reflection tracks smoothly and the shoreline hides the portion that isn't over water. Currently wired for `player` and `playerMon` in `src/objects/interactables/player.js`.

## Input

`src/utilities/InputManager.js` — singleton that owns all keyboard and gamepad bindings and drives mobile controls directly.

```js
import { createInputManager, getInputManager, Action } from '@Utilities/InputManager.js';

// Create once in OverworldUI.create():
createInputManager(this);

// Poll API (per-frame, movement):
getInputManager().isDown(Action.LEFT)
getInputManager().getDuration(Action.UP)   // ms held; used for 150ms direction debounce

// Event API (one-shot, menus):
getInputManager().on(Action.CONFIRM, handler)
getInputManager().once(Action.CONFIRM, handler)
getInputManager().off(Action.CONFIRM, handler)

// Mobile / programmatic:
getInputManager().press(Action.UP)
getInputManager().release(Action.UP)
```

**Actions:** `UP`, `DOWN`, `LEFT`, `RIGHT`, `CONFIRM`, `CANCEL`, `RUN`, `MENU`, `USE_ITEM`

**Default bindings:**

| Key | Actions |
|-----|---------|
| Arrow keys | UP / DOWN / LEFT / RIGHT |
| Z | CONFIRM |
| Enter | MENU |
| X | CANCEL + RUN |
| Escape | CANCEL |
| C | RUN |
| Backspace | USE_ITEM |
| Gamepad D-pad | directional |
| Gamepad A (btn 0) | CONFIRM |
| Gamepad B (btn 1) | CANCEL + RUN |
| Gamepad Start (btn 9) | MENU |
| Gamepad Select (btn 8) | USE_ITEM |
| Left analog stick | directional (with dead-zone) |

`MobileControls.vue` calls `press(action)` / `release(action)` directly — no synthetic `KeyboardEvent` dispatch. The battle and evolution scenes from `@spriteworld/battle` (battle-pr) have their own input, so each press is also emitted on the game bus as `UI_ACTION_EVENT` (`im.game.events.emit(UI_ACTION_EVENT, action)`). The battle takes `up`/`down`/`left`/`right`/`confirm`/`cancel` and ignores `menu`. `getKeybindLabel(action)` returns the correct label for the active input device (keyboard or controller) for use in textbox hints. [Controls.md](Controls.md) has the full binding table.

## Interactable Plugin System

`GameMap.initPlugins()` instantiates 22 plugins: 21 from `src/objects/interactables/` and `roomsync` (`src/multiplayer/RoomSync.js`). Each plugin exposes:

```js
init()               // called on scene create
update(time, delta)  // called each frame
event()              // sets up event listeners / subscriptions
destroy()            // cleans up subscriptions
```

| Plugin | What it does |
|--------|-------------|
| `player` | Player spawn point, layer transitions (`layerTransition` `from`→`to`: one direction per object, a two-way crossing is a pair of objects) |
| `npc` | NPC placement, movement, dialogue |
| `pokemon` | Overworld Pokémon sprites |
| `sign` | Textbox on interact |
| `warp` | Map/position teleports with fade |
| `encounter` | Wild Pokémon zones (rectangles and polygons); commits `pokedex/SEE` on trigger; moves from FRLG learnset (or random — see Game Definition); shininess from personality and the player's OT IDs (`buildStoredMon`); per-step trigger rate set by the `encounter-rate` Tiled map property (integer %, default `10`); encounter tables defined as `map-settings.encounter-table` (top-level map property or on location objects in the `maps` layer); each table entry is an `encounter-pokemon` class with `species`, `rarity`, `level-range-min`, `level-range-max`; tables from all location objects are merged via `Object.assign`; passes the zone to `wildBattle` (nuzlocke: `nuzlocke_caught_<tableId>_<section>` is set on the first catch) |
| `grass` | Rustling grass animation zones (rectangles and polygons) |
| `slidetile` | Ice slide mechanics |
| `spintile` | Spin tile mechanics |
| `ledge` | Jumpable ledge detection |
| `cuttree` | Cut HM interaction |
| `strengthboulder` | Strength HM interaction |
| `item` | Item pickups |
| `light` | Lighting overlays |
| `debug` | Debug visual overlays |
| `script` | Scriptable events — any `scriptable`-type object with a `script` JSON property runs a `ScriptRunner` on interact or tile-entry; `once` flag prevents re-runs; see `docs/scriptables.md` |
| `computer` | PCs (`personalComputer`, `pokecenterComputer`): opens the PC menu on interact |
| `trainer` | Map trainers: line of sight, spot sequence, `trainerBattle` payload (see Trainer Battles below) |
| `placeable` | Objects on the `placeables` layer that scripts show, hide and move (`show_placeable` …) |
| `overworld_encounter` | Visible overworld Pokémon on encounter tiles (gameDef `owEncounters`); touching one starts a wild battle |
| `effectzone` | Zones with local weather or darkness (see `docs/Weather.md`) |
| `roomsync` | Multiplayer: spawns and moves the other players in the same room |

Interaction objects are defined in Tiled maps on the `interactions` object layer. Type schema lives in `worlds/_base/tileset/objecttypes.json`.

## Battle Integration

Battles run in battle-pr's `BattleScene` (`@spriteworld/battle`, key `SCENE_KEY`). The full wiring — the stored
Pokémon shape, the adapter, the result handling — is in `docs/BattleWiring.md`; event payloads in `docs/Events.md`;
the battle-pr side in [battle-pr docs/Integration.md](../../battle-pr/docs/Integration.md).

Wild encounters are triggered by the `encounter` plugin. On a tile-step roll it builds the wild Pokémon
(`buildStoredMon`), commits `pokedex/SEE`, and emits `game.events.emit('battle-start', wildBattle(scene, mon,
{ zone }))`. `overworld_encounter`, `trainer` and the script command `start_battle` do the same with `wildBattle`,
`trainerBattle` and `scriptBattle` (`src/battle/toBattleConfig.js`).

Encounter zones can be rectangles or arbitrary polygons. Polygon zones defined in Tiled are resolved to a tile set using ray-casting (point-in-polygon), matching the same approach used for grass zones.

`OverworldUI` owns the transition lifecycle:

1. **Enter** — the battle transition (`meta.isTrainer` picks the trainer one); at its midpoint: sleep the map
   scene, launch `SCENE_KEY` with the payload, fade in.
2. **Exit** — on `game.events.once('battle-complete')`: `applyBattleResult(result, meta)` (party sync, catches,
   money, blackout); then `EvolutionScene` for each pending evolution; then fade, stop `SCENE_KEY`, and wake the map
   — or, after a white-out, start the heal location's map; fade out and restore player input.

The emitters also listen to `battle-complete`, for the outcome only (`legacyOutcome`: `'won' | 'lost' | 'run' |
'caught'`) — e.g. a trainer is marked defeated on `'won'`, a script stores it in the map var `battle_result`.

### Trainer Battles

Trainer encounters go through the `trainer` interactable plugin. When the player walks into a trainer's line of sight, the full spot sequence fires: exclamation mark, walk-up, intro text, then battle. Talking to an already-spotted but undefeated trainer re-triggers the same sequence.

The trainer's name, AI (`use-ai`), prize money, battle sprite and its defeat / victory text (`text-post-defeat`,
`text-won-fight`) go to battle-pr in `enemy`; battle-pr shows them and pays the prize money in `result.money`.

### Post-Battle Party Sync

`result.party` holds the player's Pokémon in the stored shape (`data/docs/StoredMon.md`). `party/SYNC_AFTER_BATTLE`
matches them by `pid` and writes back level, EXP, HP, status, moves and PP, EVs, friendship, held item and Pokérus.

### Default Player Party

`src/data/party.js` exports `defaultParty = []`. The party starts empty; the player receives their first Pokémon through a story event.

## Textbox

`src/utilities/textbox.js` — character-by-character scrolling textbox positioned at the bottom of the screen.

Text is paginated to 2 visible lines per page. Supports:
- `{e}` / `{E}` → `é` / `É`
- `{player}` → `store.state.game.playerName`
- `{rival}` → `store.state.game.rivalName`
- `{KEYBIND.<action>}` → current keybind label for that action

**Text speed** is read live from `store.state.game.textSpeed` each time a page starts:

| Speed | Delay per character |
|-------|-------------------|
| `normal` | 30 ms |
| `fast` | 10 ms |
| `instant` | reveal whole page immediately |

Confirm or Cancel advances to the next page. On the last page, a second Confirm/Cancel dismisses and emits `textbox-disable` after a 500 ms close delay.

## Pause Menu

`src/objects/PauseMenu.js` — a `Phaser.GameObjects.Container` that lives in `OverworldUI`'s display list. Opened with `Enter`, closed/backed-out with `X` or `Escape`.

### Screen States

| `_currentScreen` | What is shown |
|-----------------|---------------|
| `null` | Main menu panel (right side): POKéDEX (once `has_pokedex` is set), POKéMON, BAG, the player's name, OPTION, ONLINE, SAVE, DEBUG (`VITE_DEBUG` builds only), CLOSE |
| `'team'` | The party screen (`TeamScreen`), battle-pr's shared `PartyScreen`: the six cards in a column, a detail pane, SWITCH / SUMMARY / CANCEL on a card, swapping and the summary. Every key on this route goes to `TeamScreen.handle` |
| `'team-detail'` | Not a screen of its own: opens `'team'` with the cursor Pokémon's summary showing (OverworldUI's `_openPauseMenuAt('team-detail')`, the test map's `pauseScreen`) |
| `'pokedex'` | Full-screen Pokédex (scrollable list left, detail panel right) |
| `'bag'` | Full-screen bag contents. Cursor-navigated; usable items highlighted, non-usable grayed out. Confirm on a usable item sets `pendingUseItem` and transitions to `'bag-team-pick'` |
| `'bag-team-pick'` | Party picker for overworld item use. Rendered by `BagTeamPickScreen`. Confirm applies the item effect, commits Vuex mutations, and emits `overworld-item-result` if evolution is triggered |
| `'user'` | Full-screen player info (name, playtime, location) |
| `'option'` | Options screen — Game: Character (the gameDef's `playerSprites`), Text Speed (Normal / Fast / Instant), Follower Pokémon, Always Run, Auto Surf; Graphics & Sound: BGM Vol, SFX Vol, UI Scale, Window Theme ([MenuThemes.md](MenuThemes.md)), FOV |
| `'online'` | Multiplayer connection screen (`OnlineScreen`) |
| `'debug'` | Debug screen (below) |

### Overworld Item Use

Items in the bag can be flagged as overworld-usable by adding their string id (e.g. `ITEM_IDS.RARE_CANDY`) to the `_overworldUsable` set in `BagScreen.js`. When confirmed, the flow is:

```
BagScreen (confirm)
  → sets menu.pendingUseItem
  → transitions to 'bag-team-pick'

BagTeamPickScreen (confirm)
  → calls applyRareCandy (or the matching ITEM_EFFECTS entry) on the chosen pokemon
  → commits bag/USE_ITEM + party/APPLY_RARE_CANDY
  → if readyToEvolve: emits game.events 'overworld-item-result'
  → transitions back to 'bag'

OverworldUI (overworld-item-result listener)
  → closes pause menu, disables player input
  → launches EvolutionScene (canCancel: true)
  → on complete: commits party/EVOLVE or party/CLEAR_READY_TO_EVOLVE, re-enables input
```

Currently supported overworld items: **Rare Candy** (levels up by 1, triggers level-based evolution and move learning).

### Debug Screen

`src/objects/menus/DebugScreen.js` — three-tab utility screen reachable from the pause menu.

| Tab | Contents | Confirm action |
|-----|----------|----------------|
| `WARP` | `Test`, every loaded world's outdoor zones (`WORLD_FILES`) and inside maps (`INSIDE_MAP_SCENE_KEYS`) | Teleports player; closes the menu |
| `DEBUG` | Boolean flags from `game.config.debug` | Toggles value; stays open |
| `FLAGS` | Boolean flags from `game.config.gameFlags` | Toggles value; stays open |

Navigation: `◀/▶` switch tabs, `▲/▼` scroll, `Z` confirm, `X` back.

Toggling a DEBUG or FLAGS entry re-renders the screen immediately so multiple flags can be changed in one session. Changes are persisted to `localStorage` (`spriteworld_debug` / `spriteworld_gameflags`). A full map reload is not triggered on toggle — the updated flags take effect on the next map transition.

### Team Screen Flow

The POKéMON screen is the same widget as the battle's party menu: battle-pr's `PartyScreen` and `SummaryScreen`
(`@spriteworld/battle`; [battle-pr SharedPartyUI.md](../../battle-pr/docs/SharedPartyUI.md)), themed by the Window Theme option. `TeamScreen` builds it
in the sub panel (a 392×292 rect drawn at `KIT_SCALE`) from `monViewAdapter.partyToMonViews` (stored Pokémon →
mon views, with the world's generation) and has no `InputController`: PauseMenu passes each action to `handle`,
which returns false when X on the cards asks to leave. The `team-detail` route (`PauseMenu.showSubScreen`) opens the
same `PartyScreen` with the cursor Pokémon's summary already showing; closing the summary shows the party.

```
Party cards  →  Z on a card
             →  sub-menu (SWITCH / SUMMARY / CANCEL)
                  ├─ SWITCH  →  "Move to where?", Z on another card swaps them (store party/SWAP)
                  ├─ SUMMARY →  MOVES / STATS / INFO pages (◄► page, ▲▼ Pokémon, X back to the cards)
                  └─ CANCEL  →  back to the cards
X on the cards  →  main menu
```

Screenshots (dark, UI scale 1; every theme and scale in [the gallery](screenshots/ui/index.html)):

| Party | Sub-menu | Summary: STATS |
|---|---|---|
| ![team](screenshots/ui/1920x1080/dark/scale-1/06-team.png) | ![team sub-menu](screenshots/ui/1920x1080/dark/scale-1/07-team-submenu.png) | ![team summary stats](screenshots/ui/1920x1080/dark/scale-1/08-team-summary-stats.png) |

### Pokédex Display Tiers

| State | Shown |
|-------|-------|
| Unknown (never seen) | `???` name, `?` placeholder sprite |
| Seen (encountered, not caught) | Species name, `!` placeholder sprite, "Not yet caught" |
| Caught | Full: sprite, types, height/weight, base stat bars |

### Summary

`SummaryScreen` (battle-pr) shows one party Pokémon: a side column (front sprite, name, gender, level, types,
status, item) and three pages. MOVES: type, name, PP (coloured when low), category, power and accuracy. STATS: HP
(current/max over a bar), the stats with nature ▲▼ and IV bars, EXP points and to the next level. INFO: species,
type, nature, ability, item, Pokérus, ID No. and ball. Stats come from `monStats` (base stats, IVs, EVs, level and
nature for the generation). Gen 1/2 leave out nature, ability and (Gen 1) item.
The Pokédex keeps its own detail drawing (`MonDetail.js`).

## Pokédex Tracking

`store/modules/pokedex.js` maintains `entries: { [natDexId]: { seen: bool, caught: bool } }`.

- `SEE(natDexId)` — committed by `encounter.js` when a wild battle is triggered
- `CATCH(natDexId)` — committed by `applyBattleResult` for each Pokémon in `result.catches`

The Pokédex screen builds its list from the world's dex (`getDex()` in `src/data/dex.js`, from the gameDef's `dex`; see `dex` in [gameDef.md](gameDef.md)). It shows the regional Pokédex (`dex.regionalIds()`) numbered in its own order. Once the `national_dex` flag is set, it shows every species the world has, by national id.

The EVOLUTIONS tab of the Pokédex detail (`MonDetail.js`) walks the dex's evolutions (`getEvolutions` / `getPreEvolutions`) and labels each step with `evolutionLabel`, so a world's changed evolutions show there too.

## Game Definition

`src/data/gameDef.js` holds the **active game definition** — a plain object that controls species availability, experience rate, game mode, learnset style, encounter table style and battle features. Each world has its own (`worlds/<world>/gameDef.js`); the nuzlocke and randomizer presets are in `src/data/gameDefs/`. Every field, the presets and the dex are documented in [gameDef.md](gameDef.md).

```js
import { setGameDef } from '@Data/gameDef.js';
import { nuzlocke }   from '@Data/gameDefs/index.js';

setGameDef(nuzlocke);   // merges over the kanto def; switch at any time before or between battles
```

**Nuzlocke** (`gameMode: 'nuzlocke'`): only the first Pokémon caught in each encounter zone may be kept. The zone's
flag is `nuzlocke_caught_<tableId>_<section>` in `gameFlags`, set by `applyBattleResult` on the first catch.

**Random encounter tables** (`encounterTables: 'random'`) are generated from the `availablePokemon` pool with a seeded
PRNG (`seededRng` from `gameDef.js`) keyed on `game.seed + hashStr(tableId)`, so the same game seed always gives the
same Pokémon for each zone.

### Battle config passthrough

The adapter (`src/battle/toBattleConfig.js`) passes the game definition to battle-pr as `battle.features`
(`battleFeatures` plus `expMultiplier` from `expRateMultiplier`) and `battle.generation`. In nuzlocke mode a used
zone gets `options.canCatch: false`, and a fresh zone's flag goes in `meta.nuzlockeFlag`.

---

## Key Config Files

| File | Purpose |
|------|---------|
| `src/data/config.js` | Phaser game config — renderer (1920×1024, `Scale.RESIZE`, pixel art, 30 fps), plugins (gridEngine, animatedTiles, rexAnchor), scenes |
| `src/data/debug.js` | Debug flags — console logging, visual overlays, StateMachine logging |
| `src/data/gameFlags.js` | Game state — has_pokemon, has_bike, HM abilities, story progress |
| `src/data/gameDef.js` | Active game definition — species pool, exp rate, game mode, learnsets |
| `src/data/gameDefs/` | `index.js` (registers the defs in `WORLD_GAME_DEFS`), `nuzlocke.js`, `randomizer.js`; the world defs are `worlds/<world>/gameDef.js` |
| `src/data/party.js` | Default party definition (`defaultParty`) |

## Path Aliases (vite.config.js)

| Alias | Path |
|-------|------|
| `@` | `src/` |
| `@Data` | `src/data/` |
| `@Maps` | `src/maps/` |
| `@Objects` | `src/objects/` |
| `@Tileset` | `worlds/_base/tileset/` |
| `@Scenes` | `src/scenes/` |
| `@Utilities` | `src/utilities/` |
| `@Worlds` | `worlds/` |

`phaser` is also aliased to the root `node_modules/phaser`, so battle-pr's nested copy isn't bundled twice.
