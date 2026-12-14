# Kanto interiors and dungeons from the FRLG decomp

`worlds/kanto/master/maps/build_kanto_frlg.py` fills in the Kanto interiors
and dungeons that the masters were missing. It reads the pokefirered decomp
and appends one `location` per FRLG map to:

- `kanto_inside.json`: maps on the `gTileset_Building` primary tileset.
- `kanto_dungeons.json`: maps on the `gTileset_General` primary tileset.

It does not hand-draw anything. Every FRLG metatile is redrawn with the 32px
tiles the masters already use, so the result looks the same as the
hand-built maps.

```bash
python worlds/kanto/master/maps/build_kanto_frlg.py                # decomp at ../data/decomps/pokefirered
python worlds/kanto/master/maps/build_kanto_frlg.py --dry-run      # report only, write nothing
python worlds/kanto/master/maps/build_kanto_frlg.py --decomp /path/to/pokefirered
```

Then slice the masters as usual:

```bash
python3 worlds/_mapbuild/update_maps.py kanto   # outdoor (new entrance warps), inside, dungeons
```

Each master is backed up to `<name>.json.bak-frlg` before the first write.
The script also writes `_base/tileset/frlg_extra.json` / `.png` and adds
entrance warps and `warpLocation`s to `kanto.json`.

Requires Python 3 with Pillow (no numpy). A full run takes about 50 s.

## Current output

| | `kanto_inside.json` | `kanto_dungeons.json` |
|---|---|---|
| Locations generated | 124 | 47 (+ Mt. Moon 1F, hosted) |
| Canvas | 160 × 445 (was 100 × 100) | 300 × 548 (was 300 × 100) |
| Tiles reused from the project tilesets | 29,411 (incl. padding) | 26,377 (incl. padding) |
| Tiles from `frlg_extra` | 20,395 | 74,466 (incl. padding) |

- **`frlg_extra`** has 1,918 tiles.
- **Warps:** 599 generated in the two interior masters, plus 110 entrance
  warps in `kanto.json`.
  - 589 resolve to an existing scene and `warpLocation`.
  - 5 are FRLG dynamic warps (`_lastmap_`).
  - 1 needs wiring by hand (below).
- **Collision** matches FRLG's walkability on every land and water tile of
  every generated map. This is checked by script: 69,553 land and 1,000
  water tiles. Every padding tile collides.
- **Slicing:** a test run of all three rebuild stages (`worlds/_mapbuild/update_maps.py kanto`) on a copy
  creates 227 scenes with no warnings. Every direct warp in the sliced
  scenes then reaches an existing scene and `warpLocation`. All 20 Mt. Moon
  warps (1F, B1F, B2F and the two Route 4 doors) were also walked in game.
- **Events added** across the three masters:
  - 221 NPCs, 243 signs and 20 house/static Pokémon;
  - 6 static battles: Zapdos, Articuno, Moltres, Mewtwo and the 2 Power
    Plant Electrodes;
  - 2 trainers (the Cerulean and Route 24 Rocket grunts);
  - 1 item and 4 hidden items.

  Every FRLG item, hidden item, trainer and static Pokémon of a covered map
  is now present. This was checked by script.
- **Object ids** are unique within each master. Generated objects are
  numbered from the highest surviving hand-made id, so a hand-made object
  must not reuse an id: the Vermilion Gym puzzle objects (now 9001–9008) and
  the Cinnabar Gym door placeable (now 9010) clashed with generated ids and
  were renumbered.

## What is generated

### Which maps

Every map in the decomp's `data/maps/map_groups.json` is included except:

- **Already hand-built:**
  - Pokémon Centers, Pokémon Center 2F and Marts, which stay generic.
  - The players' house, rival's house, Oak's lab, Viridian house.
  - The eight gyms and Viridian Forest.
- **Not Kanto:** the Sevii Islands, Mt. Ember, Trainer Tower, Navel/Birth
  Island, the Link rooms and the outdoor towns/routes.

The script prints the list it skipped and why.

**Names.** Location names are the FRLG map name in CamelCase, with floors
written the Kanto-master way:

| FRLG map | Location |
|---|---|
| `PokemonTower_1F` | `PokemonTowerF1` |
| `RocketHideout_B1F` | `RocketHideoutBF1` |
| `SSAnne_1F_Corridor` | `SSAnneF1Corridor` |

