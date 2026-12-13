# Events

Two event channels are used in this project:

- **`EventBus`** (`src/utilities/EventBus.js`) — cross-boundary Vue↔Phaser communication
- **`game.events`** — cross-scene Phaser communication (global Phaser EventEmitter); almost every game event uses it

battle-pr's own scene events (`battle:start`, `move:pp-change`, …) are in
[battle-pr docs/Events.md](../../battle/docs/Events.md); the game only sees its `battle-complete`.

## EventBus Events

| Event | Direction | Description |
|-------|-----------|-------------|
| `current-scene-ready` | Phaser → Vue | Fired by `GameMap` when a map finishes loading. Passes the scene instance. |
| `player-move-complete` | Phaser → Vue | Player finished a grid step. Payload: the player sprite; `PhaserGame.vue` turns it into tile coords. |
| `player-move-enable` / `player-move-disable` | OverworldUI → Vue | Player movement turned on / off (textbox, scripts). `PhaserGame.vue` re-emits them to `App.vue`. |
| `debug` | any → Vue | `PhaserGame.vue` passes the payload on to `App.vue` (no emitter in `src/` now). |
| `use-flash` | `Darkness` → `Darkness` | HM05 Flash. Expands the visible radius for the rest of that scene. Idempotent. No payload. |

## game.events (Cross-Scene)

These are emitted on `this.game.events` / `scene.game.events` so all running scenes can hear them.

### Player and interaction

