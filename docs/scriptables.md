# Scriptables

The script system lets you author multi-step interactive events — dialogue, item gifts, flag changes, character movement, yes/no choices, and more — entirely from Tiled, without touching any engine code.

---

## Setting up a scriptable object

Scripts can be attached in two ways:

### On a `trigger` object (standard scriptable)

1. Open the map in Tiled.
2. On the **interactions** object layer, place an object of type **`trigger`**.
3. Add a custom property named **`script`** (type: **multiline string**).
4. Paste a JSON array of command objects as the value.

### `trigger` object properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `script` | multiline string | *(required)* | JSON array of commands to run |
| `once` | boolean | `false` | If true, the script runs only once per save. Completion is recorded as `script_done_<objectName>` in `gameFlags`. |
| `trigger` | string | `"interact"` | `"interact"` — fires when the player presses Z facing the object. `"enter"` — fires automatically when the player steps onto the object's tile. `"map_enter"` — fires once on the next game tick after the map finishes loading (all plugins and GridEngine are ready). `"item"` — fires when the player uses the key item named by `item` (from the bag or the registered-item key) while standing anywhere inside the object's rectangle. |
| `item` | string | `""` | Item id (or name) for `trigger: "item"`, e.g. `"poke_flute"`. |
| `only_if` | only-if | — | The script only runs while this condition holds. |

**Item triggers.** Using a key item (`use-key-item`) goes through
`useKeyItem` in `src/utilities/keyItemUse.js`. An item whose class has an
`onUse` (the Bicycle, Surf, the Town Map; @spriteworld/data `docs/items.md`,
"Using a key item") does what that says, on the overworld `fieldFor` builds.
For every other key item it calls `mapPlugins.script.useItem(itemId)`, which
runs the first `trigger: "item"` object for that item whose `only_if` passes
and whose rectangle holds the player. The script starts one tick later, after
the pause menu has closed. A key item that does nothing where the player is
(no item trigger here, or an `onUse` that returns false: the Bicycle indoors or
on a `can_bike: false` map, HM03 without `has_surf` or with no water ahead)
opens the textbox with `NOT_THE_TIME` (`src/data/itemDefs.js`): "Oak: Now isn't
the time to use that."
Item triggers are not added to the Z-press registry. The Route 12 and
Route 16 Snorlax use this: a `Route12SnorlaxFluteW` / `…FluteE` pair sits on
either side of each Snorlax (see `worlds/kanto/master/maps/kanto.json`).

### On an `npc` object

Add a `script` property (type: **string**, JSON array) to any `npc` object. The script runs when the player talks to the NPC.

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `script` | string (JSON) | — | JSON array of commands to run on interaction |
| `script-repeatable` | bool | `false` | If `false`, runs only once per save. If `true`, runs every interaction |

An NPC with no `script` but a `text` property says that text every time it is talked to.

### On a `pkmn` object (post-dialogue script)

Add a `script` property (type: **string**, JSON array) to any `pkmn` object on the interactions layer. The script runs automatically after the player dismisses the Pokémon's dialogue textbox. All normal scriptable commands are available.

This is used for puzzle-driving NPCs like Farfetch'd in the Forest map, where the player's action after speaking determines where the Pokémon moves next.

---

## Command reference — quick index