The scene key is `Kanto` + name, the same as the other interiors.

### Tiles

FRLG maps are made of 16px metatiles, and one metatile = one 32px master
tile.

**Drawing.** Each metatile is rendered from the decomp's indexed `tiles.png`
and JASC palettes. Colours are quantized with `& 0xF8`, as the project
tilesets were. Each 2×-scaled image is then looked up by its exact pixels in
the master's own tilesets.

**Layers.** Each metatile's layer type decides where its top half goes:

| FRLG | Master layer |
|---|---|
| bottom layer | `floor`, or `water` for water behaviours |
| top layer, `COVERED` layer type | `subground`, below the player |
| top layer, `NORMAL`/`SPLIT` layer type | `top`, above the player |

**Collision and behaviour.** Collision comes from the block's collision bits,
plus the metatile behaviour:

| FRLG | Tile properties |
|---|---|
| collision ≠ 0 | `ge_collide` on the floor tile |
| ocean/pond/fast water, currents | water layer, `sw_water` + `ge_collide` |
| waterfall | solid floor (no Waterfall support yet) |
| `SPIN_*` / `STOP_SPINNING` | `sw_spin` = direction / `sw_stop` |
| `ICE` | `sw_slide` |
| `JUMP_*` | `sw_jump` + one-way `ge_collide_<dir>`, copied from the outdoor ledge tiles |
| elevation change (both sides not 0/15) | one-way `ge_collide_<dir>` on each side |

**Extra tileset.** A tile is reused only when one exists with the same image
*and* compatible properties. Anything else is added to
`_base/tileset/frlg_extra.json` / `.png`. That tileset is append-only, so
the GIDs stay stable across reruns:

- images the project tilesets don't have (SS Anne, Safari Zone, …)
- known images that need different collision

### Layout

**Padding.** The camera follows the player and is not clamped to the map,
so near an edge the widest FOV shows whatever is past it. A map whose FRLG
border block is not solid black is therefore padded with that border, the
tile the game itself draws outside the map. Maps with a black border (every
building interior, SS Anne and Silph Co. rooms, Rocket Hideout, Pokémon
Tower, …) get no padding, because the void is black too.

- 23 maps are padded: Cerulean Cave, Diglett's Cave, Rock Tunnel, Seafoam
  Islands, Victory Road, the Safari Zone areas, the SS Anne deck and the two
  Celadon rooftops. The script prints the list.
- The amount is set per master in `PAD`: 20 tiles left/right and 12
  top/bottom.
- 20 × 12 covers the widest FOV on any 16:9 screen: 2560×1440 at zoom 2
  shows 40 × 22.5 tiles (`src/utilities/fovZoom.js`). Ultra-wide screens
  can still see past it.
- The border is laid out as `GetBorderBlockAt` does: the 2×2 (or 3×2)
  pattern is anchored on the map's top-left corner, and every border tile
  collides.
- The `location` rect includes the padding, so a map like Rock Tunnel 1F
  (48 × 40 in FRLG) slices to 88 × 64. Warps, items and grass zones are
  shifted by the same amount.

**Packing.** A location already in the master keeps its place on a rerun, so
its tiles and objects don't move. New ones are shelf-packed below the
existing content, with a 1-tile gap. The canvas is resized to fit, growing or
shrinking, and existing tiles and objects keep their coordinates.

**Hosted maps.** A map in `HOSTED` is generated inside a hand-made location
instead of a location of its own, at a fixed offset. Its rectangle is redrawn
from the decomp on every run, while the hand-made tiles around it and the
location's own objects stay. Its warps, items and events are generated as
usual, and its map settings are merged into the host's. The host keeps its
`encounter-table` and `isCave`.

- **Mt. Moon 1F** (48 × 40) sits at (10, 9) in the hand-made `MtMoonF1`
  (69 × 58). Around it are the pool alcove with a Clefairy to the west, and
  the Zubat chamber to the east, with its `MtMoonF1ZubatTrigger`, which is
  inside the FRLG rectangle at (55, 15). It is a one-off (`once`): the three
  Zubats show a `!`, fly off north through the rock, and are removed, and the
  map var `zubat_hidden` keeps them away afterwards.
- The host must be named as the generated location would be, and the
  rectangle must fit inside it, or the script stops.

