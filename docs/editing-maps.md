# Editing Maps

A practical guide to authoring maps for this project. Covers the tools you
need, how to run the game, how the rebuild pipeline works, and what goes
on a map (layers + interactable objects + scripts).

Deep dives on specific systems live in:

- [`map_building.md`](./map_building.md) — object-type reference (older; this page and master-maps.md win on the pipeline)
- [`master-maps.md`](./master-maps.md) — editing master maps in the world editor
- [`worlds.md`](./worlds.md) — the world packages and registration
- [`scriptables.md`](./scriptables.md) — every scriptable command, in detail
- [`Architecture.md`](./Architecture.md) — engine architecture overview

---

## Tooling

You'll need three things on your machine:

| Tool | Purpose | Where to get it |
|---|---|---|
| **Node.js + npm** | Runs the Phaser game (dev server & build) | <https://nodejs.org/> — any LTS release is fine |
| **Python 3** | Runs the map rebuild pipeline (`worlds/_mapbuild/update_maps.py`) | <https://www.python.org/downloads/> |
| **Tiled Editor** | The actual map editor | <https://www.mapeditor.org/> — version 1.12.x |
| **World editor** (optional) | Edits the masters zone by zone and runs the rebuild on save | The sibling project `../worldeditor`; see [master-maps.md](master-maps.md) and [world-editor.md](world-editor.md) |

Plus one Python dependency for the rebuild scripts:

```bash
pip install -r worlds/_mapbuild/requirements.txt     # Pillow: PNG composition for tileset rebuilds
```

Sibling packages the app depends on (must exist alongside this repo):

- `@spriteworld/data` at `../data/`
- `@spriteworld/battle` (battle-pr, the battle engine) at `../battle/`

---

## Running the game

```bash
npm install            # first time only
npm run dev            # dev server at http://localhost:8085
npm run build          # production build → dist/
npm run preview        # serve the prod build locally
npx jest               # run tests
```

Vite hot-reloads code, but **image/json asset changes** (everything under
`worlds/`) sometimes stick in the browser cache.
If edits don't show up, hard-refresh (Ctrl/Cmd-Shift-R) or restart the
dev server.

Hot key during gameplay: press `Space` to toggle 10× speed — useful when
exercising long scripted sequences.

---

## How maps are stored

Each world has its own folder under `worlds/`. A world with a map pipeline
keeps three tiers of files:

| Tier | Example (kanto) | Who edits it |
|---|---|---|
| **Master** | `master/maps/kanto.json`, `kanto_inside.json`, `kanto_dungeons.json` | You, in Tiled |
| **Per-zone (derived)** | `maps/pallet.json`, `maps/route1.json`, `maps/hero_house_floor1.json` | **Never by hand**: the rebuild generates these from the masters |
| **GID maps** | `master/maps/gid_map.json`, `inside_gid_map.json`, `dungeon_gid_map.json` | Written by the rebuild; checked in so tile-id assignments stay stable across runs |