| Event | Emitter | Listener | Description |
|-------|---------|----------|-------------|
| `interact-with-obj` | `Player` | interactable plugins (`npc`, `sign`, `item`, `trainer`, `script`, `computer`, …) | Player pressed interact (Z) on an object. Payload: the interaction tile (`{ obj, … }`). |
| `item-get` | `itemGet()` / `keyGet()` (`src/utilities/itemGet.js`): `give_item`, `item.js`, `set_flag has_pokedex` | `OverworldUI` | The player got an item: `showItemGet` plays the fanfare (a key item's own, `key_item_get`) and pops a box up mid-screen with the item's icon, name and quantity (`POTION ×2`; no count for a key item), shakes it and shrinks it away. Payload `{ id, qty, done }`, or `{ name, done }` from `keyGet` for something that isn't a bag item (the Pokédex: key-item fanfare, just the name, no icon); `done` is called once the box has gone (straight away when nothing listens). |
| `item-pickup` | `item.js` | `OverworldUI` | Item picked up after the dialog closes. Payload: item id/name, or `{ name, qty }` (`item.js` sends the ball's `quantity`, default 1). `OverworldUI` commits the bag mutation. |
| `player-blocked-tile` | `Player` / `Character` | `warp.js` | The player bumped into a blocked tile (door / edge warps). Payload: the target tile. |
| `player-bike-change` / `player-surf-change` | `Player` (BIKE state, on a change of `onBike`) / `Character` | `player.js` | Bike or surf turned on / off. |
| `player-sprite-change` | `OptionScreen` | `OverworldUI` | The Character option changed. Payload: sprite key. |
| `follower-pokemon-change` | `OptionScreen`, scripts `give_pokemon` / `give_starter` (first Pokémon, with `follower_pokemon` set) | `player.js` | Follower Pokémon on / off. |
| `use-key-item` | `BagScreen`, `OverworldUI` (registered item, not while the textbox is open) | `OverworldUI` → `useKeyItem` (`src/utilities/keyItemUse.js`) | Use a key item (bike, rod…) in the overworld: the item's `onUse`, else the map's item script; one that does nothing here shows Oak's "Now isn't the time to use that." (`NOT_THE_TIME`). Payload: item id or name. |
| `map-enter` | `GameMap.loadMap()` | `OverworldUI` | A map scene finished loading. Payload: `mapName` string. `OverworldUI` shows it as a toast. |
| `toast` | menus, `InputManager` (pad connected), `KantoWorld` (location name) | `OverworldUI` | Display a toast notification: one line in a window of the current window theme, top left (`toast.js`). Payload: `string`. |

### Textbox and scripts

| Event | Emitter | Listener | Description |
|-------|---------|----------|-------------|
| `textbox-changedata` | plugins, script commands, PC, shop, OverworldUI | `OverworldUI` | Show the textbox. Payload: text (and optionally the object). Also disables player movement. |
| `textbox-ready` | `textbox.js` | `dialogue.js` (`yes_no`), `PcMenu`, `ShopMenu`, `shop.js` | The textbox reached its last page. A listener that wants to keep it open (a yes/no prompt) emits `textbox-intercept` synchronously. |
| `textbox-intercept` | the `textbox-ready` listeners | `textbox.js` | Suppress the auto-close of the last page. |
| `textbox-disable` | `textbox.js`, `PcMenu`, shop | many | Textbox was dismissed. Also re-enables player movement. |
| `script-runner-start` / `script-runner-end` | `ScriptRunner` (`src/scriptrunner/index.js`), movement commands | `OverworldUI` | A script started / ended; input is off while any script runs. |
| `overworld-teach-move` | script `teach_move` | `OverworldUI` | Teach a move outside battle. Payload: `{ pid, move }`. |
| `overworld-teach-move-complete` | `OverworldUI` | `teach_move`, `pokemon.js` | The teach-move dialog finished. |
| `shop-open` / `shop-close` | script `shop` / `OverworldUI` | `OverworldUI` / `shop.js` | Open the shop menu (`src/utilities/ShopMenu.js`). Payload of `shop-open`: `{ items }`. |

### Menus, options, battles

| Event | Emitter | Listener | Description |
|-------|---------|----------|-------------|
| `battle-start` | `encounter.js`, `overworld_encounter.js`, `trainer.js`, script `start_battle` | `OverworldUI` | Start a battle. Payload: built by `src/battle/toBattleConfig.js` — see below. |
| `battle-complete` | battle-pr `BattleScene` | `OverworldUI`, and the emitter (outcome only) | Battle ended. Payload: battle-pr's `BattleResult` — see below. |
| `post-battle-overworld-ready` | `OverworldUI` | `trainer.js` | The map is back after a battle (the fade out starts). |
| `computer-open` | `computer.js` (`personalComputer` / `pokecenterComputer` object) | `OverworldUI` | Open the PC menus (`src/utilities/PcMenu.js`) with player input blocked: `personalComputer` is item storage only, `pokecenterComputer` is Pokémon storage plus {PLAYER}'s PC. Payload: `{ type }`. |
| `computer-close` | `OverworldUI` | — | The player logged off the PC and input is back. Payload: `{ type }`. |
| `overworld-item-result` | `BagTeamPickScreen` | `OverworldUI` | An overworld item use triggered an evolution. Payload: `{ pid: string, readyToEvolve: number }` where `readyToEvolve` is the target species `nat_dex_id`. |
| `bgm-volume-change` | `OptionScreen` | `AudioManager` | BGM volume option changed. |
| `ui-scale-change` | `OptionScreen` | `OverworldUI`, `ChoicePrompt` | UI scale option changed. |
| `window-theme-change` | `OptionScreen` | `OverworldUI` | Window Theme option changed ([MenuThemes.md](MenuThemes.md)). |

### battle-start payload

The BattleScene launch data (`../battle/docs/Scene.md`) plus character's `meta`. Built by `wildBattle`,
`trainerBattle` or `scriptBattle` in `src/battle/toBattleConfig.js` (see `docs/BattleWiring.md`).

```js
{
  battle: BattleConfig,   // type, generation, features, dex, seed, player {name, party, bag, badges, caughtSpecies},
                          // enemy {name?, party, ai?, trainerClass?, prizeMoney?, sprite?, text?},
                          // field {timeOfDay}, options {canCatch?, alwaysCatch?, exp?, pokerus?}
                          // — or a ScriptedBattle for a tutorial
  assets: { basePath, background },
  theme, speed, volume: { music, sfx }, fov,
  meta: {
    kind: 'wild' | 'trainer' | 'script',
    isTrainer: boolean,    // the trainer transition
    writeBack: boolean,    // false: a stand-in player; nothing is saved
    nuzlockeFlag: string | null,  // set on the first catch
  },
}
```

`battle.player.party` is the live `store.state.party.list` (stored Pokémon); the engine copies it. The bag is an
adapter over the Vuex bag: items are removed (`bag/USE_ITEM`) as they're used.

### battle-complete payload

battle-pr's `BattleResult` (`../battle/docs/Integration.md`):

```js
{
  outcome: 'win' | 'lose' | 'draw' | 'run' | 'fled' | 'caught',
  party: StoredMon[],                       // the player's party after the battle, by pid
  catches: [{ spec, ball, metLevel }],
  money: number,                            // prize money (+ Amulet Coin, Pay Day)
  pendingEvolutions: [{ partyIndex, species, into, method }],
  scripted?: true,                          // a ScriptedBattle (tutorial): nothing is applied
}
```

`OverworldUI` applies it with `applyBattleResult(result, meta)` (`src/battle/applyBattleResult.js`):
`party/SYNC_AFTER_BATTLE`; each catch to `party/ADD_CAUGHT` (party, else box) with `pokedex/CATCH` and the nuzlocke
flag; `game/ADD_MONEY`; on `lose` / `draw` the blackout money and `party/RESTORE_ALL`. It then runs `EvolutionScene`
for each pending evolution (`party/EVOLVE`), stops the battle scene and wakes the map — or, after a white-out, starts
the heal location's map. Emitters that need the outcome read it with `legacyOutcome(result)` (`'won' | 'lost' |
'run' | 'caught'`).

### overworld-item-result payload

```js
{ pid: string, readyToEvolve: number }
```

`pid` identifies the party Pokémon; `readyToEvolve` is the target species `nat_dex_id`.

On receipt, `OverworldUI` closes the pause menu, disables player input, and launches `EvolutionScene` with `canCancel: true`. When the scene completes it commits `party/EVOLVE` (on confirm) or `party/CLEAR_READY_TO_EVOLVE` (on cancel), then re-enables player input.