**Tilesets.** `frlg_extra` is always the last tileset of a master. When it
was not, the script moves it last and renumbers every gid, and the master's
`*_gid_map.json` with it, so new `frlg_extra` tiles never shift another
tileset's gids.

**Water.** FRLG water converts to the still gen3_outside frame (4130). Before
writing, the script swaps it for the animated tile (4129) on the `water`
layer, as `update_maps.py` does, so reruns don't churn it.

**Layout as Tiled saves it.** Generated objects are written with their
properties sorted and an `opacity`, as Tiled saves them. A rerun with no
decomp change rewrites the masters, `frlg_extra` and the gid maps
byte for byte, and so does opening and saving a master in Tiled.

**Reruns.** Everything generated carries the property `frlg-gen = true`. A
rerun removes those objects and locations, clears their tiles, and builds
them again, so hand edits to non-generated content are never touched.

**Hand-polishing a generated location.** Remove `frlg-gen` from its
`location` and the script will leave it alone. Its objects stay `frlg-gen`
until you clear that too.

### Objects

**Warps.** Each FRLG `warp_event` becomes a `warp` object.

- **Between generated maps:** `warp = Kanto<Dest>` and `warp-location =
  <Dest>W<id>`. Every warp gets a `warpLocation` named `<Loc>W<id>` on the
  nearest walkable non-warp tile, facing away from the warp.
- **To a hand-built map** (for example Viridian Forest): the destination
  comes from the `EXISTING_DEST` table in the script. Viridian Forest's
  FRLG warps 0, 1 and 4 map to its `SouthEntry`, and 2, 3 and 5 to
  `ViridianForestNorthEntry`. The forest's own exits go back into the
  generated gatehouses, so Route 2 → gatehouse → forest works as in FRLG,
  and Route 2 has no direct warp into the forest. If the table has no
  entry, the warp is written with no `warp` target, which the engine treats
  as a no-op (with a console warning), and the script reports it.
- **To a map with no master equivalent:** the `ALIAS_DEST` table sends it to
  an outdoor door instead. The SS Anne deck exterior is not built, so
  leaving the ship lands on Vermilion's dock.
- **To an outdoor map:**
  1. `kanto.json`'s offset for that town or route is found in three steps:
     - Matching tiles between the FRLG map and the master. A clear peak is
       accepted, at least 1.5× the runner-up, because the master is
       hand-polished and only part of it still matches exactly.
     - Failing that, an offset where 2+ FRLG doors land on existing master
       warps.
     - Failing that, the FRLG `connections` to a neighbour that was already
       placed. This is how Routes 10, 19, 20 and 22 are placed: open sea and
       heavily edited routes match too few tiles.
  2. The interior's warp then goes to `KantoWorld` with an explicit
     `warpLocation` in `kanto.json`.
  3. A matching entrance `warp` is added on every tile of the outdoor door.
     FRLG docks and gate edges are 2–3 warps wide. A tile that already has a
     hand-made warp keeps it, and the script lists those.
  4. If no offset can be found, the warp falls back to `_lastmap_`.

**Items.**
- Item balls become `item` objects. The item id is the FRLG `ITEM_*`
  constant in lower case, `parlyz_heal` for Paralyze Heal, and `TMxx` for
  TMs.
- Hidden items become `item` objects with `hidden = true`.

**Encounters.** These come from the decomp's `src/data/wild_encounters.json`, using the
FireRed tables. Duplicate species are merged, with their rarities summed.

| FRLG | Master |
|---|---|
| land mons, map has tall grass | `grass` slot + `encounters` zones over the grass, traced by `worlds/_mapbuild/zones.py` |
| land mons, no tall grass (caves, towers, mansion) | `isCave` + `cave` slot (a step anywhere can trigger) |
| water mons | `surf` slot (implicit: any water tile) |
| fishing | `old-rod` / `good-rod` / `super-rod` |
| rock smash | `rock-smash` |

The tables go inline in the location's `map-settings`, as the existing Kanto
masters do.

**Map settings.** `can_bike`, `can_run` and `can_escape` come from the FRLG
`allow_*` flags. `can_see` is false where FRLG `requires_flash` is set.

### NPCs, trainers, signs, static Pokémon

After the maps are placed, an events stage (`Events` in the builder, with
the decomp parsing in `frlg_events.py`) checks every FRLG `object_event` and
`bg_event` against all three masters, and adds what is missing as
`frlg-gen` objects. It covers:

- generated maps, at their own location;
- outdoor towns and routes in `kanto.json`, at the offset found for the
  entrance warps (see above);
- the hand-built maps listed in `HAND_EVENTS`, at a fixed offset from
  their location. These are the players' and rival's houses, Oak's lab,
  the Viridian house, the eight gyms and Viridian Forest.
  The offsets were found by tile matching, then checked by voting the
  hand-made objects' positions.

**What counts as already there.** An event is skipped when a hand-made
object already stands for it:

- items and hidden items: same item within 8 tiles;
- trainers: same trainer name anywhere in the map, else any trainer within
  2 tiles;
- NPCs, signs, Pokémon: one of the same type within 2 tiles.

**What is made:**

| FRLG | Object |
|---|---|
| item ball | `item` |
| hidden item | `item`, `hidden = true` |
| `trainerbattle_*` script | `trainer`: name, sprite, sight (`seen-radius`), intro, defeat and post-battle text, and the party from `trainer_parties.h` with held items and moves |
| `setwildbattle` (Zapdos, Articuno, Mewtwo, Power Plant Electrodes) | `pkmn` (or a Poké Ball `npc` for the Electrodes) with a script: text, wild battle, `set_flag hide_<x>`, `remove_npc` |
| species sprite, no battle | `pkmn` with its text (the dex number is the texture) |
| other sprite with text | `npc` with the first message of its script |
| sign `bg_event`, or a prop (clipboard, Town Map, …) with text | `sign` |

- **Text** is the first `msgbox`/`message` of the script.
  - `\p` becomes a blank line, which the textbox takes as a page break.
  - `{PLAYER}`/`{RIVAL}` become `{player}`/`{rival}`.
  - `é` becomes `{e}`.
  - Other control codes are dropped.
- **Movement:**
  - wandering → `move` + `move-radius`;
  - looking around → `spinner`;
  - `FACE_DOWN_AND_UP` etc. → `spinner` + `spin-directions`;
  - anything else → `facing-direction`.
- **Sprites:** `GFX_TEXTURE` in `frlg_events.py` maps FRLG graphics ids to
  project sprites. Unknown ones use `gentleman`, and the builder lists them.
- **Hide flags.** An object visible at a new game but hidden later by an
  FRLG flag gets `only_if <flag> == false`. For example, the Celadon
  Rockets have `hide_celadon_rockets`. The flags are in
  `worlds/kanto/flags.js`. A static Pokémon sets its own flag when it is
  battled.
- **Static battles.** A static Pokémon is a `pkmn` object with the
  legendary's dex texture, `only_if <hide flag> == false`, and this script:
  1. its text (the birds say "Gyaoo!", from `STATIC_CRY`);
  2. `start_battle` wild at the FRLG level;
  3. unless `battle_result` is `lost`: `set_flag <hide flag>` and
     `remove_npc`. Fleeing, winning and catching all remove it, as in FRLG.
- **Moltres** lives on Mt. Ember (Sevii), which isn't built. `EXTRA_EVENTS`
  puts it back in its Red/Blue home, Victory Road 2F: FRLG (15, 2), against
  the north wall of the open upper-left cave, which is master tile
  (114, 426) of `kanto_dungeons`. It uses flag `hide_moltres`, level 50.
  `EXTRA_EVENTS` coordinates are in the map json as `place()` sees it, so
  padded maps need the pad added.
- **Snorlax (hand-made, `kanto.json`).** `Route12Snorlax` and
  `Route16Snorlax` are `pkmn` objects, texture `143`. Each says "A sleeping
  POKéMON blocks the way." and has `only_if route12_snorlax` /
  `route16_snorlax == false`. Each has two `trigger` objects with
  `trigger: "item"` and `item: poke_flute` (see `docs/scriptables.md`):
  - `<name>FluteW`: 1×1, on the corridor side;
  - `<name>FluteE`: 2×3, on the open-route side, covering the north, east
    and south neighbours.

  Playing the flute on either runs the FRLG wake-up text, a level 30 wild
  battle, then (unless the player blacked out) the "returned to the
  mountains" text, the route flag and `remove_npc`. These are hand objects,
  so the builder leaves them alone.
