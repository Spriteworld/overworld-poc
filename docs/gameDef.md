# Game Definition

A game definition (game def) is a plain object that configures the rules and behaviour of a playthrough. The active def is managed by `src/data/gameDef.js` and defaults to the Kanto Classic preset.

```js
import { setGameDef } from '@Data/gameDef.js';
import { nuzlocke } from '@Data/gameDefs/';

setGameDef(nuzlocke);
```

`setGameDef` merges the supplied object over the default Kanto preset, so partial overrides are safe.

## Built-in Presets

| File | `id` | Description |
|---|---|---|
| `worlds/kanto/gameDef.js` | `kanto` | Standard Gen 1 Kanto experience (base preset). |
| `src/data/gameDefs/nuzlocke.js` | `nuzlocke` | Kanto with Nuzlocke rules enforced. |
| `src/data/gameDefs/randomizer.js` | `randomizer` | Kanto with seeded-random encounter tables, 4 random moves per Pokémon (`learnsets: '4random'`) and shuffled warps (`entranceRandomizer: 'random'`). |

Each world keeps its own definition in `worlds/<world>/gameDef.js` (see [worlds.md](worlds.md)). `src/data/gameDefs/index.js` registers the presets in `WORLD_GAME_DEFS` (`src/worlds/registry.js`); the default def is `WORLD_GAME_DEFS.kanto`.

## Settings Reference

### `id` · `string`
Unique identifier for the preset.

---

### `name` · `string`
Human-readable display name shown in menus.

---

### `game` · `GAMES` constant
Pokémon-data game identifier. It drives the movedex and move pool selection, and is the default base data for `dex`. Must be one of the `GAMES` constants from `@spriteworld/data` (e.g. `GAMES.POKEMON_FIRE_RED`).

---

### `dex` · DexSpec (default `{}`: the plain data for `game`)
The world's dex sets which species exist, the Pokédex order, and the world's changes to species data, evolutions and level-up learnsets. It is plain data layered over the data package (data/docs/Dex.md has the full field reference). Each world keeps its dex in `worlds/<world>/pokedex.js`, and its `gameDef.js` sets `dex: pokedex`.

```js
// worlds/<world>/pokedex.js
export default {
  game:     GAMES.POKEMON_FIRE_RED,   // base data (defaults to the def's `game`)
  species:  'national',               // 'national' | 'game' | 'gen_N' | [min, max] | [ids or names]
  regional: ['pikachu', 'eevee'],     // Pokédex order: these first, then by national id
  pokemon: {                          // changes per species, keyed by name or national id
    EEVEE:    { evolutions: [{ method: 'LEVEL', value: 25, target: 'espeon' }] },          // replace
    ODDISH:   { evolutionsAdd: [{ method: 'ITEM', value: 'Sun Stone', target: 'bellossom' }] },
    KADABRA:  { evolutions: [{ method: 'LEVEL', value: 37, target: 'alakazam' }] },        // trade → level
    PIKACHU:  { types: ['ELECTRIC', 'STEEL'], baseStats: { attack: 70 }, abilities: ['LIGHTNING_ROD'] },
    MAGIKARP: { learnset: [[1, 'Splash'], [15, 'Tackle'], [20, 'Bubble']] },               // replace
    RATTATA:  { learnsetAdd: [[3, 'Bite']], learnsetRemove: ['Tail Whip'] },
    10001:    { copyOf: 'pikachu', name: 'voltmouse', displayName: 'Voltmouse', types: ['ELECTRIC', 'DARK'] },
  },
};
```

Mistakes (an unknown species, move, evolution target or method) throw when the dex is first built.

`src/data/dex.js` provides access to the dex:

| Function | |
|---|---|
| `getDex(def?)` | The world's Dex (cached). It is `Pokedex`-compatible (`pokedex`, `getPokemonById`) and adds `list()`, `has()`, `regionalIds()`, `getEvolutions()`, `getPreEvolutions()`, `getLevelUpLearnset()` and `battleSpecies()`. |
| `dexSpec(def?)` | The spec, with `game` filled in. Pass it as `dex` to data's `buildStoredMon` / `resolveSpecies`. |
| `gameRules(def?)` | `{gen, features, dex}`: the world's generation object for data lookups that should follow the world |
| `evolutionLabel(evo)` | Menu label for an evolution (`'Lv.16'`, `'Moon Stone'`, `'Trade'`) |

What follows the dex:

- **Battles:** `toBattleConfig` sends `dex`. Battle species data, moves learned on level-up and the evolutions offered after battle all use it.
- **Building Pokémon:** wild encounters (`encounter.js`, `overworld_encounter.js`), trainers (Tiled and script), gifts (`give_pokemon`) and the party store build Pokémon from the world's species and learnsets.
- **Rare Candy:** the evolution and the new moves come from the dex.
- **Menus:** the Pokédex list (regional Pokédex, or every species with the `national_dex` flag), the Pokédex detail's EVOLUTIONS tab, names and stats.

`availablePokemon` still narrows the wild and random pools within the dex's species.

---

### `overworldScene` · `string`
Phaser scene key launched when no saved game is present.

---

### `startScene` · `string`, `startTile` · `{ x, y, charLayer }`
Where a new game starts: the scene key and the player's tile (kanto: `KantoHeroHouseF2`, `{ x: 2, y: 6, charLayer: 'ground' }`). A new game's `startScene` also picks the world to load (see [worlds.md](worlds.md)).

---

### `defaultHealLocation` · `{ map, x, y, charLayer }`
Where a white-out (and `teleport_to_pokecenter`, and `escape_rope` with no outdoor location) sends the player before the save has a heal location of its own. Like FRLG's respawn at home: kanto uses `{ map: 'KantoHeroHouseF1', x: 8, y: 6, charLayer: 'ground' }`, the tile in front of Mom. Unset, the engine falls back to a fixed KantoWorld tile.

---

### `availablePokemon` · `'gen_1' | 'gen_2' | 'gen_3' | [min, max] | number[]`
Species pool used for wild encounters and random learnset fallbacks.

| Value | Included species |
|---|---|
| `'gen_1'` | nat_dex_id 1–151 |
| `'gen_2'` | nat_dex_id 152–251 |
| `'gen_3'` | nat_dex_id 252–386 |
| `[min, max]` | Inclusive nat_dex_id range |
| `number[]` | Explicit nat_dex_id list |

---

### `expRateMultiplier` · `number` (default `1.0`)
Multiplier applied to all experience gains.  `2.0` = double XP, `0.5` = half XP.

---

### `deferEvolution` · `boolean` (default `true`)
Controls when level-up evolution plays during a battle.

| Value | Behaviour |
|---|---|
| `true` | Evolution is held until the battle ends, then plays before returning to the overworld. |
| `false` | Evolution interrupts combat immediately after the Pokémon levels up (authentic Gen 3 behaviour). |

> **Note:** Item-triggered evolutions (Rare Candy, Evolution Stones) are always deferred to the end of battle regardless of this setting.

---

### `gameMode` · `'vanilla' | 'nuzlocke'` (default `'vanilla'`)
Top-level ruleset switch.

| Value | Description |
|---|---|
| `'vanilla'` | Standard rules, no restrictions. |
| `'nuzlocke'` | Only the first Pokémon caught per encounter zone may be kept. Subsequent Pokéball throws in an already-caught zone are blocked with a message. First-catch flags are stored in `gameFlags` as `nuzlocke_caught_<tableId>_<section>` (section `grass` by default). |

---

### `learnsets` · `'vanilla' | 'random' | '4random'` (default `'vanilla'`)
Move source for wild Pokémon and trainer Pokémon with no explicit moveset defined.

| Value | Description |
|---|---|
| `'vanilla'` | The last four moves learned by its level from the game's decomp level-up learnset (pokered for Gen 1, pokecrystal for Gen 2, pokeemerald for Gen 3; data `buildMovesFromLevelUp`). |
| `'random'` | Random moves from the full FRLG move pool, as many as the vanilla learnset gives at that level (at least 1); at least one damaging move. |
| `'4random'` | Always 4 random moves from the full FRLG move pool; at least one damaging move. |

---

### `encounterTables` · `'vanilla' | 'random'` (default `'vanilla'`)
Source for wild encounter tables.

| Value | Description |
|---|---|
| `'vanilla'` | Weighted table embedded in the Tiled map's `encounter-table` property. |
| `'random'` | Seeded-random table generated from the `availablePokemon` pool; the same map seed always produces the same encounters. |

---

### `starterMon` · `number[]` (default `[1, 7, 4]`)
Ordered list of nat_dex_ids offered as starter Pokémon (e.g. in Oak's lab). Index 1/2/3 maps to pokeball1/2/3. Referenced via the `give_starter` script command.

---

### `startPcItems` · `{ id, qty }[]` (default `[{ id: 'potion', qty: 1 }]`)
Items already in the PC's item storage (the bedroom PC, or {PLAYER}'s PC at a Pokémon Center) when a new game starts. `id` is an item id from `ITEM_IDS` (e.g. `'potion'`), or a display name or world item the world's `items.js` resolves; `qty` defaults to 1. Unknown ids are skipped with a warning; the PC holds 30 different items, 999 of each. `[]` starts the PC empty. FRLG's `gNewGamePCItems` is one Potion. Only new games read it: an existing save keeps its PC.

