# Map Building Guide

> This is the older guide. For the rebuild pipeline and the editing workflow, [editing-maps.md](editing-maps.md) and
> [master-maps.md](master-maps.md) (the world editor) are current and win where they disagree; the world layout is
> in [worlds.md](worlds.md). This page stays the reference for object types and their Tiled properties.

Maps are authored in [Tiled Editor](https://www.mapeditor.org/) and exported as JSON. Map files live in `worlds/<world>/maps/`, generated from master maps in `worlds/<world>/master/maps/`. Each map scene class in `worlds/<world>/scenes/` references a JSON file and one or more tilesets.

---

## World Tileset Pipeline

World maps are not edited with raw gen3 tilesets at runtime. Instead, one
Python script compiles subset tilesets from the gen3 source sheets and slices
the master maps into per-zone maps. Rerun it whenever a master changes
(`npm run dev` does this automatically on save):

```bash
python3 worlds/_mapbuild/update_maps.py kanto           # outdoor → inside → dungeons → extras (+ export_scripts.py)
python3 worlds/_mapbuild/update_maps.py kanto inside    # one stage
```

The outdoor stage always runs before the others: it produces `gid_map.json`
(containing `common_count`), which the inside and dungeons stages read.
The pipeline itself lives in `worlds/_mapbuild/`, and each world's settings
in `worlds/<world>/master/maps/mapbuild.json`; see
[editing-maps.md](editing-maps.md#the-rebuild-pipeline).

### What the pipeline produces (kanto shown)

| File | Stage | Description |
|---|---|---|
| `worlds/kanto/tilesets/kanto_interactables.png/.json` | outdoor | "Common" tiles (GIDs 1..common_count) used by outdoor, indoor and dungeon maps: item tiles plus gen3_outside tiles that interiors also use. One per world. |
| `worlds/kanto/tilesets/gen3_to_kanto_interactables.json` | outdoor | Flat gen3_gid → interactables GID for item tiles (`BaseItem`) |
| `worlds/kanto/tilesets/kanto_outside.png/.json` | outdoor | gen3_outside tiles used only in outdoor maps |
| `worlds/kanto/tilesets/kanto_inside.png/.json` | inside | gen3_inside tiles for indoor maps |
| `worlds/kanto/tilesets/kanto_dungeons.png/.json` | dungeons | Tiles for dungeon maps |
| `worlds/kanto/tilesets/kanto_extras.png/.json` | extras | Tiles only the random test maps use (see [editing-maps.md](editing-maps.md#test-maps-the-extras-stage)) |
| `src/maps/random/*.json` | extras | Test maps, compiled from `src/maps/random/master/` |
| `worlds/kanto/master/maps/gid_map.json` | outdoor | Full gen3→kanto GID mapping + `common_count` |
| `worlds/kanto/master/maps/inside_gid_map.json` | inside | src_gid→map_gid mapping for indoor tiles |
| `worlds/kanto/master/maps/dungeon_gid_map.json` | dungeons | src_gid→map_gid mapping for dungeon tiles |
| `worlds/kanto/maps/*.json` | all | Per-zone maps: remapped tile data + tileset headers |
| `worlds/kanto/maps/kanto.world` | outdoor | Positions of the outdoor zones in the stitched overworld |
| `worlds/kanto/scenes/…`, `worlds/kanto/index.js` | all | Scene files created and registered for new zones |

### Master map files

| File | Edited in Tiled | Used by |
|---|---|---|
| `worlds/kanto/master/maps/kanto.json` | Yes — outdoor master | outdoor stage reads tile layers + "maps" objectgroup |
| `worlds/kanto/master/maps/kanto_inside.json` | Yes — indoor master | inside stage |
| `worlds/kanto/master/maps/kanto_dungeons.json` | Yes — dungeon master | dungeons stage |
| `src/maps/random/master/*.json` | Yes — test map masters | extras stage |

The per-zone map JSONs (e.g. `route1.json`, `hero_house_floor1.json`) and the test maps in `src/maps/random/*.json` are **generated outputs** — do not edit them directly.

### Adding a new map

1. Draw the map region in the right master (`kanto.json`, `kanto_inside.json` or `kanto_dungeons.json`) in Tiled.
2. Add a named rectangle (or polygon) to that master's `maps` objectgroup.
3. Run `python3 worlds/_mapbuild/update_maps.py kanto` — it creates the map JSON and scene file automatically.

### Item tiles

The overworld item/obstacle tiles (CutTree, Bush, StrengthBoulder, Pokeball, HiddenItem — `ITEM_TILE_IDS` in `worlds/_mapbuild/outdoor.py`) are always forced into the world's interactables tileset regardless of whether they appear in map data, so `BaseItem` can always resolve them via `gen3_to_<name>_interactables.json` (registered as the world's `interactables.gen3Map`).

---

## Layer Structure

Layers are rendered bottom-to-top in this order:

| Layer name | Required | Purpose |
|---|---|---|
| `floor` | Yes | Bottom-most decoration (ground patterns, shadows) |
| `water` | No | Surfable water. See [Water](#water) below |
| `subground` | Yes | Second ground layer (paths, transitions) |
| `ground` | Yes | Main walkable surface |
| `middle` | No | Optional layer between ground and top (fences, low walls) |
| `top` | Yes | Drawn above characters (bridge surfaces, ledge tops) |
| `interactions` | Yes | Object layer — all game interaction objects live here |

The engine renders all layers found in the JSON automatically; no code change is needed to add new tile layers between the required ones.

### Water

Only tiles on the `water` layer count as water (`GameMap.isWaterTile`):

- The player can't walk onto them, and can start surfing from any tile facing one.
- While surfing, the player can only be stopped by a fully colliding (`ge_collide`) tile on another layer. Directional collision is ignored on water.
- The implicit surf encounter (no `encounters` zone matched) uses the first table with a `surf` slot.

So in `kanto.json`:

- Surfable sea and ponds: the water tile goes on the `water` layer, with `floor` set to `0` under it.
- Shore edges (2292/2307/2309/2324 on `subground`/`ground`) and sea rocks (5278/5279/5294/5295, 5326/5327/5342/5343, 5309 on `ground`) sit on top of `water` tiles. The rocks collide, so they wall the sea.
- The same water tile (4129) on `floor` only is decoration. Use it for sea the player must not reach, such as outside a sea-rock wall, or a pond fenced in by collision.
- Every surfable tile inside a location with a `surf` table should be covered by a `surf` `encounters` zone (`<Location>Water<n>`), and no zone should extend past the rocks.

---

## Interactions Object Layer

Every interactive thing on a map is a Tiled object placed on the `interactions` layer. The object's **type** field determines which plugin handles it. Properties are attached to each object in Tiled and read by the engine at runtime.

### Object types

| Type | Plugin | Description |
|---|---|---|
| `playerSpawn` | player | Player starting position for this map |
| `warpLocation` | warp | Named warp destination on this map |
| `warp` | warp | Tile(s) that warp the player to another map |
| `npc` | npc | Non-battling NPC character |
| `trainer` | trainer | Trainer NPC that initiates a battle |
| `sign` | sign | Readable sign/notice board |
| `item` | item | Pick-up item lying on the ground |
| `encounters` | encounter | Wild Pokémon encounter zone (rectangle or polygon) |
| `cutTree` | cuttree | HM Cut obstacle |
| `strengthBoulder` | strengthboulder | HM Strength boulder |
| `ledge` | ledge | One-way jump ledge |
| `slideTile` | slidetile | Ice / conveyor tile |
| `spinTile` | spintile | Spinner tile |
| `light` | light | Ambient light source |
| `trigger` | script | Scriptable zone or interact point |
| `personalComputer` | computer | Bedroom PC: item storage only |
| `location` | (debug) | Named map location label |

---

## playerSpawn

A single-tile object. The player spawns here when no other warp target is specified.

No required properties.

---

## warpLocation

A named warp destination. Other maps' `warp` objects reference these by the object's **name** field.

| Property | Type | Description |
|---|---|---|
| `layer` | string | (optional) GridEngine character layer to place the player on |

---

## warp

A tile (or rectangle of tiles) that teleports the player. Multi-tile warps expand automatically; `warp-x`/`warp-y` are incremented per tile.

| Property | Type | Description |
|---|---|---|
| `warp` | string | Name of a `warpLocation` object on the target map |
| `warp-x` | int | Tile X coordinate on the target map (used if no `warp` name) |
| `warp-y` | int | Tile Y coordinate on the target map (used if no `warp` name) |
| `warp-scene` | string | Scene key of the target map |
| `only_if` | only-if | (optional) Condition that must pass for the warp to activate. See [only_if](#only_if) |

---

## npc

A non-battling NPC character. Uses a sprite from `worlds/_base/characters/sprites/` or the world's own
`worlds/<world>/characters/sprites/`.

| Property | Type | Default | Description |
|---|---|---|---|
| `overworld-texture` | string | — | Spritesheet key (filename without extension) from the characters sprites directory |
| `facing-direction` | enum | `down` | Initial facing direction: `up`, `down`, `left`, `right` |
| `move` | bool | `false` | Whether the NPC wanders randomly |
| `move-rate` | int | `500` | Delay in ms between random steps |
| `move-radius` | int | `1` | Maximum tiles from spawn the NPC will wander |
| `movement-behavior` | enum | `none` | `match-movement` — copy the target's direction each step. `mirror-move` — move opposite (`up`↔`down`, `left`↔`right`). `spinner` — turn on the spot every `spin-rate` ms, among `spin-directions` (all four when empty). `none` — disabled |
| `mirror-target` | enum | `player` | Which character to mirror. Any overworld sprite key (see above) plus `player` |
| `script` | string (JSON) | — | JSON array of ScriptRunner commands to run when the player talks to this NPC. See [Scriptables](./scriptables.md) |
| `script-repeatable` | bool | `false` | If `false` (default), the script runs only once per save. If `true`, it runs every interaction |
| `text` | string | — | Simple dialogue shown every time the player talks to this NPC (no script required; ignored when it has a `script`). To give an item or change a flag, write a `script` instead |
| `only_if` | only-if | — | (optional) NPC only spawns if the condition passes. See [only_if](#only_if) |

---

## trainer

A trainer NPC. Shows an exclamation mark, walks toward the player, and starts a battle.

### Tiled properties

| Property | Type | Required | Description |
|---|---|---|---|
| `overworld-texture` | string | Yes | Spritesheet key used for the trainer's overworld sprite (see `worlds/_base/characters/sprites/`) |
| `battle-texture` | string | No | Filename (no extension) of the trainer's battle-screen art in `worlds/_base/characters/trainer/`. Defaults to `overworld-texture` if omitted |
| `trainer-name` | string | No | Display name shown in battle. Defaults to the object's Tiled name |
| `trainer-pokemon` | string (JSON) | Yes | JSON array describing the trainer's team (see below) |
| `trainer-items` | inventory-entry list | No | Items the trainer's AI uses in battle, at most 4 in all, each used once. Entries are `name` (an item id or name) and `qty`. Allowed: HP items, Full Restore, status cures, X items, Dire Hit, Guard Spec; anything else is dropped with a warning. The FRLG trainers carry their `trainers.h` items (gym leaders, the Elite Four, Cooltrainers). When the AI uses them: "Trainer items" in the battle repo's `docs/AI.md` |
| `text` | string | No | Dialogue the trainer shouts when they spot the player |
| `text-intro` | string | No | The trainer's line in the overworld when they spot the player (or are talked to), before the battle |
| `text-defeated` | string | No | Dialogue shown when the player talks to the trainer after defeating them |
| `rematch-teams` | `rematch-team` list | No | Teams for rematches, one per rematch won (the last repeats); each is a `pokemon` list of `trainer-pokemon` entries. Without it a rematch uses `trainer-pokemon` again ([Quests.md](Quests.md) "Rematches") |
| `text-rematch-intro` | string | No | Replaces `text-intro` when the trainer is armed for a rematch |
| `text-battle-start` | string | No | In battle: said once both leads are out, before the first turn |
| `text-mid-fight` | string | No | In battle: the "last Pokémon" line, said as the trainer sends out their last Pokémon (with a one-Pokémon team, when it falls to ¼ HP) |
| `text-first-down` | string | No | In battle: said the first time one of the trainer's Pokémon faints, unless it was their last |
| `text-last-switch-in` | string | No | In battle: said as the trainer sends out their last Pokémon. Overrides `text-mid-fight` there |
| `text-last-low-hp` | string | No | In battle: said when the trainer's last Pokémon falls to ¼ HP or less. Overrides `text-mid-fight` there |
| `text-post-defeat` | string | No | In battle: said after "Player defeated X!". Also what the trainer says when talked to after being beaten |
| `text-won-fight` | string | No | In battle: said when the player loses, before the white-out |
| `facing-direction` | string | No | Initial facing direction: `up`, `down`, `left`, `right` |
| `seen-radius` | int | No | Line-of-sight range in tiles (default: 5). `0` means the trainer never spots the player and battles only when talked to. FRLG's per-trainer sight range goes here |
| `movement-behavior` | enum | No | `spinner` makes the trainer turn on its own every `spin-rate` ms, looking for the player in each direction it faces |
| `spin-rate` | int | No | Delay in ms between spinner turns (default: 600) |
| `spin-directions` | string | No | Comma-separated directions a spinner picks from, e.g. `down,up` for FRLG's `MOVEMENT_TYPE_FACE_DOWN_AND_UP`. All four when empty |
| `impassible` | bool | No | When `true`, the trainer casts sight in all four cardinal directions at once instead of just their current facing — impossible to sneak past. Use for key fight encounters. The gameDef-level `impassibleSpinners` flag has the same effect for every spinner trainer in the run |
| `track-player` | bool | No | Whether the trainer rotates to face the player when nearby |
| `track-player-radius` | int | No | Radius (tiles) within which the trainer tracks the player |
| `prize-money` | int | No | Prize money awarded on defeat. Defaults to `highest_level × 50` |
| `only_if` | only-if | No | Trainer only spawns if the condition passes. See [only_if](#only_if) |

### trainer-pokemon JSON

The `trainer-pokemon` property is a JSON array of Pokémon spec objects. Each entry supports:

```json
[
  {
    "species": "Onix",       // species name (any case) OR nat_dex_id number
    "level": 14,             // required — Pokémon's level
    "moves": ["Tackle", "Bind", "Screech", "Rock Tomb"]
                             // optional — up to 4 move names (plain strings)
                             // omit to auto-select from the FRLG level-up learnset
  }
]
```

**species** — Accepts either a species name string (`"Pidgeot"`, `"pidgeot"`) or a numeric Pokédex ID (`17`). The engine resolves both to the correct battle entry.

**moves** — Optional. Supply up to 4 move names as plain strings. PP values are looked up automatically from the FireRed move data. If omitted, the engine selects moves from the species' Fire Red / Leaf Green level-up learnset (the four most recently learned at or below the given level), falling back to random valid moves if no learnset entry exists.

**Other fields** — `nature`, `gender`, `ability`, `ivs`, `evs` are all randomised or defaulted if not supplied. You rarely need to set these.

#### Minimal example

```json
[
  { "species": "Geodude", "level": 12 },
  { "species": "Onix",    "level": 14 }
]
```

#### Full example

```json
[
  {
    "species": "Pidgey",
    "level": 9,
    "moves": ["Tackle", "Sand Attack", "Gust"]
  },
  {
    "species": 16,
    "level": 13
  }
]
```

### Trainer defeat flow

1. Player walks into the trainer's line of sight → exclamation animation plays.
2. If `text` is set, the trainer's dialogue box opens; trainer walks after it is dismissed.
3. Trainer walks adjacent to the player → battle starts.
4. On player victory, `trainer_defeated_<objectName>` is set in game flags. The trainer is permanently marked defeated (persists across sessions).
5. Talking to a defeated trainer shows `text-defeated`.
6. A script (`rearm_trainer`) or a rematch quest can arm a beaten trainer: it battles again as if undefeated, with
   its `rematch-teams` team. `trainer_defeated_<objectName>` stays set ([Quests.md](Quests.md) "Rematches").

---

## sign

A readable notice board or sign tile.

| Property | Type | Description |
|---|---|---|
| `text` | string | Text displayed when the player reads the sign |

---

## item

A pick-up item on the ground. Only appears if not already collected (tracked by object name in save state).

The object's **name** in Tiled must be unique across the map — it is used as the collection key.

| Property | Type | Description |
|---|---|---|
| `item` | string | Item name (must match a bag item name, e.g. `"Potion"`, `"Pokeball"`) |
| `item-qty` | int | Quantity to award (default: 1) |
| `only_if` | only-if | (optional) Item only spawns if the condition passes. See [only_if](#only_if) |

---

## trigger

A scriptable zone or interact point. Runs a [ScriptRunner](./scriptables.md) command list when the player interacts with it or steps on it.

The object's **name** in Tiled must be unique on the map — it is used as the `once` completion key.

| Property | Type | Default | Description |
|---|---|---|---|
| `script` | list | — | ScriptRunner command array. See [Scriptables](./scriptables.md) |
| `trigger` | enum | `interact` | `interact` — fires when the player presses confirm facing the object. `enter` — fires when the player steps onto any tile within the object's bounds |
| `once` | bool | `false` | If `true`, the script runs only once per save (completion stored as `script_done_<name>` in game flags) |
| `only_if` | only-if | — | (optional) Script only fires if the condition passes at trigger time. See [only_if](#only_if) |

---

## encounters

A rectangle or polygon object that defines a wild Pokémon encounter zone. Each step the player takes onto a tile inside the zone rolls against the map's `encounter-rate` (default 10%).

| Property | Type | Description |
|---|---|---|
| `table-id` | string | Which sub-table from the map's `encounter-table` to use (e.g. `grass`, `surf`). If omitted or no matching table exists, a Pokémon is picked at random from the available pool |

### Encounter tables

Encounter tables are defined as a `map-settings` Tiled map property. The `encounter-table` sub-property is an `encounterTable` class whose fields are named sub-tables (e.g. `grass`, `surf`, `good-rod`). Each field is a list of `encounter-pokemon` entries:

| Field | Type | Description |
|---|---|---|
| `species` | string | Species name (any case), e.g. `Rattata` |
| `rarity` | int | Relative weight — higher = more common |
| `level-range-min` | int | Minimum wild level |
| `level-range-max` | int | Maximum wild level (inclusive). Set equal to min for a fixed level |

Individual `location` objects in the `maps` layer may each carry their own `map-settings.encounter-table`. The engine merges all fragments found on the map, so different named regions of a large outdoor map can define their own tables.

### Map-settings encounter properties

Set these on the Tiled map's `map-settings` custom property:

| Key | Type | Default | Description |
|---|---|---|---|
| `encounter-rate` | int | `10` | Percentage chance per step of triggering a wild encounter |
| `encounter-table` | encounterTable class | — | Sub-tables keyed by `table-id` (see above) |
| `ow-encounters` | bool | gameDef default | Set `false` to disable visible overworld Pokémon on this map |
| `ow-encounter-rate` | int | `3` | Percentage of encounter-zone tiles that spawn a visible Pokémon. Can be set at the map level or per-location (see below) |
| `can_run` | bool | `true` | When `false`, running shoes (B-button hold) are disabled on this map. Useful for ceremony / cinematic maps where dashing breaks pacing |
| `can_bike` | bool | `true` | When `false`, the bike cannot be toggled on. Players who enter the map already on the bike are auto-dismounted |
| `can_escape` | bool | `true` | When `false`, the Escape Rope item / `cmd-escape_rope` script command is blocked on this map (the command logs a warning and continues without warping) |
| `can_see` | bool | `true` | When `false`, every trainer / NPC line-of-sight cast on this map is disabled, so no spotted-by-trainer encounters fire. Useful for stealth sections |

All four "can the player do this here" booleans (`can_run`, `can_bike`, `can_escape`, `can_see`) read from the map's Tiled `map-settings` property and fall back to `true` when the field is absent.

### Visible (overworld) Pokémon

When overworld encounters are enabled (globally via `gameDef.owEncounters`, per-map via `ow-encounters`), the engine pre-selects roughly `ow-encounter-rate`% of encounter-zone tiles at map load and pre-generates their battle data. Pokémon sprites are lazy-loaded as the player approaches within 10 tiles. Stepping onto an active tile triggers the pre-built battle immediately; the sprite disappears after the battle regardless of outcome.

These spawn from the same `encounters` zones and use the same `table-id` / `encounter-table` system — no separate object type is needed.

#### Per-location density

`ow-encounter-rate` can be set on individual `location` objects in the `maps` layer via their `map-settings` property. When a tile falls inside a location that has its own `ow-encounter-rate`, that value is used instead of the map-level default. This allows different areas of a merged map (e.g. kanto.json) to have different spawn densities without affecting each other.

---

## only_if

`only_if` is a Tiled class property available on `warp`, `npc`, `trainer`, `item`, and `trigger` objects. It gates the object behind a flag condition — if the condition is not met the object is skipped entirely (not spawned for NPCs/trainers/items; not activated for warps/triggers).

| Field | Values | Description |
|---|---|---|
| `type` | `flag` | What to check. Currently only `flag` is supported |
| `comparison` | `eq` / `neq` | `eq` — all named flags must be **truthy**. `neq` — all named flags must be **falsy** |
| `value` | list of strings | Flag names to evaluate (from `gameFlags` in save state) |

**Spawn-time vs. runtime:** NPCs, trainers, and items are evaluated once when the map loads — changing flags mid-session will not retroactively show or hide them. Warps and triggers are evaluated each time they activate, so a flag change takes effect immediately.

### Examples

NPC only appears after the player has received the Pokédex:
```
only_if.type       = flag
only_if.comparison = eq
only_if.value      = ["has_pokedex"]
```

Warp is blocked until two conditions are met:
```
only_if.type       = flag
only_if.comparison = eq
only_if.value      = ["has_badge_1", "talked_to_oak"]
```

Trigger fires only if a flag has NOT been set:
```
only_if.type       = flag
only_if.comparison = neq
only_if.value      = ["intro_complete"]
```

---

## Battle-art filenames

The trainer's battle art is `worlds/_base/characters/trainer/<name>.png`, where `<name>` is the value of `battle-texture` (or the `overworld-texture` fallback). `trainerSpritePath` (`src/battle/toBattleConfig.js`) passes it to battle-pr as `enemy.sprite` only when that file is registered (`Tileset.trainer`); otherwise the battle shows no trainer art. There is no fallback to the overworld spritesheet.

To add battle art for a new trainer class:
1. Drop a PNG into `worlds/_base/characters/trainer/` (e.g. `brock.png`).
2. Set `battle-texture` on the Tiled object to `brock`.
