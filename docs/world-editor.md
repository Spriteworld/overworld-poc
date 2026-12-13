# World Editor

A tool for editing Spriteworld game worlds — maps, scripts, Pokemon data, items, flags, and game configuration. It is its own project, `worldeditor/` at the repository top level (next to `character/` and `data/`), and runs in the browser or as a Tauri desktop app. It edits this project's `worlds/` directory (`WORLDS_DIR`, default `../character/worlds`).

## Getting Started

1. In `worldeditor/`, start its dev server: `npm run dev`
2. Open `http://localhost:8070/` (the port in `worldeditor/vite.config.js`)
3. Select a world (e.g. "kanto")

On Windows, `worldeditor.exe` in this project's root is the desktop build. It edits the `worlds/` folder next to
it. Rebuild it from `worldeditor/` with `npm run tauri:build-win` (cross-compiles with `cargo xwin`), then copy
`src-tauri/target/x86_64-pc-windows-msvc/release/worldeditor.exe` here. Saving a master map runs the map
pipeline (`worlds/_mapbuild/update_maps.py`) in Python: `npm run python:fetch-win` fetches a portable Python with Pillow
for it, and its `python/` folder goes next to `worldeditor.exe` (see [master-maps.md](master-maps.md)).
4. Use the tab bar to navigate between pages

## Navigation

The editor uses hash-based URLs:

| URL | Page |
|-----|------|
| `#/` | World selection |
| `#/{world}/maps` | Map list |
| `#/{world}/maps/{file}` | Map editor (a generated map in a world with masters is view-only) |
| `#/{world}/master/{file}` | Master map editor |
| `#/{world}/master/{file}/{zone}` | Master map editor, focused on one zone |
| `#/{world}/pokedex` | Pokedex overrides |
| `#/{world}/items` | Item registry |
| `#/{world}/flags` | Game flags |
| `#/{world}/sounds` | World sounds (bgm / se) |
| `#/{world}/sprites` | World sprites |
| `#/{world}/config` | Game configuration |

After selecting a world, a tab bar provides access to **Maps**, **Pokedex**, **Items**, **Flags**, **Sounds**, **Sprites** and **Config**.

---

## Maps Page

In a world with **master maps** (`worlds/{world}/master/maps/`, such as Kanto), the window lists
the masters and their zones instead. Click a master, or a zone to open the master focused on that zone. The
per-zone files in `maps/` are generated from the masters, so they open read-only, with an *Edit in master*
button. Everything about masters (zones, focusing, saving and the rebuild) is in [master-maps.md](master-maps.md).

In a world without masters, the window lists the `.json` map files in `maps/`. Click a map to open the
full map editor.

### Map Editor Layout

Three-panel layout:

- **Sidebar** (left) — filterable list of all objects and map-settings entries found in the map
- **Editor pane** (center) — property editor and script editor for the selected entry
- **Map preview** (right, toggleable) — interactive canvas rendering of the map

#### Sidebar

Every interactable object from the Tiled map appears here. Each entry shows:
- A colored type badge (NPC, TRN, WRP, ITM, SGN, etc.)
- The object name
- A green/purple dot if it has a script attached