| Command | Description |
|---------|-------------|
| [`add_light`](#add_light) | Place a new pointlight on the scene |
| [`bgm_start`](#bgm_start) | Start background music by registry key |
| [`bgm_stop`](#bgm_stop) | Stop the current background music |
| [`call_script`](#call_script) | Call a named script template, passing arguments as map variables |
| [`camera_follow_npc`](#camera_follow_npc) | Move the camera to follow a named NPC |
| [`camera_follow_player`](#camera_follow_player) | Restore the camera to follow the player |
| [`camera_pan`](#camera_pan) | Pan the camera to a tile coordinate or anchor |
| [`darkness_disable`](#darkness_disable) | Turn the cave darkness overlay off |
| [`darkness_enable`](#darkness_enable) | Turn the cave darkness overlay on |
| [`darkness_set_radius`](#darkness_set_radius) | Resize the player's darkness circle |
| [`disable_input`](#disable_input) | Disable player movement |
| [`enable_input`](#enable_input) | Re-enable player movement |
| [`escape_rope`](#escape_rope) | Return the player to the last outdoor tile |
| [`face_char`](#face_char) | Turn a character to face another character |
| [`fade_in`](#fade_in) | Fade the screen in from black |
| [`fade_out`](#fade_out) | Fade the screen out to black |
| [`flock`](#flock) | Fly a V-formation of Pokémon across the map |
| [`give_item`](#give_item) | Add an item to the player's bag |
| [`give_pokemon`](#give_pokemon) | Add a Pokémon to the player's party |
| [`give_starter`](#give_starter) | Give the gameDef's starter by index |
| [`give_money`](#give_money) | Give the player money |
| [`heal_party`](#heal_party) | Restore all party Pokémon to full HP/PP |
| [`hide_placeable`](#hide_placeable) | Hide a named placeable object |
| [`if_facing`](#if_facing) | Branch on a character's facing direction |
| [`if_flag`](#if_flag) | Branch on the value of a game flag |
| [`if_has_item`](#if_has_item) | Branch on whether the player owns an item |
| [`if_money`](#if_money) | Branch on the player's money |
| [`if_npc_at`](#if_npc_at) | Branch on whether an NPC is at a tile position |
| [`if_party_has`](#if_party_has) | Branch on whether a party Pokémon matches a filter |
| [`if_party_count`](#if_party_count) | Branch on the number of Pokémon in the party |
| [`if_quest`](#if_quest) | Branch on a quest's status, stage or readiness |
| [`if_var`](#if_var) | Branch on a map variable |
| [`if_variant`](#if_variant) | Branch on the current map variant |
| [`knockback`](#knockback) | Teleport a character N tiles in a direction |
| [`look`](#look) | Turn a character to face a cardinal direction |
| [`move_npc`](#move_npc) | Move a named NPC to a tile or along a path |
| [`move_placeable`](#move_placeable) | Move a placeable object to a new position |
| [`move_player`](#move_player) | Move the player to a tile or along a path |
| [`move_to_box`](#move_to_box) | Move a party Pokémon to box storage |
| [`movement_behavior`](#movement_behavior) | Change an NPC's movement behaviour at runtime |
| [`open_shop`](#open_shop) | Open the mart's BUY / SELL / CANCEL prompt |
| [`parallel`](#parallel) | Run multiple sub-scripts concurrently |
| [`play_sound`](#play_sound) | Play a sound effect or music track |
| [`quest_advance`](#quest_advance) | Move a quest to its next (or a given) stage |
| [`quest_complete`](#quest_complete) | Complete a quest and give its rewards |
| [`quest_fail`](#quest_fail) | Mark a quest failed |
| [`quest_start`](#quest_start) | Start a quest |
| [`random_var`](#random_var) | Set a map variable to a random value from a list |
| [`rearm_trainer`](#rearm_trainer) | Arm a beaten trainer for a rematch |
| [`remove_item`](#remove_item) | Remove an item from the player's bag |
| [`remove_light`](#remove_light) | Destroy a named pointlight |
| [`remove_npc`](#remove_npc) | Remove a named NPC from the scene |
| [`set_flag`](#set_flag) | Set a game flag to true or false |
| [`set_light`](#set_light) | Modify an existing pointlight's settings |
| [`set_var`](#set_var) | Set a temporary script variable |
| [`show_exclamation`](#show_exclamation) | Play the `!` animation above a character |
| [`show_placeable`](#show_placeable) | Show a named placeable object |
| [`spawn_npc`](#spawn_npc) | Dynamically add an NPC to the scene |
| [`spawn_pkmn`](#spawn_pkmn) | Add an overworld Pokémon to the scene at runtime |
| [`start_battle`](#start_battle) | Start a wild or trainer battle with a chosen team and AI |
| [`stop_sound`](#stop_sound) | Stop a playing sound or all sounds |
| [`take_money`](#take_money) | Take money from the player |
| [`take_pokemon`](#take_pokemon) | Take a Pokémon from the party |
| [`teach_move`](#teach_move) | Trigger the interactive move-learning flow |
| [`teleport_to_pokecenter`](#teleport_to_pokecenter) | Warp the player to their last heal location |
| [`text`](#text) | Show a textbox; pauses until dismissed |
| [`trade_item`](#trade_item) | Swap items with an NPC |
| [`wait`](#wait) | Pause for a fixed number of milliseconds |
| [`wait_input`](#wait_input) | Pause until the player presses confirm |
| [`walk_to_char`](#walk_to_char) | Move a character to stand adjacent to another |
| [`walk_warp_continue`](#walk_warp_continue) | Walk a character to a tile (`walk_x`/`walk_y`), then warp to another map |
| [`warp_npc`](#warp_npc) | Instantly teleport an NPC to a tile or anchor |
| [`warp_player`](#warp_player) | Fade out and move the player to another map |
| [`warp_to_variant`](#warp_to_variant) | Fade out, swap the current map's variant, fade back in on the same tile |
| [`yes_no`](#yes_no) | Show a textbox then branch on YES / NO |

---

## Minimal example

```json
[
  { "cmd": "disable_input" },
  { "cmd": "text", "text": "Professor Oak: Ah, {player}! There you are." },
  { "cmd": "give_item", "item": "Pokédex" },
  { "cmd": "set_flag", "key": "has_pokedex", "value": true },
  { "cmd": "enable_input" }
]
```

Place this on a `scriptable` object with `once: true` and it runs exactly once per save.

---

## Command reference

### `text`

Show a textbox. Execution pauses until the player dismisses all pages.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `text` | string or string[] | ✅ | Text to display. Arrays are joined with newlines. Supports `{player}`, `{rival}`, `{e}` (é), `{KEYBIND.confirm}` etc. |

```json
{ "cmd": "text", "text": "You got the parcel!" }
```

```json
{ "cmd": "text", "text": ["Oak: This is rare!", "Please deliver it to my grandson."] }
```

---

### `yes_no`

Show a textbox then present a YES / NO choice. The chosen branch's commands run before the script continues.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `text` | string or string[] | ✅ | Question shown in the textbox |
| `yes` | command[] | — | Commands to run if the player chooses YES |
| `no` | command[] | — | Commands to run if the player chooses NO |

```json
{
  "cmd": "yes_no",
  "text": "Would you like a Potion?",
  "yes": [
    { "cmd": "give_item", "item": "Potion" },
    { "cmd": "text", "text": "Here you go!" }
  ],
  "no": [
    { "cmd": "text", "text": "Okay, maybe next time." }
  ]
}
```

---

### `give_item`

Add an item to the player's bag, then play the item-get fanfare and show a box in the middle of the screen with the item's
icon, name and quantity (`POTION ×2`; a key item has no count) (`src/utilities/itemGet.js`). A key item plays its own
fanfare (`key_item_get`) and still shows its box. The script goes on once the box has gone: about 2.1 s later, 1.7 s for a
key item. An unknown item gets no fanfare.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `item` | string | ✅ | Item name (e.g. `"Potion"`, `"Pokéball"`, `"Bicycle"`) |
| `qty` | number | — | Quantity to give (default: 1) |

```json
{ "cmd": "give_item", "item": "Potion", "qty": 5 }
```

---

### `remove_item`

Remove one or more of an item from the player's bag (`bag/REMOVE_ITEM`), key items included: a key item is taken
whatever `qty` says, and unregistered if it was registered. Does nothing if the player doesn't have it.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `item` | string | ✅ | Item name |
| `qty` | number | — | Quantity to remove (default: 1) |

```json
{ "cmd": "remove_item", "item": "Oak's Parcel" }
```

---

### `set_flag`

Set a game flag to `true` or `false`.

A flag that stands for getting something that isn't a bag item (`FLAG_GETS` in `src/utilities/itemGet.js`: `has_pokedex`,
the Pokédex) plays the key-item fanfare and shows a box with its name (`POKéDEX`) when it first goes true. The script goes
on once the box has gone.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | ✅ | Flag name in `gameFlags` (e.g. `"has_running_shoes"`) |
| `value` | boolean | ✅ | `true` or `false`. Any other value is stored as a boolean (`!!value`): flags are on/off; use `set_var` for a number |

```json
{ "cmd": "set_flag", "key": "has_running_shoes", "value": true }
```

---

### `if_flag`

Branch on the current value of a game flag.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | ✅ | Flag name |
| `value` | any or any[] | — | Value(s) to compare against (default: `true`) |
| `comparison` | string | — | `eq` (default), `neq`, `in`, `nin`, or numeric `lt` / `lte` / `gte` / `gt` — the same modes as [`if_var`](#if_var) (no `var`) |
| `then` | command[] | — | Commands to run if the comparison passes |
| `else` | command[] | — | Commands to run if it does not |

```json
{
  "cmd": "if_flag",
  "key": "has_pokedex",
  "then": [{ "cmd": "text", "text": "Your Pokédex is looking great!" }],
  "else": [{ "cmd": "text", "text": "You don't have a Pokédex yet." }]
}
```

**Derived flags** — some keys aren't stored in `gameFlags` but are computed from game state when checked (`src/utilities/derivedFlags.js`). `set_flag` can't change them. `only_if` reads them too.

| Key | Values | Source |
|-----|--------|--------|
| `player_gender` | `"male"` / `"female"` | The chosen player sprite's `gender` in the active gameDef's `playerSprites` |
| `quests_enabled` | `true` / `false` | The gameDef's `quests` switch ([gameDef.md](gameDef.md)) |
| `quest:<id>` | `"none"` / `"available"` / `"active"` / `"done"` / `"failed"` | The quest's status ([Quests.md](Quests.md)) |
| `quest:<id>:stage` | number | The stage it is on from 0; -1 before it starts; the stage count once done |

Put the male text in `else` so unknown sprites fall back to it:

```json
{
  "cmd": "if_flag",
  "key": "player_gender",
  "value": "female",
  "then": [{ "cmd": "text", "text": "All girls dream of traveling." }],
  "else": [{ "cmd": "text", "text": "All boys leave home someday." }]
}
```

---

### `give_pokemon`

Add a Pokémon to the player's party, and mark its species seen and caught in the Pokédex. Does nothing if the party
is already full (6 Pokémon).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `species` | string | ✅ | Species name (e.g. `"bulbasaur"`, `"Eevee"`) or National Dex ID number |
| `level` | number | — | Level to give it at (default: 5) |
| `nickname` | string | — | Optional nickname |
| `shiny` | boolean | — | Whether it is shiny (default: false) |
| `from` | string | — | Who gives it. The Pokémon's original trainer (OT) is the gifter, not the player: its trainer ID and secret ID are fixed by this name, so the same gifter always gives the same OT. Default: the NPC running the script, else the map |
| `tid` / `sid` | number | — | Set the OT's trainer ID / secret ID directly (an in-game trade's fixed OT) |

```json
{ "cmd": "give_pokemon", "species": "eevee", "level": 25, "nickname": "Sparkle", "shiny": true, "from": "bill" }
```

In Tiled, use the `cmd-give_pokemon` class. It has `species`, `level`, `nickname`, `shiny` and `from`; a blank `from`
means the NPC. `tid` / `sid` are JSON-only, since a Tiled int field can't be left unset.

---

### `give_starter`

Add the active gameDef's starter to the party: entry `index` of `starterMon` (1-based), with the player as its
original trainer, and mark its species seen and caught in the Pokédex. Logs a warning and does nothing when the
gameDef has no `starterMon` or no entry at that index.
Emits `follower-pokemon-change` when it fills an empty party.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `index` | number | — | Which starter, 1-based (default: 1) |
| `level` | number | — | Level to give it at (default: 5) |

```json
{ "cmd": "give_starter", "index": 2, "level": 5 }
```

---


### `enable_input`

Re-enable player movement and interactions.

```json
{ "cmd": "enable_input" }
```

---

### `camera_follow_npc`

Move the camera to follow a named NPC. Use during scripted sequences where an NPC moves off-screen. Follow with `camera_follow_player` to return to normal tracking.

Instant — does not pause script execution.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | Exact character id: the NPC's Tiled object name, or the `name` it was spawned with (`"oak"`) |

```json
{ "cmd": "camera_follow_npc", "name": "oak" }
```

---

### `camera_follow_player`

Restore the camera to follow the player. Use after `camera_pan` or `camera_follow_npc` to return to normal tracking.

Instant — does not pause script execution.

```json
{ "cmd": "camera_follow_player" }
```

---

### `camera_pan`

Pan the camera to a tile coordinate or named anchor. Execution pauses until the pan is complete.

Use `anchor` (a named `location-anchor` object on the interactions layer) or raw `x`/`y` tile coordinates. The camera moves to the pixel centre of the target tile.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `x` | number | — | Target tile X (used when no anchor) |
| `y` | number | — | Target tile Y (used when no anchor) |
| `anchor` | string | — | `location-anchor` name; overrides `x`/`y` |
| `duration` | number | — | Pan duration in milliseconds (default: `500`) |

```json
{ "cmd": "camera_pan", "x": 10, "y": 8, "duration": 800 }
```

```json
{ "cmd": "camera_pan", "anchor": "boss_entrance", "duration": 1000 }
```

> Always follow a `camera_pan` sequence with `camera_follow_player` to restore player tracking.

---

### `darkness_enable`

Turn on the cave darkness overlay (the metaball-based light system normally activated on maps with `can_see: false`). Idempotent — does nothing if darkness is already active.

Existing `light` interactables on the map are auto-rebound to the overlay when this fires, so torches placed in Tiled keep punching through the dark.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `radius` | number | — | Initial player light radius in tiles (or pixels with `pixels: true`). Omit to keep the default. |
| `duration` | number | — | Tween duration in ms when fading the radius in. Default `0` (instant). |
| `pixels` | bool | — | When `true`, treat `radius` as raw pixels. Default `false` (tiles). |

```json
{ "cmd": "darkness_enable" }
```

```json
{ "cmd": "darkness_enable", "radius": 1.5, "duration": 800 }
```

Pauses script execution until the radius tween completes (or steps immediately if no `duration`).

---

### `darkness_disable`

Turn off the cave darkness overlay and detach the post-FX pipeline. Idempotent — does nothing if darkness is not active.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `duration` | number | — | Tween duration in ms; the player radius blooms outward to fully reveal the scene before the pipeline detaches. Default `0` (instant cut). |

```json
{ "cmd": "darkness_disable", "duration": 600 }
```

Pauses script execution until the bloom-out completes (or steps immediately if no `duration`).

---

### `darkness_set_radius`

Resize the player's darkness circle while darkness is active. No-op (with a console warning) if darkness is not currently enabled.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `radius` | number | ✓ | Target radius in tiles (or pixels with `pixels: true`). |
| `duration` | number | — | Tween duration in ms. Default `0` (instant). |
| `pixels` | bool | — | When `true`, treat `radius` as raw pixels. Default `false` (tiles). |

```json
{ "cmd": "darkness_set_radius", "radius": 5, "duration": 400 }
```

Pauses script execution until the tween completes (or steps immediately if no `duration`).

---

### `add_light`

Place a new pointlight on the scene. If darkness is active, the light is automatically registered with the overlay so it punches through the dark like a Tiled-placed torch.

The position offset matches the Tiled `light` object: horizontal centre of the tile, 1/4 down from the top.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✓ | Unique identifier — used by `set_light` and `remove_light`. Must not collide with an existing scene child name. |
| `x` | number | — | Tile X (or pixels with `pixels: true`). Default `0`. |
| `y` | number | — | Tile Y (or pixels with `pixels: true`). Default `0`. |
| `radius` | number | — | Light radius in pixels. Default `100`. |
| `intensity` | number | — | Light intensity. Default `0.2`. |
| `color` | string | — | Hex (`#rrggbb`, `0xrrggbb`, or `rrggbb`). Default `#ffffff`. |
| `attenuation` | number | — | Falloff. Default `0.06`. |
| `glow` | bool | — | If `true`, starts the pulsing tween (radius × 3, intensity × 2, 5s yoyo). Default `false`. |
| `pixels` | bool | — | When `true`, treat `x`/`y` as raw pixels. Default `false` (tiles). |

```json
{ "cmd": "add_light", "name": "campfire", "x": 14, "y": 9, "color": "#ffaa55", "radius": 120, "glow": true }
```

Instant — does not pause script execution.

---

### `remove_light`

Destroy a pointlight by name. Unregisters from the darkness overlay and kills any tweens (including the glow loop).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✓ | Light name to remove. |

```json
{ "cmd": "remove_light", "name": "campfire" }
```

Idempotent — warns to the console but does not abort the script if the named light isn't on the scene.

---

### `set_light`

Modify an existing pointlight. Numeric fields (`radius`, `intensity`, `attenuation`) optionally tween over `duration` ms; `color` is always applied instantly. Setting `glow` toggles the pulsing tween.

Any in-flight tween on the light (including a running glow) is killed before the new values are applied. If `glow` is omitted, the previous glow state is restored after the tween settles using the post-set radius/intensity as the new glow base.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✓ | Light name to modify. |
| `radius` | number | — | New radius in pixels. |
| `intensity` | number | — | New intensity. |
| `color` | string | — | Hex; same formats as `add_light`. Applied instantly. |
| `attenuation` | number | — | New attenuation. |
| `glow` | bool | — | Force glow on (`true`) or off (`false`). Omit to keep current state. |
| `duration` | number | — | Tween duration in ms for numeric fields. Default `0` (instant). |

```json
{ "cmd": "set_light", "name": "campfire", "radius": 200, "intensity": 0.4, "duration": 800 }
```

```json
{ "cmd": "set_light", "name": "campfire", "color": "#3366ff", "glow": false }
```

Pauses script execution until the tween completes (or steps immediately if no `duration` and no numeric tween fields).

---

### `disable_input`

Disable player movement and interactions. Use before scripted movement sequences. Always pair with `enable_input` at the end.

A `map_enter` script that starts as the player warps in keeps input off until it ends: the warp's fade-in gives control back only when no script is running on the map (`GameMap.loadMap`, `scene._scriptRunners`).

```json
{ "cmd": "disable_input" }
```

---

### Common movement options

Every `move_*` and `walk_*` command (`move_player`, `move_npc`, `walk_to_char`, `walk_warp_continue`) accepts these optional fields:

| Field | Type | Description |
|-------|------|-------------|
| `speed` | number | Tiles/sec for this move (e.g. `10` for fast scripted exits, `2` for ceremonial slow walks). Not auto-restored after the move — `move_player` does snap the player back to `4` on its next call. |
| `noclip` | boolean | If `true`, the character ignores tile collision (walls, ledges) for the move. Most useful with `path` mode — pathfind mode evaluates routes against static map data and largely ignores the runtime toggle. Standard pattern for "fly off-screen and disappear" cutscenes. Like `speed`, not auto-restored. |

A path step that's blocked stops the rest of the path automatically (no infinite hangs on bad steps), so the common pattern is `noclip:true` + an over-long path — once the character truly didn't move, the remaining steps short-circuit.

---

### `move_player`

Move the player to a tile coordinate or along an explicit step-by-step path. Execution pauses until they arrive. Works correctly even when `disable_input` is active.

In pathfind mode an unreachable target is approached as closely as possible, and the script continues once the player stops. If the player already stands on the target the script continues at once (still applying the anchor's facing).

Two modes:

**Pathfind mode** — GridEngine finds a route to the target tile automatically.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `x` | number | ✅* | Target tile X |
| `y` | number | ✅* | Target tile Y |
| `anchor` | string | — | Name of any object on the `interactions` layer; overrides `x`/`y` and applies its `facing-direction` property on arrival |
| `speed` / `noclip` | — | — | See [Common movement options](#common-movement-options) |

*Required unless `path` is provided.

```json
{ "cmd": "move_player", "x": 5, "y": 12 }
```

**Path mode** — Walk tile-by-tile in the given directions. Use this for choreographed cinematic movement.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `path` | string[] | ✅* | Ordered list of directions: `"up"`, `"down"`, `"left"`, `"right"` |
| `speed` / `noclip` | — | — | See [Common movement options](#common-movement-options) |

```json
{ "cmd": "move_player", "path": ["up", "up", "left", "left", "down"] }
```

If a step is blocked by a wall or character, that step is skipped and the next direction is attempted.

---

### `move_npc`

Move a named NPC to a tile coordinate or along an explicit path. The NPC's Tiled object **name** property must match. Execution pauses until they arrive.

Two modes:

**Pathfind mode**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `character` | string | ✅ | The NPC's Tiled object name |
| `x` | number | ✅* | Target tile X |
| `y` | number | ✅* | Target tile Y |
| `anchor` | string | — | Name of any object on the `interactions` layer; overrides `x`/`y` and applies its `facing-direction` property on arrival |
| `strategy` | string | — | `noPathFoundStrategy` passed to GridEngine: `CLOSEST_REACHABLE` (default), `RETRY`, or `STOP` |
| `speed` / `noclip` | — | — | See [Common movement options](#common-movement-options) |

```json
{ "cmd": "move_npc", "character": "oak", "x": 8, "y": 10 }
```

**Path mode**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `character` | string | ✅ | The NPC's Tiled object name |
| `path` | string[] | ✅* | Ordered list of directions |
| `speed` / `noclip` | — | — | See [Common movement options](#common-movement-options) |

```json
{ "cmd": "move_npc", "character": "oak", "path": ["down", "down", "right"] }
```

Example flyaway (Mt Moon Zubats):

```json
{
  "cmd": "move_npc",
  "character": "MtMoonF1Zubat1",
  "speed": 10,
  "noclip": true,
  "path": ["right", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right"]
}
```

---

### `wait`

Pause script execution for a fixed number of milliseconds, then continue automatically. No player input is required.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `duration` | number | — | Milliseconds to wait (default: `0`) |

```json
{ "cmd": "wait", "duration": 1000 }
```

Useful for dramatic pauses between lines, or to let an animation finish before the next command fires.

---

### `wait_input`

Pause execution until the player presses the confirm button (Z / Enter / A).

```json
{ "cmd": "wait_input" }
```

Useful for brief pauses between lines that don't need a full textbox, or for cinematic beats.

---

### `set_var`

Set a map variable. Variables are scoped to the current map scene and persist across re-entries for the lifetime of the save file (stored in `mapVars`). They are **not** global — a variable set in `ProfessorLab` is not visible in `Route1`. Use `set_flag` for global persistence across all maps.

Map variables are readable by `if_var`, `only_if` conditions with `type: "variable"` or `key`-based flag checks on Tiled objects, and the `if_variant` command.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | ✅ | Variable name |
| `value` | any | ✅ | Value to store |

```json
{ "cmd": "set_var", "key": "lock_lab", "value": true }
```

---

### `random_var`

Set a map variable to a randomly chosen value from a list. The values can be supplied inline or read from another map variable.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | ✅ | Variable name to write the picked value into |
| `values` | any[] | ✅* | Array of candidates to pick from |
| `values_var` | string | — | Name of a map variable holding the candidates array. When set, `values` is ignored. |

\* `values` is required unless `values_var` is provided.

```json
{ "cmd": "random_var", "key": "switch2", "values": ["2", "6", "11"] }
```

Read values from a map variable (useful inside [script templates](#script-templates)):

```json
{ "cmd": "random_var", "key": "switch2", "values_var": "neighbors" }
```

---

### `if_var`

Branch on the current value of a map variable (set via `set_var`). `eq`/`neq`/`in`/`nin` use loose equality (`==`); `lt`/`lte`/`gte`/`gt` compare as numbers.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | ✅ | Variable name |
| `value` | any or any[] | ✅ | Value(s) to compare against |
| `comparison` | string | — | Comparison mode (see below). Default: `"eq"` |
| `then` | command[] | — | Commands to run if the comparison passes |
| `else` | command[] | — | Commands to run if it does not |

**Comparison modes:**

| Mode | Behaviour |
|------|-----------|
| `"eq"` | Passes if `mapVars[key] == value` (loose equality). Default. |
| `"neq"` | Passes if `mapVars[key] != value`. |
| `"in"` | `value` is an array. Passes if the variable matches **any** entry (loose). |
| `"nin"` | `value` is an array. Passes if the variable matches **none** of the entries. |
| `"var"` | Treats `value` as the name of **another** map variable. Looks up its runtime value and compares with `eq`. |
| `"lt"` / `"lte"` / `"gte"` / `"gt"` | Numeric: passes if `mapVars[key]` is less than / at most / at least / greater than `value`. Numeric strings count as numbers, an unset or empty variable counts as `0`, and `true`/`false` count as `1`/`0`. A non-numeric value on either side fails. |

```json
{
  "cmd": "if_var",
  "key": "lock_lab",
  "value": true,
  "then": [{ "cmd": "text", "text": "The lab is locked down." }],
  "else": [{ "cmd": "text", "text": "Welcome to the lab!" }]
}
```

Check whether a variable is one of several values:

```json
{
  "cmd": "if_var",
  "key": "switch1",
  "value": ["3", "7", "12"],
  "comparison": "in",
  "then": [{ "cmd": "text", "text": "Match!" }]
}
```

Compare two map variables against each other:

```json
{
  "cmd": "if_var",
  "key": "bin_id",
  "value": "switch1",
  "comparison": "var",
  "then": [{ "cmd": "text", "text": "This bin is switch 1!" }]
}
```

---

### `if_variant`

Branch on the current map variant string (set on the warp tile's `warp-variant` property, or the `variant` of `warp_player` / `walk_warp_continue` / `warp_to_variant`, when the player entered this scene). Useful inside shared maps (Pokémon Center, Gym) to run different logic per town. The variant is saved with the game (`mapVariant`), and continuing a save restarts the map with it (`savedStartParams` in `src/data/gameState.js`).

If the scene has no variant set, `"eq"` comparisons fail and `"neq"` comparisons pass.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `value` | string or string[] | ✅ | Variant string(s) to match against |
| `comparison` | string | — | `"eq"` — variant is in the list (default). `"neq"` — variant is not in the list |
| `then` | command[] | — | Commands to run if the comparison passes |
| `else` | command[] | — | Commands to run if it does not |

```json
{
  "cmd": "if_variant",
  "value": "pallet",
  "then": [{ "cmd": "text", "text": "Welcome to Pallet Town's Pokémon Center!" }],
  "else": [{ "cmd": "text", "text": "Welcome to the Pokémon Center!" }]
}
```

Match multiple variants in one check by passing an array:

```json
{
  "cmd": "if_variant",
  "value": ["pallet", "viridian"],
  "then": [{ "cmd": "text", "text": "You're in the south!" }]
}
```

---

### `if_facing`

Branch on a character's current facing direction.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `direction` | string | ✅ | One of `up`, `down`, `left`, `right` |
| `target` | string | — | Character id to check (default: `"player"`) |
| `then` | command[] | — | Commands to run if the character is facing that direction |
| `else` | command[] | — | Commands to run if not |

```json
{
  "cmd": "if_facing",
  "direction": "up",
  "then": [{ "cmd": "text", "text": "You're looking north!" }],
  "else": [{ "cmd": "text", "text": "Turn north first." }]
}
```

To match multiple directions, nest `if_facing` inside `else`:

```json
{
  "cmd": "if_facing", "direction": "left",
  "then": [...],
  "else": [{
    "cmd": "if_facing", "direction": "up",
    "then": [...],
    "else": [...]
  }]
}
```

---

### `if_has_item`

Branch on whether the player currently owns a named item. Checks all four bag sections: items, Pokéballs, TMs, and key items.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `item` | string | ✅ | Item name to check |
| `qty` | number | — | How many the bag must hold (default 1) |
| `then` | command[] | — | Commands to run if the item is in the bag |
| `else` | command[] | — | Commands to run if it is not |

```json
{
  "cmd": "if_has_item",
  "item": "HM Surf",
  "then": [{ "cmd": "text", "text": "You already have Surf." }],
  "else": [
    { "cmd": "give_item", "item": "HM Surf" },
    { "cmd": "text", "text": "You received HM Surf!" }
  ]
}
```

---

### `if_npc_at`

Branch on whether a named NPC (or overworld Pokémon) is currently at a specific tile position.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | GridEngine character id to check |
| `anchor` | string | — | `location-anchor` name (preferred over raw coordinates) |
| `x` | number | — | Tile X to check (used when no anchor) |
| `y` | number | — | Tile Y to check (used when no anchor) |
| `then` | command[] | — | Commands to run if the NPC is at that position |
| `else` | command[] | — | Commands to run if not |

```json
{
  "cmd": "if_npc_at",
  "name": "farfetchd",
  "anchor": "farfetchd_start",
  "then": [{ "cmd": "move_npc", "character": "farfetchd", "anchor": "farfetchd_next" }],
  "else": [{ "cmd": "text", "text": "Farfetch'd isn't there." }]
}
```

> Anchors are any named object on the `interactions` layer. Use them to keep coordinate changes in Tiled rather than embedded in script strings.

---

### `heal_party`

Restore all party Pokémon to full HP and PP (equivalent to a Pokémon Center heal).

```json
{ "cmd": "heal_party" }
```

---

### `open_shop`

Show "How may I help you?" and a BUY / SELL / CANCEL prompt. BUY emits `shop-open` with the item list and waits for
`shop-close`. SELL only says "I can't do that yet.". CANCEL continues the script.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `items` | string[] | — | Item ids or names for sale. Default: the world's default mart stock (`items.js`) |

```json
{ "cmd": "open_shop", "items": ["poke_ball", "potion", "antidote"] }
```

---


### `move_to_box`

Move a party Pokémon to box storage by party slot index. The Pokémon is removed from the party and appended to the box array. No withdraw command exists yet.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slot` | number | — | Party slot to move (0-indexed, default: 0) |

```json
{ "cmd": "move_to_box", "slot": 0 }
```

---

### `if_party_count`

Branch based on the number of Pokémon currently in the party.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `count` | number | ✅ | Number to compare against |
| `comparison` | string | — | Comparison: `lt`, `lte`, `eq`, `neq`, `gte`, `gt` (default: `eq`). `in` / `nin` from the `compare-op` enum always fail here |
| `then` | command[] | — | Commands to run if the comparison is true |
| `else` | command[] | — | Commands to run if the comparison is false |

```json
{
  "cmd": "if_party_count",
  "comparison": "lt",
  "count": 6,
  "then": [{ "cmd": "give_pokemon", "species": "pikachu", "level": 10 }],
  "else": [{ "cmd": "text", "text": "Your party is full!" }]
}
```

---

### `teach_move`

Trigger the full interactive move-learning flow for a party Pokémon. Script execution pauses until the player completes the UI.

- If the Pokémon has fewer than 4 moves, it learns the move automatically and a textbox confirms.
- If all 4 slots are full, the player is asked YES/NO whether to forget a move. If YES, they pick which move to replace. If NO or CANCEL, the move is not learned.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slot` | number | — | Party slot (0-indexed, default: 0) |
| `move` | string | ✅ | Move name (e.g. `"Ember"`, `"Surf"`) |
| `pp` | number | — | Move PP max (default: 30) |

```json
{ "cmd": "teach_move", "slot": 0, "move": "Surf", "pp": 15 }
```

---

### `walk_warp_continue`

Walk a character to a tile in the **current** map, then fade out, transition to another map, and resume the remaining script commands once the destination map is fully loaded. All commands after `walk_warp_continue` run on the new scene — NPCs, flags, and characters are resolved against that scene.

`walk_x`/`walk_y` are tile coordinates in the **current** map for the walk target. `anchor` is the `warpLocation` name on the **destination** map that controls where the player spawns. These are separate concerns — `anchor` does not affect the walk destination.

If `walk_x`/`walk_y` are omitted, or the character/gridEngine are unavailable, the warp fires immediately with no walking.

NPCs already defined in the destination map's Tiled data are ready when the script resumes. If the script needs an NPC that is not in the destination map's Tiled data, add `spawn_npc` as the first command after `walk_warp_continue`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `map` | string | ✅ | Destination scene key |
| `walk_x` | number | — | Tile X in the **current** map to walk to before warping |
| `walk_y` | number | — | Tile Y in the **current** map to walk to before warping |
| `anchor` | string | — | `warpLocation` name on the **destination** map; overrides `x`/`y` for spawn placement |
| `target` | string | — | Character that walks (default: `"player"`) |
| `x` | number | — | Spawn tile X on destination (used if no `anchor`) |
| `y` | number | — | Spawn tile Y on destination (used if no `anchor`) |
| `layer` | string | — | Char layer on destination (default: `"ground"`) |
| `variant` | string | — | Map variant for the destination, as in [`warp_player`](#warp_player) |
| `speed` / `noclip` | — | — | See [Common movement options](#common-movement-options). Applies only to the pre-warp walk on the current map |

```json
[
  { "cmd": "disable_input" },
  { "cmd": "text", "text": "Follow me!" },
  { "cmd": "walk_warp_continue", "map": "ProfessorLab", "anchor": "PalletTownEntry", "walk_x": 84, "walk_y": 292 },
  { "cmd": "face_char", "character1": "oak", "character2": "player" },
  { "cmd": "text", "text": "Welcome to my lab!" },
  { "cmd": "enable_input" }
]
```

```json
{ "cmd": "walk_warp_continue", "map": "ProfessorLab", "anchor": "PalletTownEntry", "walk_x": 84, "walk_y": 292, "target": "player" }
```

---

### `warp_npc`

Instantly teleport an NPC to a tile position. No fade, no movement — the NPC snaps directly to the destination. Use `anchor` (a named object on the interactions layer) or raw `x`/`y` coordinates.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `character` | string | ✅ | Exact character id (Tiled object name or spawn name) |
| `anchor` | string | — | Named object on the interactions layer; overrides `x`/`y` |
| `x` | number | — | Target tile X (used if no anchor) |
| `y` | number | — | Target tile Y (used if no anchor) |

```json
{ "cmd": "warp_npc", "character": "oak", "anchor": "lab_desk" }
```

```json
{ "cmd": "warp_npc", "character": "oak", "x": 10, "y": 4 }
```

---

### `warp_player`

Fade out and transition the player to another map. Commands after this one carry on in the destination map (not if the player ends up somewhere else).

Use `anchor` (a named `warpLocation` object on the destination map) for precise placement, or raw `x`/`y`/`layer` coordinates.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `map` | string | ✅ | Destination scene key (e.g. `"HeroHouseF1"`, `"Route1"`) |
| `anchor` | string | — | `warpLocation` name on the destination map; overrides `x`/`y` |
| `x` | number | — | Target tile X (used if no anchor) |
| `y` | number | — | Target tile Y (used if no anchor) |
| `layer` | string | — | Char layer on destination (default: `"ground"`) |

```json
{ "cmd": "warp_player", "map": "ProfessorLab", "anchor": "entrance" }
```

```json
{ "cmd": "warp_player", "map": "Route1", "x": 12, "y": 5 }
```

---

### `warp_to_variant`

Fade out, restart the current map with another variant, and fade back in with the player exactly where they were: same tile, layer and facing (bike / surf state carry over as on any warp). Use it to change a map's state in place, e.g. switch a town to its `night` variant after a cutscene, and let the map's `only_if` / [`if_variant`](#if_variant) content pick up the change.

The position is read once the screen is black, so a player who was mid-step lands first. Commands after this one carry on in the restarted map.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `variant` | string | ✅ | The variant to switch to; `""` goes back to the map's base (no variant) |

```json
{ "cmd": "warp_to_variant", "variant": "night" }
```

```json
{ "cmd": "warp_to_variant", "variant": "" }
```

---

### `teleport_to_pokecenter`

Instantly warp the player to their last saved heal location (set when using a Pokémon Center). Falls back to a default world position if the player has never healed.

Does **not** restore party HP — add a `heal_party` command before or after if needed.

```json
{ "cmd": "teleport_to_pokecenter" }
```

---

### `fade_in`

Fade the screen in from black. Execution pauses until the fade is complete.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `duration` | number | — | Fade duration in milliseconds (default: `500`) |

```json
{ "cmd": "fade_in" }
```

```json
{ "cmd": "fade_in", "duration": 1000 }
```

---

### `fade_out`

Fade the screen out to black. Execution pauses until the fade is complete.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `duration` | number | — | Fade duration in milliseconds (default: `500`) |

```json
{ "cmd": "fade_out" }
```

```json
{ "cmd": "fade_out", "duration": 800 }
```

> For full scene transitions use `warp_player`. Use `fade_out` / `fade_in` for blackouts within a single scene, e.g. to disguise a teleport or cover a dramatic cut.

---

### `escape_rope`

Return the player to the last outdoor tile they walked on. Falls back to the last heal location, then the default world position if neither is available.

Use on cave or dungeon exit scripts. The outdoor location is tracked automatically on every tile step — no setup required.

Also semantically equivalent to the HM **Dig**.

```json
{ "cmd": "escape_rope" }
```

---

### `spawn_npc`

Dynamically add an NPC to the scene at runtime. The NPC is fully live — it participates in GridEngine collisions, can be targeted by `move_npc`, `show_exclamation`, and `knockback`, and walks/spins if you configure it to. If the texture isn't cached yet, it loads asynchronously and a placeholder is shown briefly.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | NPC id. Must be unique in the scene. Reference in later commands by this name. |
| `texture` | string | ✅ | Sprite texture key (same keys used by Tiled `overworld-texture` property) |
| `x` | number | — | Spawn tile X (ignored if `anchor` is set) |
| `y` | number | — | Spawn tile Y (ignored if `anchor` is set) |
| `anchor` | string | — | Name of any object on the `interactions` layer; overrides `x`/`y` and sets initial facing from its `facing-direction` property |
| `facing` | string | — | Initial facing direction: `up`, `down`, `left`, `right` (default: `down`; overridden by anchor) |
| `trigger` | object | — | `{ script, trigger, once }`: the NPC's own script and how it starts (`trigger`, default `interact`). It runs on every interaction unless `once` is `true` (then once per save) |
| `script` | list | — | Shorthand for an `interact` script that runs on every interaction (ignored when `trigger` is set) |

```json
{ "cmd": "spawn_npc", "name": "rival", "texture": "blue", "x": 10, "y": 8, "facing": "down" }
```

```json
{ "cmd": "spawn_npc", "name": "rival", "texture": "blue", "anchor": "rival-spawn" }
```

> The spawned NPC's id is exactly its `name`; reference it the same way in other commands (`"name": "rival"`, `"character": "rival"`). If a character with that id already exists on the map, `spawn_npc` warns and skips.

---

### `remove_npc`

Remove a named NPC from the scene. Destroys the sprite, deregisters the character from GridEngine, and frees it from the scene's character map. After this command, the NPC can no longer be targeted by any other command.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | Exact character id: the NPC's Tiled object name, or the `name` it was spawned with (`"oak"`) |

```json
{ "cmd": "remove_npc", "name": "oak" }
```

> Commonly paired with `spawn_npc` for NPCs that only exist during a cutscene.

---

### `spawn_pkmn`

Add an overworld Pokémon (the `pokemon` plugin's kind, like a `pkmn` object) to the scene at runtime. It does not
collide or wander.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | Its id in the scene |
| `texture` | string / number | — | National Dex number, species name, or `"RNG"` for a random one |
| `x` / `y` | number | — | Spawn tile (ignored if `anchor` is set) |
| `anchor` | string | — | Name of an object on the `interactions` layer; overrides `x`/`y` and sets the facing from its `facing-direction` |
| `facing` | string | — | `up`, `down`, `left`, `right` (default: `down`; overridden by anchor) |
| `shiny` | boolean | — | Use the shiny sprite (default: false) |
| `script` | array | — | Commands to run after its dialogue, like a `pkmn` object's `script` |
| `trigger` | object | — | `{ "script": [...], "trigger": "interact" }` instead of `script`, to set the script trigger |

```json
{ "cmd": "spawn_pkmn", "name": "farfetchd", "texture": "farfetchd", "anchor": "duck-spawn" }
```

---

### `flock`

Fly a V-formation of Pokémon across the map. The leader starts on the origin tile and the others trail behind it.
The birds are removed once they are all off the map. The script carries on at once.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `species` | string | — | Species name (default: `"pidgey"`) |
| `count` | number | — | Number of birds (default: 5) |
| `direction` | string | — | `up`, `down`, `left`, `right`. Default: the anchor's `facing-direction`, else `right` |
| `x` / `y` | number | — | Origin tile (ignored if `anchor` is set) |
| `anchor` | string | — | Name of an object on the `interactions` layer to start from |
| `name` | string | — | Id for the flock (default: generated) |

```json
{ "cmd": "flock", "species": "spearow", "count": 7, "anchor": "flock-start", "direction": "left" }
```

---


### `walk_to_char`

Move one character to stand adjacent to another character. Execution pauses until the character arrives (or movement is blocked). The moving character faces the target on arrival.

Both character names are exact character ids: the Tiled object name, a spawn `name`, or `"player"`. No prefix is guessed.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `character1` | string | ✅ | The character that moves |
| `character2` | string | ✅ | The target character to walk toward |
| `side` | string | ✅ | Which side of `character2` to stand on: `up`, `down`, `left`, `right`. `character1` faces the opposite direction on arrival |
| `speed` / `noclip` | — | — | See [Common movement options](#common-movement-options) |

```json
{ "cmd": "walk_to_char", "character1": "oak", "character2": "player", "side": "down" }
```

> Stops cleanly if the destination is unreachable. If `character1` is already at the target tile, movement is skipped and the script continues immediately.

---

### `movement_behavior`

Change an NPC's movement behaviour at runtime. Takes effect immediately — the NPC will start (or stop) tracking the target on the very next movement step.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `character1` | string | ✅ | Exact character id (`"oak"`) |
| `value` | string | ✅ | `match-movement` — copy target's direction. `mirror-move` — move opposite. `follow` — walk onto the tile the target just vacated (Gen 2-style breadcrumb trail). `none` — disable (also cancels an active follow) |
| `character2` | string | — | Character to track (default: `"player"`). For `follow`, this is the leader |

```json
{ "cmd": "movement_behavior", "character1": "oak", "value": "match-movement" }
```

```json
{ "cmd": "movement_behavior", "character1": "oak", "value": "mirror-move", "character2": "player" }
```

```json
{ "cmd": "movement_behavior", "character1": "oak", "value": "follow", "character2": "player" }
```

```json
{ "cmd": "movement_behavior", "character1": "oak", "value": "none" }
```

`follow` uses the same breadcrumb mechanism as the player's walking Pokémon: as the leader starts each step, the follower starts walking onto the tile the leader is leaving, at the leader's speed, so the two move together one tile apart. While following, the follower doesn't collide with characters (GridEngine keeps the leader's old tile blocked until its step ends); tiles still block it, and it waits while its path is blocked. To cancel an active follow, run the same command with `value: "none"`, which gives the follower back its speed and collisions.

---

### `look`

Turn a character to face a cardinal direction. Executes instantly with no animation pause.

Tiled and the world editor name this command `look-npc` (`cmd-look-npc`); the runner treats `look-npc` as `look`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `direction` | string | ✅ | `up`, `down`, `left`, or `right` |
| `target` | string | — | Character id (default: `"player"`) |

```json
{ "cmd": "look", "direction": "up" }
```

```json
{ "cmd": "look", "target": "oak", "direction": "down" }
```

---

### `face_char`

Turn one character to face another. Resolves the dominant cardinal direction between them. Executes instantly with no animation pause.

Both character names are exact character ids: the Tiled object name, a spawn `name`, or `"player"`. No prefix is guessed.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `character1` | string | ✅ | The character that turns |
| `character2` | string | ✅ | The character to face toward |

```json
{ "cmd": "face_char", "character1": "oak", "character2": "player" }
```

---

### `bgm_start`

Start background music by its registry key (`SOUND_REGISTRY.bgm`, see [Audio.md](Audio.md)). Loads the file if not already cached, then plays it on the BGM channel. Any BGM already playing cross-fades into it (1 s); the same track restarts. Executes instantly and continues the script.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | ✅ | BGM registry key (e.g. `"pallet"`, `"bicycle"`, `"battle_trainer"`) |
| `loop` | boolean | — | Whether to loop (default: `true`) |
| `fade` | number | — | Cross-fade length in ms (default: `1000`); `0` cuts straight over |

```json
{ "cmd": "bgm_start", "key": "pallet" }
```

```json
{ "cmd": "bgm_start", "key": "evolution", "loop": false }
```

```json
{ "cmd": "bgm_start", "key": "prof_oak_theme", "fade": 0 }
```

---

### `bgm_stop`

Stop the currently playing background music. Executes instantly and continues the script.

```json
{ "cmd": "bgm_stop" }
```

---

### `play_sound`

Play a sound effect or music track by its Phaser asset key. Executes instantly and continues the script without waiting for the sound to finish.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | ✅ | Phaser sound key (must be preloaded in the scene) |
| `loop` | boolean | — | Whether to loop the sound (default: `false`; `true` on the BGM channel) |
| `channel` | string | — | `"sfx"` (default) or `"bgm"`: play it as the music track, replacing the current BGM |
| `fade` | number | — | BGM channel only: cross-fade length in ms (default: `1000`); `0` cuts straight over |

```json
{ "cmd": "play_sound", "key": "fanfare" }
```

```json
{ "cmd": "play_sound", "key": "bgm_oak_lab", "loop": true }
```

---

### `stop_sound`

Stop a playing sound by key, or stop all currently playing sounds if `key` is omitted.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `key` | string | — | Sound key to stop. Omit to stop all sounds |

```json
{ "cmd": "stop_sound", "key": "bgm_oak_lab" }
```

```json
{ "cmd": "stop_sound" }
```

---

### `show_exclamation`

Play the trainer-spotted `!` animation above a character's head. Execution pauses for ~700 ms until the animation completes, then continues.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `target` | string | — | Character id to show the animation above (default: `"player"`) |

```json
{ "cmd": "show_exclamation", "target": "oak" }
```

---

### `parallel`

Run a list of sub-scripts concurrently. The parent script resumes only after every branch has finished. Use this for "play multiple time-based commands at once" — e.g. all three Mt Moon Zubats popping their `!` exclamation simultaneously instead of sequentially.

Each branch is its own command queue with full ScriptRunner semantics — branches can contain `if_flag`, `yes_no`, nested `parallel`, anything else. Branches share the scene with the parent (and with each other), so don't have two branches mutate the same character at the same time.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `branches` | command[] \| branch[] \| command[][] | ✅ | Sub-scripts to run concurrently — see authoring forms below |

**Three authoring forms** are accepted; pick whichever fits the situation:

1. **Shorthand (Tiled-friendly)** — each entry is a single command, run as its own one-command branch. Best for the common "fire N independent things at once" case:

   ```json
   {
     "cmd": "parallel",
     "branches": [
       { "cmd": "show_exclamation", "target": "MtMoonF1Zubat1" },
       { "cmd": "show_exclamation", "target": "MtMoonF1Zubat2" },
       { "cmd": "show_exclamation", "target": "MtMoonF1Zubat3" }
     ]
   }
   ```

2. **`branch` wrapper class (Tiled-friendly)** — for branches that need multiple commands. Each entry is a `branch` instance with a `commands` list. Tiled lets you author this directly because nothing in the chain is an array-of-arrays:

   ```json
   {
     "cmd": "parallel",
     "branches": [
       { "commands": [ { "cmd": "fade_out" }, { "cmd": "play_sound", "key": "door" } ] },
       { "commands": [ { "cmd": "text", "text": "The door slams shut!" } ] }
     ]
   }
   ```

3. **Raw nested arrays (JSON-only)** — convenient when authoring scripts directly in code or tests. Tiled cannot author this form (its UI has no array-of-arrays type) and will flatten it on save:

   ```json
   {
     "cmd": "parallel",
     "branches": [
       [ { "cmd": "fade_out" }, { "cmd": "play_sound", "key": "door" } ],
       [ { "cmd": "text", "text": "The door slams shut!" } ]
     ]
   }
   ```

Three exclamations in `parallel` finish in ~700 ms (one animation duration) instead of ~2100 ms sequentially.

---

### `call_script`

Call a named [script template](#script-templates). Before branching into the template, any `args` are written into `mapVars`, making them available to commands inside the template via `if_var`, `random_var values_var`, etc.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `script` | string | ✅ | Name of a `script-template` object on the `scripts` layer |
| `args` | object | — | Key-value pairs to write into `mapVars` before executing the template |

```json
{
  "cmd": "call_script",
  "script": "bin_check",
  "args": { "bin_id": "1", "neighbors": ["2", "6"] }
}
```

The template is deep-cloned and normalized before execution, so calling the same template multiple times (even concurrently via `parallel`) is safe.

> See [Script templates](#script-templates) below for how to define templates.

---

### `show_placeable`

Show a named placeable object (defined on the `placeables` layer), optionally repositioning it first.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | Placeable object name |
| `anchor` | string | — | Anchor name for the new position (preferred over raw coordinates) |
| `x` | number | — | Tile X (used when no anchor) |
| `y` | number | — | Tile Y (used when no anchor) |

```json
{ "cmd": "show_placeable", "name": "laser", "anchor": "laser_pos" }
```

---

### `hide_placeable`

Hide a named placeable object.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | Placeable object name |

```json
{ "cmd": "hide_placeable", "name": "laser" }
```

---

### `move_placeable`

Move a visible placeable object to a new position.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | ✅ | Placeable object name |
| `anchor` | string | — | Anchor name for the target position |
| `x` | number | — | Tile X (used when no anchor) |
| `y` | number | — | Tile Y (used when no anchor) |

```json
{ "cmd": "move_placeable", "name": "laser", "anchor": "laser_stage1" }
```

---

### `start_battle`

Initiate a battle. Execution pauses until the battle ends (`battle-complete`), then the script resumes.

The outcome is stored in the map variable `battle_result`: `"won"`, `"run"`,
`"lost"` or `"caught"`. Branch on it with `if_var`. For example, a static
Pokémon disappears unless the player blacked out:

```json
[
  { "cmd": "start_battle", "type": "wild", "team": [{ "species": "zapdos", "level": 50 }] },
  { "cmd": "if_var", "key": "battle_result", "comparison": "neq", "value": "lost", "then": [
    { "cmd": "set_flag", "key": "hide_zapdos", "value": true },
    { "cmd": "remove_npc", "name": "PowerPlantZapdos" }
  ] }
]
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `type` | string | — | `"wild"` or `"trainer"` (default: `"wild"`) |
| `use-ai` | enum | — | Trainer-class AI (matches the Tiled trainer `use-ai` property). One of: `wild`, `trainer`, `gym_leader`, `elite_four`, `champions`, `gen_1`, `gen_2`, `gen_3`, `gen_4`, `gen_5`, `gen_6`, `gen_7`, `gen_8`. Unknown values warn and fall back to the default. Default: `"wild"` for wild, `"trainer"` for trainer |
| `team` | object[] | ✅ | Pokémon specs. Wild battles use only the first entry; trainers use up to 6 |
| `name` | string | — | Trainer name (trainer only; default: `"Rival"`) |
| `battle_texture` | string | — | Trainer battle sprite key, matching the Tiled `battle-texture` property (trainer only) |
| `pre_fight_text` | string \| string[] | — | Line the trainer says in battle once both leads are out, before the first turn (trainer only) |
| `mid_fight_text` | string \| string[] | — | The trainer's "last Pokémon" line: said as they send out their last Pokémon, or, with a one-Pokémon team, when it falls to ¼ HP (trainer only) |
| `first_down_text` | string \| string[] | — | Said the first time one of the trainer's Pokémon faints, unless it was their last (trainer only) |
| `last_switch_in_text` | string \| string[] | — | Said as the trainer sends out their last Pokémon. Overrides `mid_fight_text` there (trainer only) |
| `last_low_hp_text` | string \| string[] | — | Said when the trainer's last Pokémon falls to ¼ HP or less. Overrides `mid_fight_text` there (trainer only) |
| `post_defeat_text` | string \| string[] | — | Line shown after the player wins, before returning to the map (trainer only) |
| `won_fight_text` | string \| string[] | — | Line the trainer says when the player loses, shown before the black-out warp to the last heal location (trainer only) |
| `items` | object[] | — | Items the trainer's AI may use in battle: `inventory-entry` entries (`name`, `qty`), at most 4 items in all, each used once. For example the Champion's `[{ "name": "full_restore", "qty": 4 }]`. Allowed: HP items, Full Restore, status cures, X items, Dire Hit, Guard Spec. Anything else (balls, revives, PP items) is dropped with a warning. When the AI uses them: see "Trainer items" in the battle repo's `docs/AI.md`. The AI must have the `items` flag, which `trainer`, `gym_leader`, `elite_four`, `champions` and `gen_1`–`gen_8` all have (trainer only) |
| `can_lose` | boolean | — | A battle the story carries on from (FRLG's first rival battle in Oak's lab). A loss isn't a white-out: no "whited out" text, no money lost, no warp. The party is healed and the script goes on, with `battle_result` `"lost"`. Default: `false` |
| `tutorial` | boolean | — | Marks this as a tutorial battle. `battle-complete` skips `party/SYNC_AFTER_BATTLE`, `bag/SYNC_AFTER_BATTLE`, prize money, and the evolution queue so the real save is untouched. Default: `false` |
| `force_catch` | boolean | — | Any ball thrown at a live wild target catches on the first shake, regardless of ball type or the Gen 3 formula. Default: `false` |
| `scripted_actions` | object[] | — | Per-turn scripted player actions for an autopilot tutorial. See below. |
| `player_override` | object | — | Replace the player-side trainer with a stand-in team and inventory that exist only for this battle. Uses `gameState.party` and the real bag when omitted. See below. |

**Team entry fields:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `species` | string or number | ✅ | Species name (e.g. `"pikachu"`) or National Dex ID |
| `level` | number | — | Level (default: 5) |
| `moves` | string[] | — | Up to 4 move names. Omit to auto-fill from the FRLG learnset |
| `nature` | string | — | Nature name (default: random) |
| `gender` | string | — | `"MALE"` or `"FEMALE"` (default: random) |
| `ability` | object | — | `{ name: "..." }` (default: `{ name: "none" }`) |
| `ivs` | object | — | `{ hp, attack, defense, "special-attack", "special-defense", speed }` (default: random 0–31) |
| `evs` | object | — | Same shape as `ivs` (default: all 0) |
| `heldItem` | string | — | Held item name (trainer use) |
| `shiny` | boolean | — | Wild-only shiny flag |
| `pokerus` | boolean | — | Wild-only Pokérus flag |

Wild example:
```json
{
  "cmd": "start_battle",
  "type": "wild",
  "team": [{ "species": "pikachu", "level": 10, "shiny": true }]
}
```

Trainer example:
```json
{
  "cmd": "start_battle",
  "type": "trainer",
  "use-ai": "gym_leader",
  "name": "Misty",
  "battle_texture": "misty",
  "team": [
    { "species": "staryu", "level": 18 },
    { "species": "starmie", "level": 21, "moves": ["Water Gun", "Tackle", "Harden", "Swift"] }
  ],
  "pre_fight_text": "My policy is an all-out offensive with Water-type Pokémon!",
  "mid_fight_text": "You're tougher than you look!",
  "post_defeat_text": "Here's the Cascade Badge."
}
```

The trainer's in-battle lines (`pre_fight_text`, `mid_fight_text`, `first_down_text`, `last_switch_in_text`,
`last_low_hp_text`) follow pokeemerald-expansion's trainer slides: the trainer slides back on screen, says the line
and slides off again. Each is said at most once a battle. A list of strings is shown one page per entry. The
overworld line before the battle is a separate `textbox` (or a map trainer's `text`/`text-intro`).

#### `scripted_actions` entry fields

Each entry has the shape:

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `type` | `"attack"` or `"use_item"` | ✅ | Which player action to simulate. |
| `move` | string | — | For `attack`: the move name to pick in the AttackMenu. Falls back to slot 0 with a console warning if the active lead doesn't know it. |
| `itemName` | string | — | For `use_item`: the display name of the bag item (e.g. `"Poké Ball"`). The autopilot switches to the matching tab and moves the cursor to it. Balls target the enemy active Pokémon automatically. |

The engine plays one entry per turn, in order. The `BattleMenu` / `AttackMenu` / `BagMenu` all render and animate their cursors as if a player were driving them; menu keyboard input is locked while the autopilot is running so pressing confirm can't double-fire. Textbox advance remains the one piece of real input that works during a tutorial.

#### `player_override` fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | — | Display name for the stand-in trainer (default: `"Tutor"`) |
| `team` | object[] | ✅ | Same team-entry shape as `team` above |
| `inventory` | `{ name, qty }[]` | — | In-memory battle inventory. Items and balls are both allowed (registry-normalised by name). Never reads or writes `store.state.bag`. |

#### Tutorial example — Pokémon Crystal-style catching demo

```json
{
  "cmd": "start_battle",
  "type": "wild",
  "tutorial": true,
  "force_catch": true,
  "team": [{ "species": "rattata", "level": 5 }],
  "player_override": {
    "name": "Tutor",
    "team": [{ "species": "nidoran-m", "level": 10, "moves": ["Tackle"] }],
    "inventory": [{ "name": "Poké Ball", "qty": 1 }]
  },
  "scripted_actions": [
    { "type": "attack",   "move": "Tackle" },
    { "type": "use_item", "itemName": "Poké Ball" }
  ]
}
```

Drops a fully hands-off capture demo: the player's real party never enters the battle scene, the tutor's synthetic Poké Ball catches on the first shake, and the caught Rattata is never added to the player's party or Pokédex.

---

### `knockback`

Instantly reposition a character N tiles in a direction. Does not animate — the character teleports to the destination tile.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `target` | string | — | Exact id of the character to knock back (default: `"player"`) |
| `tiles` | number | — | Distance in tiles (default: 1) |
| `direction` | string | — | One of `up`, `down`, `left`, `right`, `away_from_player`, `away_from_npc` (default: `away_from_player`) |
| `source` | string | — | Source character id, only used when `direction` is `away_from_npc` |

The `away_from_*` directions compute the dominant cardinal axis between the source and target and push the target away along that axis. When the source is the target itself (e.g. `target: "player"` with `away_from_player`, as a trigger zone uses to turn the player back), the target is pushed opposite to the way it is facing, back the way it came.

```json
{ "cmd": "knockback", "target": "player", "tiles": 2, "direction": "away_from_npc", "source": "oak" }
```

```json
{ "cmd": "knockback", "target": "player", "tiles": 1, "direction": "up" }
```

---

## Branching and sequencing

Branches (`yes_no`, `if_flag`, `if_var`, `if_variant`) inject their chosen commands at the **front** of the remaining queue. The script continues normally after the branch finishes.

```json
[
  { "cmd": "text", "text": "Ready for your starter?" },
  {
    "cmd": "yes_no",
    "text": "Choose Bulbasaur?",
    "yes": [{ "cmd": "give_pokemon", "species": "bulbasaur", "level": 5 }],
    "no":  [{ "cmd": "text", "text": "Take your time!" }]
  },
  { "cmd": "text", "text": "Good luck on your adventure!" }
]
```

The final `text` runs regardless of which branch was chosen.

---

## Quests

Commands that move a quest on ([Quests.md](Quests.md)), and the ones its objectives need. With the gameDef's
`quests: false`, the quest commands do nothing for a quest that isn't `story` (`if_quest` sees it as `none`).

### `quest_start`

Start a quest. It is left alone when it is already active, or done or failed and not yet `available` again (a
repeatable quest off cooldown starts again). Its first stage's `onEnter` commands run next.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `quest` | string | ✅ | Quest id |

### `quest_advance`

Move an active quest to its next stage, or to `stage`. Past the last stage it completes (as `quest_complete`). The
new stage's `onEnter` commands run next. A quest that isn't active is left alone.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `quest` | string | ✅ | Quest id |
| `stage` | number | — | The stage to go to, from 0 |

### `quest_complete`

Complete a quest: give its `rewards` (money, items with the fanfare, flags, then Pokémon) and run its `onComplete`
commands. A quest that wasn't started is started and completed at once, so a story beat completes it even if the
player skipped the start. One already done or failed is left alone.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `quest` | string | ✅ | Quest id |

### `quest_fail`

Mark a quest failed. It is listed, dimmed, under the QUEST LOG's COMPLETED tab.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `quest` | string | ✅ | Quest id |

### `if_quest`

Branch on a quest. Every field given must hold; with none of `status`, `stage` and `ready` it tests "active".

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `quest` | string | ✅ | Quest id |
| `status` | string or string[] | — | `none`, `available`, `active`, `done`, `failed` (one, a list, or comma-separated) |
| `stage` | number | — | Compared with the stage it is on (-1 before it starts) |
| `comparison` | string | — | For `stage`: `eq` (default), `neq`, `lt`, `lte`, `gte`, `gt` |
| `ready` | boolean | — | `true`: active and the current stage's objectives are all met; `false`: not all met |
| `then` / `else` | command[] | — | Commands to run when it passes / doesn't |

```json
{
  "cmd": "if_quest", "quest": "oaks_parcel", "ready": true,
  "then": [
    { "cmd": "remove_item", "item": "oaks_parcel" },
    { "cmd": "quest_complete", "quest": "oaks_parcel" }
  ],
  "else": [{ "cmd": "text", "text": "Have you got my parcel?" }]
}
```

### `rearm_trainer`

Arm a beaten map trainer for a rematch: it battles again as if undefeated, with its `rematch-teams` team for the
rematches won so far ([map_building.md](map_building.md) trainer properties). Its `trainer_defeated_<name>` flag stays
set.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `trainer` | string | ✅ | The trainer object's name |

### `give_money`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `amount` | number | ✅ | Money to add (capped at the gameDef's `maxMoney`) |

### `take_money`

Takes money, down to 0. Check with `if_money` first when the player must be able to pay.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `amount` | number | ✅ | Money to take |

### `if_money`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `amount` | number | ✅ | Compared with the player's money |
| `comparison` | string | — | `gte` (default), `gt`, `lt`, `lte`, `eq`, `neq` |
| `then` / `else` | command[] | — | Commands to run when it passes / doesn't |

### `trade_item`

Swap items with an NPC. With enough of `give` in the bag it takes them, gives `get` with the item fanfare and runs
`yes`. Otherwise it runs `no` and changes nothing.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `give` | string | ✅ | Item to hand over |
| `give_qty` | number | — | How many (default 1) |
| `get` | string | ✅ | Item received |
| `get_qty` | number | — | How many (default 1) |
| `yes` / `no` | command[] | — | Commands to run after the trade / when the player is short |

### `if_party_has`

`then` when a party Pokémon matches `filter` ([Quests.md](Quests.md) "Pokémon filter"), else `else`. Use it for
"show me a Pokémon".

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `filter` | object | — | `species`, `minLevel`, `maxLevel`, `shiny`, `nature`, `gender`, `ability`, `knowsMove`, `heldItem`, `nickname`, `ownOt`, `notFainted`; empty matches any |
| `var` | string | — | Map variable set to the first matching slot, or -1 (for `take_pokemon`) |
| `then` / `else` | command[] | — | Commands to run when one matches / none does |

### `take_pokemon`

Take a Pokémon from the party. It is refused, and `else` runs, for an empty slot or when no other party Pokémon could
battle.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slot` | number | — | Party slot, from 0 |
| `slot_var` | string | — | A map variable holding the slot (as `if_party_has var` sets it); used instead of `slot` |
| `else` | command[] | — | Commands to run when it is refused |

---

## Full worked examples

### Professor intro (one-time, interact)

Object properties: `once: true`, `trigger: "interact"` (default)

```json
[
  { "cmd": "disable_input" },
  { "cmd": "text", "text": "Oak: {player}! Don't go into the tall grass alone!" },
  { "cmd": "move_npc", "character": "oak", "x": 6, "y": 8 },
  { "cmd": "text", "text": "Oak: Come with me to my lab." },
  { "cmd": "enable_input" }
]
```

### Auto-heal on route entry (enter trigger, repeatable)

Object properties: `trigger: "enter"` (no `once` so it runs every time)

```json
[
  { "cmd": "text", "text": "A gentle breeze restores your Pokémon!" },
  { "cmd": "heal_party" }
]
```

### Conditional item gate

```json
[
  {
    "cmd": "if_flag",
    "key": "has_boulder_badge",
    "then": [{ "cmd": "text", "text": "You may pass." }],
    "else": [
      { "cmd": "disable_input" },
      { "cmd": "text", "text": "You need the Boulder Badge!" },
      { "cmd": "move_player", "x": 10, "y": 15 },
      { "cmd": "enable_input" }
    ]
  }
]
```

### Shared map — spawn different NPCs per town (map_enter + if_variant)

The Pokémon Center is reused across every town. The warp tile in each town sets `warp-variant` to identify which instance the player entered. On `map_enter`, `if_variant` picks the right nurse dialogue.

Warp tile (in Pallet Town's map):
```
warp:          PokemonCenter
warp-location: Entry
warp-variant:  pallet
```

`map-settings` script on PokemonCenter (`trigger: "map_enter"`):
```json
[
  {
    "cmd": "if_variant",
    "value": "pallet",
    "then": [{ "cmd": "text", "text": "Nurse Joy: Welcome to Pallet Town's Pokémon Center!" }],
    "else": [{ "cmd": "text", "text": "Nurse Joy: Welcome to the Pokémon Center!" }]
  }
]
```

### Set a map variable and react to it on re-entry

Set the variable when an event happens (e.g. player picks up the starter Pokémon):
```json
{ "cmd": "set_var", "key": "lock_lab", "value": true }
```

On `map_enter`, read it back to decide what to spawn:
```json
[
  {
    "cmd": "if_var",
    "key": "lock_lab",
    "value": true,
    "then": [{ "cmd": "spawn_npc", "name": "rival", "texture": "gary", "anchor": "rivalAnchor" }],
    "else": [{ "cmd": "spawn_npc", "name": "pokeball1", "texture": "pokeball", "anchor": "pokeball1" }]
  }
]
```

The variable persists across scene transitions — re-entering the map after setting `lock_lab` will still find it `true`.

### De-duplicate scripts with `call_script` and a script template

The Vermilion Gym has 15 trash can bins that share the same puzzle logic. Instead of duplicating the script 15 times, define a template once and call it with arguments:

Template on the `scripts` layer (named `bin_check`):
```json
[
  { "cmd": "if_var", "key": "puzzle", "value": "solved", "then": [
    { "cmd": "text", "text": "The lid is ajar." }
  ], "else": [
    { "cmd": "if_var", "key": "bin_id", "value": "switch1", "comparison": "var", "then": [
      { "cmd": "text", "text": "Hey! There's a switch here!" },
      { "cmd": "set_var", "key": "puzzle", "value": "stage1" }
    ], "else": [
      { "cmd": "random_var", "key": "switch2", "values_var": "neighbors" },
      { "cmd": "text", "text": "Nothing here." }
    ]}
  ]}
]
```

Each bin's script becomes a one-liner:
```json
[{ "cmd": "call_script", "script": "bin_check", "args": { "bin_id": "7", "neighbors": ["6", "8", "12"] } }]
```

---

## Script templates

Script templates are reusable script definitions that live on a dedicated **`scripts`** object layer (separate from the `interactions` layer). They are referenced by name via the [`call_script`](#call_script) command.

### Setting up a template

1. In Tiled, add an objectgroup layer named **`scripts`** to the map.
2. Place an object of type **`script-template`** on that layer.
3. Give it a unique **name** (e.g. `bin_check`).
4. Add a **`script`** property (multiline string) containing the JSON command array.

The template itself uses the same command syntax as any other script. Arguments passed via `call_script`'s `args` field are available as map variables — read them with `if_var`, `random_var values_var`, etc.

### How `call_script` works internally

1. Each `args` entry is written to `scene.mapVars`.
2. The template is looked up by name on the `scripts` object layer.
3. The template is deep-cloned and normalized.
4. Execution branches into the cloned commands (same as `if_var`'s `then`/`else` branches).

Templates are cloned on every call, so the same template can be called multiple times (or concurrently inside `parallel`) without interference.

### Rebuild pipeline

The `scripts` layer is carried through the Python rebuild pipeline the same way as `placeables`. When `load_master()` processes a master map (e.g. `kanto_inside.json`), it extracts `scripts` layer objects and merges them into the derived per-building maps.

---

## Implementation details

| File | Role |
|------|------|
| `src/objects/interactables/script.js` | Plugin — scans for `scriptable` objects and dispatches `ScriptRunner` on trigger |
| `src/scriptrunner/index.js` | Executes commands sequentially; handles branching, template resolution |
| `src/scriptrunner/commands/` | Command handlers grouped by category (control, variables, placeable, etc.) |
| `src/scriptrunner/normalize.js` | Normalizes Tiled class format → flat JSON; validates required fields |
| `src/utilities/ChoicePrompt.js` | YES/NO overlay rendered in OverworldUI, just above the textbox's right edge; scales with the UI scale option and re-lays out on a scale change or resize |
| `src/store/modules/party.js` | `ADD_POKEMON` mutation used by `give_pokemon` |

The `once` flag is stored as `script_done_<objectName>` in `store.state.game.gameFlags` and is saved/loaded with the rest of the game state. Objects must have a unique **name** in Tiled for `once` to work correctly.
