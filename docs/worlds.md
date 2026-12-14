# World System

The game supports multiple independent worlds (map regions). Each world is a self-contained package under `worlds/<world-id>/` containing its own maps, tilesets, scenes, and configuration. Only the active world is loaded at runtime.

Every world, `_base` and `_mapbuild` is its own git repo, checked out here as a submodule; only `manifest.js` belongs to this repo. See [world-repos.md](world-repos.md).

## Directory Layout

```
worlds/
  manifest.js                 # WORLD_MANIFEST: lazy loaders, worldFromSceneKey(), resolveWorldAtBoot()
  _base/                      # [submodule world-base] Assets shared by every world (tileset/, characters/, shaders/, ui/, pokemon/, bgm/ …; the battle's asset root)
  _mapbuild/                  # [submodule _mapbuild] The map pipeline (lib + outdoor/inside/dungeons/extras stages)
    update_maps.py            # CLI: rebuild a world's derived maps from its masters
    requirements.txt          # Python packages the map pipeline needs (Pillow)
  kanto/                      # [submodule world-kanto]
    index.js                  # Entry point — registers everything via registerWorld()
    gameDef.js                # Game definition (rules, start location, species pool)
    flags.js                  # Story/progression flags (has_pokemon, visited_pewter, etc.)
    items.js                  # Items this world registers + default mart stock
    quests.js                 # Quests: givers, stages, objectives, rewards (docs/Quests.md)
    items/                    # World/story-specific item classes (Oak's Parcel, S.S. Ticket, …)
    pokedex.js                # World-specific pokédex data
    maps/                     # Derived per-zone map JSONs (generated, do not hand-edit)
    master/                   # Tiled source files + generation scripts
      maps/                   # Master tilemaps edited in Tiled
      tiles/                  # World-specific tileset source art (if any)
    scenes/                   # Phaser scene classes (one per map)
    tilesets/                 # World-specific tileset PNGs + JSONs
    bgm/                      # Background music
    soundfx/                  # Sound effects
    characters/               # Character sprites and battle art
      sprites/
      battle/
```

## Key Files

### `index.js` — World Entry Point

The single import that loads an entire world. Imports all maps, tilesets, and scene classes, then calls `registerWorld()` to push them into the global registries. This file is dynamically imported at runtime — Vite code-splits it into its own chunk so only the active world is downloaded.

```javascript
import { registerWorld } from '@/worlds/registry.js';
// ... import maps, tilesets, scenes ...

registerWorld({
  maps:               { 'KantoPalletTown': PalletTownMap, ... },
  tilesets:           { 'kanto_outside': { url, json }, ... },
  interactables:      { name: 'kanto_interactables', url, json, gen3Map },
  worldMapKeys:       { 'pallet.json': 'KantoPalletTown', ... },
  worldFile:          JSON.parse(kantoWorldRaw),
  insideMapSceneKeys: ['KantoHeroHouseF1', ...],
  scenes:             { KantoPalletTown, KantoRoute1, ... },
  gameDef:            gameDef,
  flags:              flags,     // ./flags.js
  quests:             quests,    // ./quests.js (docs/Quests.md)
});
```

### `gameDef.js` — Game Definition

Defines the rules and configuration for this world: species pool, start scene, EXP rate, game mode, encounter tables, etc. Used by the new-game wizard and save system. See `docs/gameDef.md` for the full field reference.

A world without a gameDef can't be selected from the TitleScreen new-game wizard. It's only reachable via `VITE_LOAD_MAP`.

### `flags.js` — Story Flags

Default values for this world's progression flags (e.g. `has_pokemon`, `has_cut`, `visited_pewter`), passed as `registerWorld({ flags })`. A new game (`game/RESET`) starts from `defaultGameFlags()` (`src/data/gameFlags.js`): the game's own base flags (HMs, Pokédex, follower, debug), then the world's flags over them, so a world's value wins. Scripts and events then toggle them as the player progresses. A save keeps its own flags, so changing a default only affects new games. The world editor's Flags editor writes this file.

### `items.js` and `items/` — World Items

`items.js` lists the items this world registers, plus its default mart stock. Every item has a **unique string id** (`'potion'`, `'poke_ball'`, `'hm01_cut'`, `'oaks_parcel'`). Bag entries, mart stock and saves all store that id.

Where an item's class lives depends on whether it's specific to one world:

- **Generic items** (medicine, balls, TMs/HMs, rods, Bicycle, fossils, …) come from `Items` in `@spriteworld/data`. Refer to them in code with `ITEM_IDS`, e.g. `ITEM_IDS.POTION === 'potion'`.
- **World/story items** (Oak's Parcel, S.S. Ticket, Silph Scope, Devon Goods, Red Scale, …) belong to the world that uses them, in `worlds/<world>/items/<Name>.js`. Each subclasses `BaseItem` and **always sets an explicit `id`**, so renaming the display name can't break saves. The id must not clash with `ITEM_IDS` or with another world's items; each world's `items.test.js` checks the first (see [world-repos.md](world-repos.md#rules)). Nothing checks across worlds any more, so pick ids that name the world's story (`oaks_parcel`, `devon_goods`).

```js
// worlds/kanto/items/OaksParcel.js
import { BaseItem } from '@spriteworld/data';
export default class OaksParcel extends BaseItem {
  constructor() {
    super({ id: 'oaks_parcel', name: "Oak's Parcel", category: 'key', description: '…' });
  }
}

// worlds/kanto/items.js
import { Items, ITEM_IDS } from '@spriteworld/data';
import OaksParcel from './items/OaksParcel.js';

const entries = [
  { cls: Items.Potion },
  { cls: Items.Pokeball, price: 150 },  // optional overrides: label, category, price, description
  { cls: OaksParcel },
];

export default {
  items: entries.map(({ cls, ...o }) => ({ instance: new cls(), ...o })),
  defaultMartItems: [ITEM_IDS.POTION, ITEM_IDS.POKE_BALL],
};
```

Leave `defaultMartItems` out (don't set it to `[]`) if the world has no mart stock. Registration overwrites the previous world's list whenever the field is present.

`src/worlds/registry.js` passes this to `registerItemDefs()` (`src/data/itemDefs.js`), which keys each def by its string id and indexes its display name and aliases. `resolveItemId()` accepts an id, a display name or an alias, so maps and scripts can keep using names (`"TM24"`, `"Poké Ball"`). It returns `null` when the item isn't registered by the loaded world, and it warns if two different classes register the same id.

Bag entries are stored as `{ id: 'potion', label, quantity }`. Older saves with numeric ids are migrated on `bag/LOAD` by resolving each entry's saved `label`. A legacy numeric `registeredItem` has no label, so it's cleared.

**Kanto interiors and dungeons from FRLG:** the Kanto inside/dungeon masters also hold 170 locations generated from the pokefirered decomp by `worlds/kanto/master/maps/build_kanto_frlg.py`. They are marked `frlg-gen`; see [kanto-interiors-from-frlg.md](kanto-interiors-from-frlg.md).

### `maps/` — Derived Map JSONs

Per-zone Tiled JSON files generated by the python scripts in `master/maps/`. **Never hand-edit these** — edit the master maps in Tiled and regenerate:

```bash
python3 worlds/_mapbuild/update_maps.py kanto
```

The `.world` file in this directory defines how outdoor zones are stitched together into the merged overworld tilemap.

### `master/` — Tiled Source Files

Contains the master tilemaps that are edited directly in Tiled:

| File | Purpose |
|------|---------|
| `maps/<World>.json` | Outdoor master (all outdoor zones in one file) |
| `maps/<World>_inside.json` | Indoor master (houses, gyms, shops, labs) |
| `maps/<World>_dungeons.json` | Dungeon master (caves, forests) |
| `maps/mapbuild.json` | The world's map-pipeline config: file-name stem, scene prefix, outdoor offset, name overrides, postBuild scripts (see [editing-maps.md](editing-maps.md#mapbuildjson)) |
| `maps/gid_map.json` | GID mapping for outdoor tilesets |
| `maps/inside_gid_map.json` | GID mapping for indoor tilesets |
| `maps/dungeon_gid_map.json` | GID mapping for dungeon tilesets |
| `tiles/` | World-specific tileset art |

### `scenes/` — Phaser Scene Classes

One JS file per map. Each extends `GameMap` and configures map-specific behavior: NPC scripts, encounter tables, warps, and interactable plugins. Scene keys are PascalCase prefixed with the world name (e.g. `KantoPalletTown`, `KantoRoute1`).

### `tilesets/` — World-Specific Tilesets

PNG spritesheets + JSON metadata for tilesets unique to this world. Registered via `registerWorld({ tilesets })`. Examples: `kanto_outside`, `kanto_inside`.

`kanto_extras` is the odd one out: it holds only the tiles that the random test maps (`src/maps/random/`) use and kanto's own tilesets lack. The pipeline's extras stage writes it (see [editing-maps.md](editing-maps.md#test-maps-the-extras-stage)), and kanto registers it because those maps load with kanto.

Every world also has its own **interactables** tileset, `<name>_interactables.png/.json`, plus `gen3_to_<name>_interactables.json`. It holds the item tiles (cut tree, bush, Strength boulder, Poké Ball, hidden item) and, for pipeline worlds, every other "common" tile (GIDs `1..common_count` of each map). The map pipeline writes it; a world built without the pipeline keeps a checked-in copy. Register it with the `interactables` key rather than `tilesets`:

```javascript
import kanto_interactables from './tilesets/kanto_interactables.png';
import kanto_interactables_json from './tilesets/kanto_interactables.json';
import kanto_interactables_gen3 from './tilesets/gen3_to_kanto_interactables.json';

registerWorld({
  interactables: {
    name: 'kanto_interactables', url: kanto_interactables,
    json: kanto_interactables_json, gen3Map: kanto_interactables_gen3,
  },
  // ...
});
```

`GameMap.preloadMap()` sets `scene.interactablesKey` to the interactables tileset in the map's own tileset list (falling back to any registered one), and `BaseItem` draws item sprites from that texture, translating gen3 tile ids through its `gen3Map`. Because each world has its own copy, rebuilding one world never renumbers another world's tiles.

## Registration System

All world data flows through `src/worlds/registry.js`. The registries are global mutable objects — `registerWorld()` merges into them additively.

| Registry | Purpose |
|----------|---------|
| `MAP_REGISTRY` | Scene key → map JSON data |
| `TILESET_REGISTRY` | Tileset name → `{ url, frameWidth, frameHeight }` |
| `TILESET_JSON_REGISTRY` | Tileset name → tileset JSON (collision/animation data) |
| `INTERACTABLES_REGISTRY` | Interactables tileset name → gen3 GID → interactables GID (item sprites) |
| `WORLD_MAP_KEYS` | Map filename → scene key (for the `.world` stitcher) |
| `WORLD_FILES` | Array of parsed `.world` file objects |
| `INSIDE_MAP_SCENE_KEYS` | Scene keys for indoor maps (excluded from merged overworld) |
| `WORLD_SCENES` | Scene key → Phaser Scene class |
| `WORLD_GAME_DEFS` | GameDef ID → game definition object |
| `SOUND_REGISTRY` | `{ bgm, se }`: the base sounds plus each world's `sounds` |

`registerWorld()` also merges a world's `sprites` / `trainerSprites` into `Tileset.sprites` / `Tileset.trainer`,
registers its `items`, adds its `flags` to the new-game flag defaults (`registerWorldFlags`, `src/data/gameFlags.js`)
and registers its `quests` (`registerQuests`, `src/quests/registry.js`).

### Shared Tilesets

Some tilesets are used by all worlds and are pre-registered in `registry.js` at module init (no `registerWorld()` call needed):

- `gen3_inside`, `gen3_outside` — standard Gen 3 indoor/outdoor tiles
- `rse_inside`, `rse_outside` — RSE-era tiles
- `animated_grass` — animated grass overlay
- `caves` — cave/dungeon tiles
- `gen3_gyms_inside` — gym interior tiles

## Conditional Loading

Worlds are loaded on demand via `worlds/manifest.js`. Only one world is loaded per session.

### Boot Resolution

`resolveWorldAtBoot()` determines which world to load before Phaser starts:

1. **`VITE_LOAD_MAP`** env var — parses the scene key prefix (`KantoWorld` → kanto)
2. **`VITE_LOAD_SLOT`** env var — peeks at `localStorage` for the save slot's `currentMap` or `gameDef.startScene`
3. **Neither set** — no world loaded yet; TitleScreen handles it

### TitleScreen Resolution

When the user reaches the TitleScreen without a world pre-loaded:

- **New Game** — the wizard preset determines `startScene`, which implies the world. The world chunk is fetched and registered before launching.
- **Continue** — the save slot's `currentMap` determines the world. Same dynamic load.

### Adding a New World

1. Create `worlds/<worldid>/` with the standard directory structure
2. Create `index.js` that calls `registerWorld({ ... })`
3. Add an entry to `WORLD_MANIFEST` in `worlds/manifest.js`:
   ```javascript
   const WORLD_MANIFEST = {
     kanto:    () => import('@Worlds/kanto/index.js'),
     newworld: () => import('@Worlds/newworld/index.js'),
   };
   ```
4. If the world has a `gameDef.js`, either register it in `src/data/gameDefs/index.js` or add the preset ID to TitleScreen's `WIZARD_FIELDS` values
5. If the world has master maps, add `master/maps/mapbuild.json` so `worlds/_mapbuild/update_maps.py` can rebuild them
6. Scene keys must be PascalCase-prefixed with the world ID (e.g. `NewworldTownOne`) — `worldFromSceneKey()` uses this prefix to resolve which world to load

### Scene Key Convention

Scene keys must start with the world ID (case-insensitive match):
- Kanto scenes: `KantoPalletTown`, `KantoRoute1`, `KantoWorld`

This convention is how `worldFromSceneKey()` in `manifest.js` maps a scene key back to its world for dynamic loading.

The random test scenes (`Test`, `Skyland`, `Base`, `Forest`, `VermillionGym`, …) carry no prefix. `SCENE_WORLDS` at the top of `manifest.js` maps them to `kanto`, whose tilesets they're built from. Add a new test scene there too, or it loads without a world and its tilesets won't resolve.

## Map Generation

See [editing-maps.md](editing-maps.md) for the full map editing workflow and [map_building.md](map_building.md) for the object types. The short version:

1. Edit the master map in Tiled or the world editor (`worlds/<world>/master/maps/<World>.json`; see [master-maps.md](master-maps.md))
2. Run `python3 worlds/_mapbuild/update_maps.py <world>` to regenerate derived per-zone maps (`npm run dev` does this on save)
3. The derived maps land in `worlds/<world>/maps/` and are imported by `index.js`

`update_maps.py` runs the outdoor, inside, dungeons and (if configured) extras stages in that order, then the world's `postBuild` scripts (kanto: `export_scripts.py`). Name stages to run only some (`update_maps.py kanto inside`); pass `--no-post` to skip `postBuild`.