- **Fitting the hand-made tiles.** A sign must be on a solid tile and not
  on a door. An NPC must be on a free walkable tile. If the master differs
  by one tile, the event moves to a neighbour that fits. Otherwise it is
  dropped and reported. Currently 3 signs (Route 3, Route 12, a third
  Viridian sign), 2 door signs and 1 Vermilion sailor are dropped.

**Left out on purpose (listed by the builder on each run):**

- **Story objects** (36). Their `FLAG_HIDE_*` is set by
  `EventScript_ResetAllMapFlags`, so they only appear after a story event
  (rival encounters, Mr. Fuji, post-game gossipers, …). Hand-script these
  with the story.
- **Scripted events** (about 230). Their script has a gift, trade, choice
  (yes/no, multichoice), shop, move tutor, healing, warp or a `special`.
  This covers the Silph Co. card-key doors and Pokémon Mansion statues
  (`DrawWholeMapView`), the Cinnabar quiz machines, Game Corner slots, Mt.
  Moon fossils, the S.S. Anne captain, the Name Rater, the Day-Care man and
  the Fan Club chairman. A text box would say the line without doing the
  thing, so these need hand scripts.
  `frlg_events.Scripts.scripted()` decides this. The specials that only
  draw or face are allowed (`QUIET_SPECIALS`), as are binoculars
  (`SetSeenMon`).
- NPCs, signs and Pokémon with no plain message (cutscene scripts, PCs,
  elevators).
- Story NPCs of the players' house, rival's house and Oak's lab
  (`NO_NPC_MAPS`). These maps are scripted by hand.
- Double battles are placed as single trainers and listed.

The Route 12 and 16 Snorlax are hand-made (`route12_snorlax`,
`route16_snorlax`), with Poké Flute triggers. Moltres comes from
`EXTRA_EVENTS` (Victory Road 2F). Both are described under "Static battles"
above.

## Needs wiring by hand

**Warps with no target.** These have a `warp` object but no destination:

- **`IndigoPlateauPokemonCenterF1` warp 2 → Pokémon Center 2F.** The master
  has no PC 2F.

**Outdoor doors that keep their hand-made warp:**

- **Viridian City, FRLG's school door.** The master uses it for
  `ViridianCityHouse` (variant `house1`), so `ViridianCitySchool` has no way
  in.

## Outdoor water (`kanto.json`)

This was a one-off fix, made by checking the outdoor master against FRLG's
`map.bin` files. The builder does not redo it. The convention is described
in [map_building.md](./map_building.md#water).

- **Sea rocks.** 42 FRLG sea rocks that the master lacked were added on
  Route 13, Route 18 and Vermilion's coast.
- **North Kanto water was floor-only.** 3,529 tiles of FRLG ocean (Routes
  4, 6, 12–14, 16–18, 20–22, 24, 25, Cerulean, Vermilion, Viridian,
  Cinnabar and others) were moved to the `water` layer, so they can be
  surfed. Only water connected to land the player can reach was moved. The
  sea outside the Route 20 and Cinnabar rock walls, and the Fuchsia pond
  fenced in by collision, stay floor-only decoration.
- **Surf zones.** The `surf` encounter zones were regenerated so every
  surfable tile of a location with a `surf` table is covered, and no zone
  extends past the rocks.
- Routes 14, 16, 17 and 18 have reachable water but no `surf` table. FRLG
  has no water encounters there either.

## Pipeline fix

The rebuild's `index.js` registration (now `worlds/_mapbuild/lib.py`) was fixed alongside this work:

- New scenes were never added to `registerWorld({scenes})`. The anchor
  regex expected 2-space indents and the file uses 4.
- The legacy "named export" step is skipped when `index.js` has no
  `export {` block, which removes a warning per map.
- New indoor and dungeon scenes are now added to `insideMapSceneKeys`, so
  they appear in the debug screen's warp list.

## Not generated yet

- Scripted NPCs and signs, and story-only objects (see "NPCs, trainers,
  signs, static Pokémon").
- Events of the per-town Pokémon Centers and Marts (one generic map each),
  and the S.S. Anne exterior.
- `coord_event` triggers.
- Strength boulders, and puzzles:
  - Silph Co. card-key doors
  - Rocket Hideout spinners (the tiles are there, but they are not checked
    against the FRLG puzzle logic)
  - Pokémon Mansion switches
  - Seafoam currents and boulders
- Elevators: elevator rooms are generated, but the floor menu is not wired.
- Music and weather.