```js
startPcItems: [{ id: 'potion', qty: 1 }, { id: 'escape_rope', qty: 2 }],
```

---

### `prizeMoneyMultiplier` · `number` (default `1.0`)
Multiplier applied to trainer prize money. Final payout is `highestTeamLevel × 50 × prizeMoneyMultiplier`.

---

### `entranceRandomizer` · `'vanilla' | 'random'` (default `'vanilla'`)
Warp destination shuffling.

| Value | Description |
|---|---|
| `'vanilla'` | Warps go to their authored destinations. |
| `'random'` | Warp destinations are shuffled using a seeded RNG (deterministic per save). Multi-tile warps (e.g. doorways) are shuffled as a group so all tiles lead to the same destination. |

---

### `owEncounters` · `boolean` (default `true`)
When enabled, visible overworld Pokémon are spawned on encounter-zone tiles at map load. Individual maps can still opt out via `map-settings['ow-encounters'] = false`.

---

### `infiniteTMs` · `boolean` (default `false`)
When `true`, teaching a TM does not consume it from the bag (Gen 5+ behaviour). When `false`, TMs are single-use (Gen 1–4 behaviour).

---

### `battleFeatures` · `object`
Battle rules changed without changing the generation (battle `docs/BattleFeatures.md`); each world lists every key with a comment. A key left out follows the generation. `setGameDef` merges it key by key.

`battleFeatures.catchExp` (default `false`): when `true`, catching a wild Pokémon awards experience as if it had been defeated (Gen 6+ behaviour). It replaces the old top-level `catchingGivesExp`; a save that still has `catchingGivesExp` is moved into `battleFeatures.catchExp` when loaded.

`battleFeatures.canTrainerMonBeShiny` (default `false`): when `true`, trainer Pokémon (map trainers and `start_battle type: trainer`) can be shiny at the normal odds. Off, they never are, as in the games. A team entry with `shiny: true` is shiny either way.

---

### `maxIvs` · `boolean` (default `false`)
When `true`, every newly generated Pokémon is rolled with 31 across all IV slots. Does not retroactively update mons already in the save.

---

### `impassibleSpinners` · `boolean` (default `false`)
When `false` (classic Gen 1–5 behaviour), spinner trainers (`movement-behavior: spinner`) only see in their current facing direction — players can time their movement to slip past while the trainer is turned away.

When `true`, spinner trainers cast line-of-sight in all four cardinal directions simultaneously, so they're impossible to sneak past regardless of which way the sprite is currently rotated. Useful for ROM-hack-style difficulty mods. Static (non-spinning) trainers are unaffected by this flag — they always use single-direction sight.

For one-off escalation, individual trainers can also be flagged `impassible: true` directly in Tiled, which has the same effect (omnidirectional sight) for that specific trainer regardless of this gameDef flag — useful for key fight encounters that should never be skippable.

---

### `badgeFlags` · `string[]`
The world's badge flags in badge order (kanto: `has_boulderbadge` … `has_earthbadge`). `ownedBadges()` in `src/battle/toBattleConfig.js` sends the set ones to battle as badge numbers 1–8 (badge stat boosts, obedience; see [BattleWiring.md](BattleWiring.md)).

---

### `maxMoney` · `number` (default `999_999`)
Money cap; `game/ADD_MONEY` clamps to it.

---

### `maxLevel` · `number` (default `100`)
Level cap for Rare Candy, EXP and the summary's EXP display.

---

### `quests` · `boolean` (default `true`)
The quest system ([Quests.md](Quests.md)). When `false`, only `story` quests run, and silently: the story's scripts
still move them on, but there is no banner, no QUEST LOG and no quest rows on the pause screen. Every other quest
stays unstarted (its commands do nothing; `if_quest` and `quest:<id>` see `none`). The pause screen still shows the
route's POKéMON. The new-game wizard's **Quests** row sets it; `questsEnabled(def?)` reads it, and scripts can read
the derived flag `quests_enabled`.

---

### `playerSprites` · `{ [spriteKey]: { label, gender } }`
The player characters offered in Options → Character, in cycle order (kanto: Red, Leaf, Brendan, May). `gender` (`'male'` / `'female'`) is the derived `player_gender` script flag; a sprite not listed counts as male.