Three filter controls:
- **Name search** — filter by object name or type
- **Zone filter** — filter by location zone (only shown if the map has multiple zones; for a master, the
  toolbar's zone picker does this and also focuses the preview)
- **Type filter** — filter by object type (npc, trainer, warp, etc.)

#### Property Editor

When an object is selected, its Tiled properties appear as editable fields. Field types are inferred from the object schema defined in `objecttypes.json`.

Special property handling:

| Property | Behavior |
|----------|----------|
| `overworld-texture` | Sprite picker — clickable icon opens a modal grid of all available character sprites, organized into Game and World categories |
| `battle-texture` | Sprite picker — same modal but shows full trainer battle sprites instead of spritesheets |
| `warp` scene key | Dropdown of all scene keys in the world, plus a "Go" button to navigate to the target map |
| `warp-location` | Dropdown of warp anchors fetched from the target map |
| `facing-direction`, `warp-dir` | Enum dropdown (up/down/left/right) |
| `trainer-pokemon` | Custom Pokemon team editor (see below) |
| Enum fields | Searchable dropdown |
| Boolean fields | Checkbox |
| Color fields | Native color picker |
| `only-if` | Compact conditional editor (type/key/comparison/value) |

#### Trainer Pokemon Editor

Appears when editing `trainer-pokemon` list properties on trainer objects. Features:

- **Tab bar** showing each team member (species + level)
- **Pokemon card** with icon, species input, level input
- **Optional fields** (hidden by default, appear when added):
  - Moves (4 move inputs in a 2x2 grid)
  - Held item
  - Ability
  - Shiny toggle (checkbox)
  - Gender (Random/Male/Female, stored as `MALE`/`FEMALE`; Random removes the field)
  - Nature (Random or one of the 25, stored as the data name such as `ADAMANT`)
  - Forme (dropdown with species-specific formes when available, text input fallback). **The game ignores
    forme**: it only changes the editor's icon.
- Pokemon icons swap to forme-specific sprites when a forme is selected (e.g. Unown-B, Castform-Rainy)

The game reads these entries in `src/data/tiledMon.js` (`tiledMonOverrides`), for trainer teams and `start_battle`
teams alike. Gender and nature are accepted in any case (`male`, `Male`, `M`); `''` and `random` mean rolled.
Both spellings of shiny (`isShiny`/`shiny`) and held item (`item`/`heldItem`) work. Gender and nature are
constraints on the personality value, so a Male entry of a female-only species is ignored.
- Add/remove Pokemon buttons

#### Script Editor

Below the property editor, the script editor shows the command list for the selected object. Scripts are arrays of commands that execute when the object is interacted with.

For map-settings entries, a **trigger** dropdown (enter/interact/map_enter) and **once** checkbox appear above the script.

**Adding commands**: Click "Add command" to open the command picker — a searchable, categorized list of all available command types.

**Editing commands**: Each command is a card showing its type badge and editable fields. Commands can be reordered (up/down arrows), duplicated, or removed.

**Conditional commands** (`if_flag`, `if_has_item`, `if_var`, etc.) have inline key/comparison/value inputs and nested **then/else** branches. Each branch contains its own script list (recursive nesting).

**Parallel commands** (`cmd-parallel`) have multiple lanes that execute concurrently, each with its own script list.

**Other list fields** are edited by what they hold: `start_battle.team` uses the trainer Pokémon editor, and any other list of non-commands appears as JSON. Only commands are converted to the editor's internal form; everything else is saved back as it was loaded.

**Item fields** (`give_item.item`, `remove_item.item`, …) may hold a plain item id or the Tiled `item` class shape `{ "item": "oaks_parcel" }`; the editor edits the id and keeps the shape. The runner accepts both.

**Trigger fields** (`spawn_npc.trigger`, `spawn_pkmn.trigger`) show a trigger dropdown and a nested script list for the spawned character's own script.

**Fields not in the schema** appear in a yellow "other" JSON box so they stay visible and editable. Seeing one usually means the map uses a stale field name; check the command in `objecttypes.json`.

The worldeditor test `utils/kantoScripts.test.js` loads every script in the Kanto maps, checks it saves back unchanged, and checks that every command type and field is declared in `objecttypes.json`. When you add a command field to the game, add it to `objecttypes.json` **and** `spriteworld.tiled-project`; Tiled drops the class name of a type the project doesn't define. (This happened to the Mart menus: their `cmd-open_shop` saved as an empty class.) Two tests catch a command that is missing somewhere: character's `src/scriptrunner/schema.test.js` checks every command the game runs against the classes and the `command-list` enum in both files, and the worldeditor's `utils/commandMeta.test.js` checks that every command class has a place in the command picker.

##### Command Reference

| Category | Commands |
|----------|----------|
| Dialogue | `text`, `yes_no`, `wait`, `wait_input` |
| Movement | `move_player`, `move_npc`, `walk_to_char`, `look`, `look-npc`, `face_char`, `knockback`, `movement_behavior` |
| Warp / Teleport | `warp_player`, `warp_to_variant`, `warp_npc`, `walk_warp_continue`, `escape_rope`, `teleport_to_pokecenter` |
| Camera | `camera_pan`, `camera_follow_player`, `camera_follow_npc`, `fade_out`, `fade_in` |
| Items & Party | `give_item`, `remove_item`, `give_pokemon`, `give_starter`, `move_to_box`, `heal_party`, `teach_move`, `open_shop` |
| Flags & Variables | `set_flag`, `flag`, `if_flag`, `set_var`, `random_var`, `if_var`, `if_variant` |
| Conditionals | `if_has_item`, `if_party_count`, `if_facing`, `if_npc_at` |
| Spawning | `spawn_npc`, `spawn_pkmn`, `remove_npc`, `flock` |
| Audio | `play_sound`, `stop_sound`, `bgm_start`, `bgm_stop` |
| Lighting & Darkness | `darkness_enable`, `darkness_disable`, `darkness_set_radius`, `add_light`, `remove_light`, `set_light` |
| Placeables | `show_placeable`, `hide_placeable`, `move_placeable` |
| Battle | `start_battle` |
| Control Flow | `parallel`, `call_script` |
| Input | `enable_input`, `disable_input`, `show_exclamation` |

#### Map Settings Editor

When a map-settings entry is selected, a specialized editor appears for map-level properties:
- BGM track selector
- Encounter table editor (species/rarity/level ranges per encounter type)
- Other map-level flags and settings from the map-settings schema

##### Encounter Table Editor

Edit encounter tables for grass, surf, fishing rods, headbutt, and rock-smash. Each section shows:
- Species input with icon preview
- Rarity percentage (warns if section total is not 100%)
- Level range (min/max)
- Shiny toggle
- Add/remove Pokemon per section, add/remove entire tables

#### Map Preview

Interactive canvas rendering of the current Tiled map. Features:
- Tile layer rendering with flip support
- Color-coded object markers (cyan=NPC, red=trainer, purple=pkmn, yellow=item, green=warp, etc.)
- Character sprites rendered from overworld texture spritesheets (4x4 layout, facing direction aware)
- Location zones shown as translucent colored rectangles
- **Click** an object to select it in the sidebar
- **Picking an entry in the sidebar list** brings it into view: a location (MAP entries, a zone) is fitted to
  the view, any other object is centred with a few tiles around it (`MapPreview.focusObject`)
- **Drag** to pan the view
- **Scroll wheel** to zoom (0.1x to 8x)
- **Fit** button to auto-center the map (or the focused zone of a master)
- For a master focused on a zone: the zone is framed and the rest dimmed, and clicks outside it select nothing
- Tile layers are drawn in cached chunks at a scale near the zoom, so whole masters (17152×14240 px for
  `kanto.json`) render and pan smoothly
- Hover tooltip showing object type and name
- **Variant** picker (bottom left) — draws the map as one map variant sees it (below)

##### Map variants

A map entered from several places (a Pokémon Center, a Poké Mart, Prof. Oak's lab) is entered with a
variant: the warp tile's `warp-variant`, or `warp_player`'s `variant` (and `warp_to_variant` switches it in
place, without the player moving). In the game it changes the map in two
ways, and the preview can draw each variant separately:

- an object whose `only_if` has `type: "variant"` is placed only in the variants it lists (`neq`/`nin`: in
  every other one);
- the map-settings script branches with `if_variant`, usually to `spawn_npc` the variant's characters.

The **Variant** picker is for one map: a `maps/` file, a master's focused zone, or, in a whole master, the
location holding the selected entry (a MAP entry, or an object inside that map; the bar names it). It shows up
only when that map reacts to a variant, and lists only that map's variants: the values its map-settings
`if_variant` commands test and its objects' variant `only_if`s name. A whole master with nothing selected, or a
map without variants, has no picker. Picking another map starts it again from **All objects**. The options:

- **All objects** — the default: every object, as before, and no spawned characters.
- **No variant** — entered without one: every variant `only_if` passes and no `if_variant` matches.
- **A variant** — the objects it excludes are hidden (and can't be clicked). The map-settings script is run
  for it as ScriptRunner runs it: a matching `if_variant` runs its `then` and skips the `if_variant`s right
  after it; one that doesn't match runs its `else`. The characters it leaves on the map are drawn with their
  sprites and a dashed pink outline. `remove_npc` takes a spawned character away (a cutscene's walk-on doesn't
  stay) or hides the map's own object of that name. Branches on flags, map variables or a yes/no depend on the
  save and aren't followed.

A spawn stands on its anchor (the first object of that name inside the zone, as `_resolveAnchor` finds it in
the generated map) facing the anchor's `facing-direction`, else the command's `facing`; tile `x`/`y` count
from the zone's corner. The bar counts what was spawned and hidden, and spawns whose anchor isn't in the zone
(hover for the names). Clicking a spawned character selects the map-settings that spawns it. In a master,
only the chosen map's objects are hidden and only its script runs: the other maps are drawn as they are.

Variants that change nothing on the map (a value only other scripts read) aren't listed: they look like
**No variant**. The logic is `worldeditor/utils/mapVariants.js`, tested on the real Kanto lab.

---

## Pokedex Page

Edit per-world Pokemon data overrides. The base data comes from `@spriteworld/data` — this page only stores differences from the base, not full copies.

### Layout

- **Left panel**: Searchable species list (386 species, Gen 1-3). Each entry shows the Pokemon icon, name, dex number. A blue dot indicates the species has overrides in this world.
- **Right panel**: Detail editor for the selected species.

### Editing

Three sections per species:

**Types**: Two type dropdowns (Type 1, Type 2). Blue border indicates an override is active. Reset button reverts to base types.

**Base Stats**: Six stat inputs (HP, Atk, Def, SpA, SpD, Spe). Shows the base value alongside the override input. Blue border on overridden stats, per-stat reset buttons, and a "Reset All" button.

**Learnset**: Editable table of `[level, move name]` tuples. Shows "(overridden)" if the base learnset has been replaced. Rows can be reordered, added, or removed. Reset button reverts to the base learnset.

**Evolutions**: List of evolution entries, each with a method dropdown (LEVEL, ITEM, TRADE, FRIENDSHIP, etc.), value input (level number or item name), and target dex ID with species name preview. Add/remove entries. Reset button reverts to base evolutions.

### Override Storage

Overrides are saved to `worlds/{world}/pokedex.js`. Only modified fields are stored:

```javascript
export default {
  bulbasaur: {
    types: ["GRASS", "FAIRY"],
    base_stats: { hp: 50 },
    learnset: [[1, "Tackle"], [5, "Vine Whip"]],
    evolutions: [{ method: "LEVEL", value: 18, target: 2 }]
  }
};
```

---

## Items Page

Edits `worlds/{world}/items.js` and the world's item classes in `worlds/{world}/items/*.js`. Both are JavaScript
the game imports, so the editor **patches them in place** (`worldeditor/utils/itemsSource.js`): comments,
grouping and alignment survive a save, and only the changed lines move.

### `items.js` layout

```javascript
import { Items, ITEM_IDS } from '@spriteworld/data';
import Tea from './items/Tea.js';

const entries = [
  { cls: Items.Potion },
  { cls: Items.SuperPotion, price: 600 },   // per-entry overrides: label, category, price, description
  { cls: Tea },
];

const items = entries.map(({ cls, ...overrides }) => ({ instance: new cls(), ...overrides }));

export default {
  items,
  defaultMartItems: [ITEM_IDS.POTION, 'tea'],   // data items by ITEM_IDS, world items by id
};
```

The world's `index.js` must import it (`import items from './items.js'` and `items,` in the config). The page
warns when it doesn't. A file in another layout is replaced with this one on save (after a warning).

### Tabs

**Items**: every data item plus the world's own, grouped by category, with search. Ticked items have an entry
in `items.js`; unticked ones don't exist in the world. Expand a ticked row to override its label, category,
price or description for this world. An entry naming a class that no longer exists is listed in yellow with a
Remove button.

**World Items**: one card per class file in `items/`, with id, name, category, price, description and aliases.
Code in a class (such as `onUse`) is kept. **Add world item** writes a new class file, imports it and enables it;
**Delete** removes the file, its import, its entry and its mart slot.

**Default Mart**: what a mart sells when its map object has no list of its own. Ordered, with up/down buttons;
only enabled items can be added.

---

## Flags Page

Edit game flags — boolean values that track story progression, items obtained, badges earned, locations visited, and debug settings.

### Structure

Flags are organized into **categories** (pallet, lab, hms, badges, map, debug, etc.). Each category is a collapsible section with:
- Editable category name
- Add Flag / Delete Category buttons

Each flag has:
- **Enable checkbox** — disabled flags appear grayed out and are written as JS comments (commented-out flags from the source file appear here)
- **Key** — the flag name (e.g. `has_pokemon`, `visited_pewter`)
- **Default value** — true or false
- **Description** — optional human-readable text (stored as inline JS comments)

### Storage

Saved to `worlds/{world}/flags.js` with category comments and inline descriptions:

```javascript
export default {
  // pallet
  has_pokemon: false, // Player has received starter
  has_pokedex: false,

  // hms
  has_cut: false,
  // has_fly: false,

  // badges
  has_boulderbadge: false,
};
```

---

## Config Page

Edit the world's game definition — controls game rules, difficulty, available Pokemon, and various gameplay modifiers.

### Sections

**Identity**
- `id` — unique world identifier
- `name` — display name
- `game` — Pokemon data game identifier (e.g. `GAMES.POKEMON_FIRE_RED`), drives movedex/pokedex/movepool selection

**Pokemon**
- `availablePokemon` — wild encounter species pool (gen_1, gen_2, gen_3)
- `starterMon` — three starter Pokemon dex IDs

**Battle Rules**
- `learnsets` — move learnset source (vanilla, random, 4random)
- `deferEvolution` — defer evolution until end of battle
- `maxIvs` — all generated Pokemon get perfect IVs

**Battle Features** — one dropdown per key of data's `BATTLE_FEATURES` (`battleFeatures.json`), e.g. `critStages`,
`typeChart`, `catchExp`, `canTrainerMonBeShiny`. "Follow generation" stores `null`, so the game uses the
default for the generation of `game`; a value that differs from that default is highlighted. **Reset to
generation defaults** writes every key's default. Every key stays in the file: the game's tests require them.
The retired `catchingGivesExp` key shows a warning; use `catchExp` instead.

**Player Sprites** — the choices on the new-game sprite screen (`playerSprites`): key, label and gender, in order.

**Overworld**
- `overworldScene` — scene key for the overworld
- `startScene` — scene key for new game start
- `startTile` — starting tile position (x, y, charLayer)
- `startPcItems` — items in the PC's item storage on a new game (item id + qty rows; ids suggested from `data/baseItems.json`)
- `owEncounters` — visible overworld Pokemon encounters
- `gameMode` — vanilla or nuzlocke
- `encounterTables` — vanilla or random
- `entranceRandomizer` — vanilla or random warp destinations
- `impassibleSpinners` — spinner trainers see in all 4 directions

**Economy**
- `expRateMultiplier` — experience rate (1.0 = normal)
- `prizeMoneyMultiplier` — trainer prize money multiplier
- `maxMoney` — money cap
- `maxLevel` — level cap
- `infiniteTMs` — TMs are reusable

### Storage

Saved to `worlds/{world}/gameDef.js`. The editor patches the file in place (`worldeditor/utils/jsSource.js`):
only changed values are rewritten, so comments and alignment stay. It checks the patched file reads back the
same before writing. A world without a file gets a generated one:

```javascript
import { GAMES } from '@spriteworld/data';

export default {
  id: "kanto",
  name: "Kanto Classic",
  game: GAMES.POKEMON_FIRE_RED,
  availablePokemon: "gen_1",
  starterMon: [1, 7, 4],
  // ... remaining fields
};
```

If no gameDef.js exists for a world, a "Create Default Config" button scaffolds one with sensible defaults.

---

## Saving

Each page has its own Save button. All pages other than Maps save to their respective `.js` files.

On the Maps page:

- **Master** (worlds with `master/maps/`): Save writes the master, keeping its layout so only edited lines
  change. It is refused if the file changed on disk since it was opened. Then it regenerates the world's
  maps with `python3 worlds/_mapbuild/update_maps.py {world}`, about 5 seconds for Kanto. A bar under the toolbar shows
  whether that worked, with the pipeline's log. See [master-maps.md](master-maps.md).
- **Map** (worlds without masters): Save writes the `.json` file via `PUT /api/worlds/{world}/maps/{file}`.
- **Generated map** (a `maps/` file made from a master): Save is disabled. Edit the master.

Switching to another object keeps the edits made to the previous object's script.

A yellow dot (●) or "unsaved" label appears when changes are pending. Switching pages while unsaved triggers a confirmation dialog.

---

## Sprites

The editor supports two categories of sprites:

- **Game sprites** — shared sprites in `worlds/_base/characters/sprites/` (overworld) and `worlds/_base/characters/trainer/` (battle)
- **World sprites** — world-specific sprites in `worlds/{world}/characters/sprites/` (overworld) and `worlds/{world}/characters/battle/` (battle)

The sprite picker modal shows both categories, labeled as "Game" (blue) and "World" (purple). World sprites are served through Vite middleware fallback — the game runtime resolves them from standard tileset URLs without modification.

---

## Base Data Generation

The Pokedex and Items pages rely on pre-built JSON snapshots of the `@spriteworld/data` package. These live in `worldeditor/data/` and are generated by a build script:

```bash
node worldeditor/scripts/build-base-data.cjs   # reads ../data/dist: build data first
```

This produces:
- `basePokedex.json` — 386 species (Gen 1-3) with types and base stats
- `baseLearnsets.json` — FRLG level-up learnsets per species
- `baseEvolutions.json` — evolution chains with methods and targets
- `baseItems.json` — data items (class, id, `ITEM_IDS` key, name, price, description, category)
- `battleFeatures.json` — battle feature keys, values, descriptions and per-generation defaults
- `natureList.json` — the 25 natures in personality order, with the stats they raise and lower
- `typeList.json` — 19 Pokemon types
- `evolutionMethods.json` — 26 evolution method constants
- `gamesList.json` — game constants → `{ id, generation }`

Re-run this script after making changes to the `@spriteworld/data` package.

---

## API Endpoints

All endpoints are served by Vite middleware defined in `vite.config.js`.

### World Management
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/worlds/` | List worlds: every folder in `worlds/` not starting with `_` or `.` |
| POST | `/api/worlds/{world}/create` | Create a new world directory |

### Maps
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/worlds/{world}/maps` | List map files (empty for a world with no `maps/` folder) |
| GET | `/api/worlds/{world}/maps/{file}` | Load map JSON |
| PUT | `/api/worlds/{world}/maps/{file}` | Save map JSON |
| GET | `/api/worlds/{world}/maps/{file}/tilesets` | Tileset metadata and image URLs |
| GET | `/api/worlds/{world}/maps/{file}/anchors` | Warp anchor names in map |
| GET | `/api/worlds/{world}/scene-keys` | Scene key to filename mapping |
| GET | `/api/worlds/{world}/masters` | Master maps with their zones |
| GET/PUT | `/api/worlds/{world}/masters/{file}` | `{ text, stamp }`; PUT returns 409 if the file changed since it was read |
| GET | `/api/worlds/{world}/masters/{file}/tilesets` | Tileset metadata for a master |
| POST | `/api/worlds/{world}/masters/{file}/rebuild` | → `{ ran, ok, code, log }`: runs `worlds/_mapbuild/update_maps.py {world}` ([master-maps.md](master-maps.md)) |
| GET | `/api/worlds/{world}/sprites/{overworld\|battle}` | Sprite lists (game + world) |

### World Data
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/worlds/{world}/flags` | Read flags with categories |
| PUT | `/api/worlds/{world}/flags` | Write flags |
| GET | `/api/worlds/{world}/items` | `{ source, classes: { 'Tea.js': text }, wired }` |
| PUT | `/api/worlds/{world}/items` | `{ source, classes }`: writes `items.js`; a class set to `null` is deleted |
| GET | `/api/worlds/{world}/pokedex` | Read Pokedex overrides |
| PUT | `/api/worlds/{world}/pokedex` | Write Pokedex overrides |
| GET | `/api/worlds/{world}/gamedef` | `{ gamedef, source }` |
| PUT | `/api/worlds/{world}/gamedef` | `{ source }` (patched text) or `{ gamedef }` (generated); rejects text that doesn't parse |

### Base Data (read-only)
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/base-data/pokedex` | Base species data |
| GET | `/api/base-data/learnsets` | Base learnsets |
| GET | `/api/base-data/evolutions` | Base evolution chains |
| GET | `/api/base-data/items` | Base item definitions |
| GET | `/api/base-data/types` | Pokemon type list |
| GET | `/api/base-data/evolution-methods` | Evolution method constants |
| GET | `/api/base-data/games` | Game constant mappings |

---

## World File Structure

Each world lives in `worlds/{worldName}/` with this structure:

```
worlds/{world}/
├── index.js              # World registration (maps, scenes, tilesets, sprites)
├── flags.js              # Game flags with default values
├── items.js              # Item registry (entries, overrides, default mart)
├── items/                # World item classes (one per file)
├── pokedex.js            # Pokedex overrides (stats, types, learnsets, evolutions)
├── gameDef.js            # Game configuration
├── maps/                 # Tiled map JSON files (generated from master/ where a world has masters)
├── scenes/               # Scene classes (JS)
├── tilesets/              # Tileset images and JSON
├── characters/
│   ├── sprites/          # World-specific overworld spritesheets
│   └── battle/           # World-specific battle sprites
├── bgm/                  # Background music
├── soundfx/              # Sound effects
├── sounds.json           # bgm / se keys this world adds (edited on the Sounds page)
└── master/               # Master map files and build scripts
    └── maps/             # Master maps (the files the editor edits) and mapbuild.json
```

`worlds/_mapbuild/update_maps.py` and `worlds/_mapbuild/` build every world's `maps/` from its masters.
`worlds/_mapbuild/requirements.txt` lists the Python packages they need.

The editor reads and writes `flags.js`, `items.js`, `pokedex.js`, `gameDef.js` and `sounds.json` directly. Map files are read/written via the maps API. Other files (`index.js`, scenes, tilesets) are not edited by the world editor.

---

## Object Types

Objects in Tiled maps have types that determine their behavior and available properties. The type schema is defined in `worlds/_base/tileset/objecttypes.json` (the editor fetches it as `/tileset/objecttypes.json`).

| Type | Label | Description |
|------|-------|-------------|
| `npc` | NPC | Non-player character with overworld sprite, dialogue, and scripts |
| `trainer` | TRN | Trainer with battle team, line-of-sight, defeat script |
| `sign` | SGN | Readable sign with text content |
| `item` | ITM | Collectible item on the ground |
| `warp` | WRP | Warp point to another map |
| `warpLocation` | WRL | Named arrival point for warps |
| `location` | LOC | Named area zone (defines encounter regions) |
| `location-anchor` | ANC | Named point within a location |
| `trigger` | TRG | Invisible trigger zone with script |
| `pkmn` | PKM | Overworld Pokemon sprite |
| `encounters` | ENC | Encounter zone definition |
| `light` | LGT | Point light source |
| `cutTree` | CUT | Cuttable tree obstacle |
| `placeable` | PLC | Toggleable object (show/hide via script) |
| `playerSpawn` | SPN | Player spawn point |
| `personalComputer` | PC | Bedroom PC: item storage only |
| `pokecenterComputer` | PKC | Pokémon Center PC: Pokémon storage and {PLAYER}'s PC (item storage) |
| `strength-boulder` | STR | Pushable boulder |
| `effect_zone` | EFX | Visual effect area |
| `script-template` | TPL | Reusable script definition |
| `on-interact` | INT | Generic interaction trigger |