The world with a pipeline today is `kanto`. A world opts in with a
`master/maps/mapbuild.json` (see [below](#mapbuildjson)).
`src/maps/spriteworld/` is a legacy region that predates `worlds/` and still
uses its own copies of the old per-stage scripts.

### The rebuild pipeline

The `gen3_outside` / `gen3_inside` source tilesets are huge. The engine
doesn't load them directly. The rebuild compiles trimmed per-world tilesets
(`kanto_interactables.png`, `kanto_outside.png`, `kanto_inside.png`,
`kanto_dungeons.png`, all in `worlds/kanto/tilesets/`) holding only the
tiles actually used.

One script rebuilds any world:

```bash
python3 worlds/_mapbuild/update_maps.py kanto                  # outdoor → inside → dungeons → extras, then postBuild
python3 worlds/_mapbuild/update_maps.py kanto inside           # one stage
python3 worlds/_mapbuild/update_maps.py kanto outdoor dungeons # several, always run in pipeline order
python3 worlds/_mapbuild/update_maps.py kanto --no-post        # skip postBuild (kanto: export_scripts.py)
python3 worlds/_mapbuild/update_maps.py --list                 # worlds that have a mapbuild.json
npm run maps:kanto                                   # same as the first line
```

`npm run dev` also runs it: saving a master in Tiled rebuilds that master's
stage of its world (see `mapRebuildPlugin` in `vite.config.js`).
`scripts/watch-maps.py` / `scripts/watch-maps.js` do the same without Vite.

Most Kanto interiors and dungeons in `kanto_inside.json` / `kanto_dungeons.json`
are generated from the FRLG decomp (objects and locations with `frlg-gen = true`).
Rerun `build_kanto_frlg.py` before the rebuild to regenerate them; see
[kanto-interiors-from-frlg.md](kanto-interiors-from-frlg.md).

The code lives in `worlds/_mapbuild/`:

| File | Stage |
|---|---|
| `outdoor.py` | `<name>.json` → outdoor maps, `<name>.world`, `<name>_outside` + `<name>_interactables` tilesets, `gid_map.json` |
| `inside.py` | `<name>_inside.json` → interior maps, `<name>_inside` tileset |
| `dungeons.py` | `<name>_dungeons.json` → dungeon maps, `<name>_dungeons` tileset |
| `extras.py` | Hand-made maps outside the masters (kanto: the random test maps) → recompiled against the world's tilesets, plus `<name>_extras` |
| `lib.py` | Shared plumbing: `configure(world)` path setup, zone slicing, layer ordering, JSON skeletons, `index.js` registration |

Each stage:

1. Reads its master `.json` (edited in Tiled).
2. Slices every named rectangle or polygon in the master's `maps`
   objectgroup into its own zone file.
3. Remaps the source tile GIDs to compact world GIDs (recorded in the
   GID maps for stability across runs).
4. Rebuilds the compiled tilesets by cropping pixels from the source sheets.
5. Creates any missing scene file under `worlds/<world>/scenes/` and
   registers new maps and scenes in `worlds/<world>/index.js`.

A stage whose master doesn't exist is skipped.

**Order matters.** The outdoor stage writes `gid_map.json` (containing
`common_count`), which the inside and dungeons stages both read.
`update_maps.py` always runs the stages you ask for in that order.

**Each world has its own common tileset.** The outdoor stage writes
`<name>_interactables.json/.png` and `gen3_to_<name>_interactables.json` into
`worlds/<world>/tilesets/`. It holds GIDs `1..common_count` of every map in
the world: the item tiles plus the gen3_outside tiles interiors also use.
Rebuilding one world never touches another world's tiles. Register it in the
world's `index.js` with `registerWorld({ interactables })`
(see [worlds.md](worlds.md#tilesets--world-specific-tilesets)).

**Only tiles referenced in the master map get compiled.** If you edit a
tile's properties in `gen3_*.json` but that tile isn't placed anywhere,
nothing propagates. Drop the tile into a zone once and rerun.

See [`map_building.md`](./map_building.md) for item-tile handling and the
add-a-new-map steps.

### mapbuild.json

Everything world-specific the pipeline needs lives in
`worlds/<world>/master/maps/mapbuild.json`:

```json
{
  "name": "kanto",
  "scenePrefix": "Kanto",
  "outdoor":  { "offset": [2592, 7616], "nameToFile": { "PalletTown": "pallet.json" } },
  "inside":   { "nameToFile": {}, "nameToSceneKey": { "ProfLab": "ProfessorLab" } },
  "dungeons": { "nameToFile": {}, "nameToSceneKey": {} },
  "extras":   { "masters": "src/maps/random/master", "output": "src/maps/random" },
  "postBuild": ["export_scripts.py"]
}
```

| Key | Meaning |
|---|---|
| `name` | File-name stem: masters `<name>.json` / `<name>_inside.json` / `<name>_dungeons.json`, tilesets `<name>_outside` etc., `<name>.world` |
| `scenePrefix` | Prefixed onto every zone name to form its scene key (`Route1` → `KantoRoute1`), so worlds can reuse zone names |
| `outdoor.offset` | Master pixel position of world origin `(0, 0)` in `<name>.world`. Derive it from a warp whose target position is known (see `outdoor.py`'s docstring) |
| `*.nameToFile` | Zone name → output file name, for zones whose file isn't the snake_case of the zone name |
| `*.nameToSceneKey` | Zone name → scene key (before the prefix), for maps registered under a different name |
| `extras` | Optional. `masters`: a folder of hand-made Tiled maps; `output`: where their compiled copies go. Both are relative to the project root. Without it the extras stage is skipped |
| `postBuild` | Scripts in `master/maps/` run after the stages, unless `--no-post` is passed |

Source tilesets are looked up in `worlds/<world>/tilesets/`, then
`worlds/<world>/master/tiles/`, then `worlds/_base/tileset/`.

### Test maps: the extras stage

The random test maps (`Test`, `Skyland`, `Forest`, `VermillionGym`, …) aren't
part of any master, but they load with kanto and draw from kanto's compiled
tilesets. They have their own masters:

| Path | What |
|---|---|
| `src/maps/random/master/*.json` | **Edit these** in Tiled. Drawn with the raw source tilesets (`gen3_outside`, `gen3_inside`, `caves`, `frlg_extra`, …) |
| `src/maps/random/*.json` | Generated. What the scenes load. Don't edit |
| `worlds/kanto/tilesets/kanto_extras.png/.json` | Generated. Tiles the test maps use that kanto's own tilesets lack |

```bash
python3 worlds/_mapbuild/update_maps.py kanto extras
```

For every tile in a test master, the stage looks for a tile in
`kanto_interactables`, `kanto_outside`, `kanto_inside` or `kanto_dungeons`
(in that order) with identical pixels and identical behaviour: properties,
collision shapes, animation timing. A match reuses the compiled tile.
Anything else is copied into `kanto_extras`, animation frames included, so
test content never grows kanto's real tilesets. Flip flags are kept.

Each output map lists `kanto_interactables` at firstgid 1 (BaseItem needs
it), then only the tilesets it uses, in the order outside, inside, dungeons,
extras.

The stage runs last in a full rebuild because it reads the tilesets the
other stages compile. Their GIDs can shift, so the test maps are rebuilt
with them. `npm run dev` reruns it when a test master is saved.

Masters must use external tilesets and uncompressed (CSV/JSON array) layer
data; the stage refuses embedded tilesets and chunked or encoded layers.

A new test map needs a master here, a scene, an entry in `src/test-map/maps.js`,
and its scene key in `SCENE_WORLDS` in `worlds/manifest.js`
(see [worlds.md](worlds.md#scene-key-convention)).

---

## Map layer structure

Every map has these layers, rendered bottom-to-top:

| Layer | Required | Purpose |
|---|---|---|
| `floor` | ✅ | Bottom decoration (ground patterns, shadows) |
| `water` | ⬜ | Surfable water (`sw_water` tiles). Must sit directly above `floor` so the player and surf mount draw over it |
| `subground` | ✅ | Second ground layer (paths, transitions) |
| `ground` | ✅ | Main walkable surface |
| `middle` | ⬜ | Optional layer between ground and top (fences, low walls) |
| `top` | ✅ | Drawn **above** characters (bridge surfaces, ledge tops) |
| `interactions` | ✅ | Object layer — every interactive thing lives here |

The engine renders tile layers automatically; you don't need to touch
JS code to add a new tile layer between the required ones.

The engine draws layers in the order they appear in the map JSON. The
rebuild sets that order from each stage's `LAYER_TEMPLATE`, and
`_mapbuild/lib.sort_layers` puts any tile layer missing from the template
**last**, above every character. It prints a `WARNING: tile layer "…" is
not in LAYER_TEMPLATE` when that happens. Fix it by adding the layer to
the template in `worlds/_mapbuild/outdoor.py`, `inside.py` and `dungeons.py`. A missing `water`
entry is what once hid the surfing player in Cerulean Cave.

Paint water with the **animated** tile (gen3_outside `4129`), not one of
its frames such as `4130`. A frame looks the same in Tiled but never
animates in game. `_mapbuild/lib.load_master` swaps any frame found on the
master's `water` layer for the animated tile that plays it, and prints how
many it swapped. Repaint those tiles in the master to silence the message.
The swap only touches the `water` layer, so `floor` tiles that use a frame
on purpose are left alone.

Collision is a **tile-level property**, set on the source tileset
(`gen3_*.json`) in Tiled:

- `ge_collide` (bool) — `true` blocks entry from every direction
- `ge_collide_up` / `_down` / `_left` / `_right` (bool) — blocks entry
  from one side only (ledges, one-way tiles)

---

## Interactions — the object layer

Every interactive thing is a Tiled **object** placed on the
`interactions` layer. The object's **type** field routes it to a
specific engine plugin (`src/objects/interactables/`). Properties are
attached per object.

Commonly-used types (see [`map_building.md`](./map_building.md) for the
full property list of each):

| Type | What it does |
|---|---|
| `playerSpawn` | Default player start position on this map |
| `warpLocation` | Named destination another map's `warp` points at |
| `warp` | Tile(s) that teleport the player to another map |
| `npc` | Non-battling NPC (can have a `script`) |
| `trainer` | Battle-initiating trainer |
| `sign` | Readable sign / notice board |
| `item` | Pick-up item on the ground |
| `encounters` | Wild Pokémon zone (rectangle or polygon) |
| `cutTree` / `strengthBoulder` | HM obstacles |
| `ledge` | One-way jump |
| `slideTile` / `spinTile` | Ice / spinner |
| `light` | Ambient light source |
| `trigger` | Scriptable zone or interact point |
| `personalComputer` | PC |
| `location` | Named tile location (anchor) — referenced by scripts |

The canonical list of types and their properties is declared in
`worlds/_base/tileset/objecttypes.json` — import it into Tiled via
**Map → Map Properties → Custom Types → Import** so the editor knows
about every type and its custom properties.

---

## Scripts

Scripts are JSON arrays of commands attached to a Tiled object. They
let you author dialogue, item gifts, flag toggles, character movement,
branching, yes/no prompts, etc. — without touching engine code.

### Attaching a script

Three host objects can carry a script:

1. **`trigger` object** — put a JSON array in a `script` property
   (multiline string). Optional props:
   - `once: true` — run only once per save. Completion stored as
     `script_done_<objectName>` in `gameFlags`.
   - `trigger: "interact" | "enter" | "map_enter"` —
     *interact* (press Z, default), *enter* (stepping onto it), or
     *map_enter* (once after the map finishes loading).
2. **`npc` object** — `script` property, runs on talk. Use
   `script-repeatable: true` to let it fire every interaction.
3. **`pkmn` object** — `script` property, runs after the player
   dismisses the Pokémon's dialogue textbox.

### Example — simple dialogue + item gift

```json
[
  { "propertytype": "cmd-dialogue",  "value": { "text": "Here, take this!" } },
  { "propertytype": "cmd-give_item", "value": { "name": "potion", "qty": 1 } },
  { "propertytype": "cmd-dialogue",  "value": { "text": "Use it wisely." } }
]
```

The `cmd-*` prefix on `propertytype` is how the runtime routes the
command. Anchors referenced by movement commands (`anchor: "npcSpot"`)
are resolved against `location` objects on the same map.

### Most-used commands

Quick reference (full list with every option in
[`scriptables.md`](./scriptables.md)):

| Command | What it does |
|---|---|
| `dialogue` | Show a textbox |
| `give_item` / `give_pokemon` | Add to bag / party |
| `set_flag` / `if_flag` | Toggle / branch on a game flag |
| `heal_party` | Full restore all party Pokémon |
| `warp_player` / `warp_npc` | Teleport to an anchor/tile |
| `warp_to_variant` | Fade, restart the current map in another variant, player stays on the same tile |
| `move_npc` / `move_player` / `walk_to_char` | Animated walk |
| `face_char` | Turn one char to face another |
| `camera_pan` / `camera_follow_npc` / `camera_follow_player` | Camera control |
| `fade_in` / `fade_out` | Screen fades |
| `disable_input` / `enable_input` | Lock / unlock player control |
| `spawn_npc` / `spawn_pkmn` | Dynamically add a character |
| `teach_move` | Trigger the move-learner UI for a party mon |
| `escape_rope` | Return to the last outdoor tile |
| `if_facing` / `if_party_count` | Common branches |

Combined with `trigger: "map_enter"` this covers most cutscene needs
— a map can auto-run a scripted intro when you walk in.

---

## Typical workflow

1. Open the master JSON (`worlds/kanto/master/maps/kanto.json` / …) in Tiled.
2. Edit the tile layers, add/move zone rectangles in the `maps`
   objectgroup, place interaction objects on the `interactions` layer.
3. Save.
4. Run `python3 worlds/_mapbuild/update_maps.py <world>` (with `npm run dev` running,
   saving the master already did this for its stage).
5. `npm run dev` (if it's not already running) and hard-refresh the
   browser.

If a specific change isn't showing up, check:

- Did the rebuild script actually write the zone file? `git status`
  will show the modified JSON.
- Are you editing a **derived** per-zone file by accident? Those are
  overwritten on every rebuild.
- Did you edit a tile in `gen3_*.json` that isn't placed in any zone?
  The rebuild only compiles used tiles — drop it into a zone once to
  seed the mapping.
- Browser cache — hard-refresh.

---

## Adding a new world's maps

Nothing in the pipeline is per-world code; a world opts in with a config file:

1. Create the world folder (`worlds/<world>/`, with its `index.js`; see
   [worlds.md](worlds.md)).
2. Create the master `worlds/<world>/master/maps/<name>.json` (and
   `<name>_inside.json` / `<name>_dungeons.json` if needed) in Tiled, using
   the gen3 tilesets as the paint source.
3. Add a `maps` objectgroup to each master with a named rectangle or polygon
   for every sub-zone.
4. Write `worlds/<world>/master/maps/mapbuild.json` (see [above](#mapbuildjson)).
5. Run `python3 worlds/_mapbuild/update_maps.py <world>`. It produces the compiled
   tilesets and zone files, and registers new scene keys automatically.
   Add an `npm run maps:<world>` entry to `package.json` if you like; Vite
   and the watch scripts pick the world up from its `mapbuild.json`.
