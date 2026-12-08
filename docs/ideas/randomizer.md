# Randomizer Mode

A randomizer replaces the known, hand-crafted game world with a deterministically-seeded alternative. Players share a seed string to compare runs, race against each other, or attempt self-imposed challenge rules. Every element of Spriteworld that can vary — which wild Pokémon you find, what items are in item balls, how gym leaders are built — becomes a variable driven by a single master seed.

This document covers every randomizable system, its current state, the design target, and a concrete implementation plan.

> **Status (2026-12-07):** partly implemented; this page is the plan for the rest. Built: the master seed
> (`store.state.game.seed`, `src/store/modules/game.js`), seeded random encounter tables (`encounterTables: 'random'`
> in `src/objects/interactables/encounter.js`), random learnsets (`learnsets: 'random'` / `'4random'`, data `buildMon`
> `movesMode`), the entrance randomizer (`entranceRandomizer: 'random'`, `src/objects/interactables/warp.js`), the
> `src/data/gameDefs/randomizer.js` preset and the new-game preset picker (`src/scenes/misc/TitleScreen.js`). Hidden
> items now exist (an item ball with `hidden: true`, `src/objects/items/Pokeball.js`), but there is no Itemfinder
> detector. Not built: trainer, gym leader, item ball, gift and starter randomization, seed entry, and the
> `src/utilities/randomizer/` module. See [gameDef.md](../gameDef.md) and [gen3-requirements.md](../gen3-requirements.md) §13.

---

## Master Seed Architecture

All randomization derives from a single **master seed** integer stored in `store.state.game.seed`. Sub-seeds for individual systems are derived by combining the master seed with a stable domain string, preventing two systems from accidentally using the same RNG sequence.

```js
// gameDef.js already has this:
export function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// Derive a per-domain sub-seed:
function domainSeed(masterSeed, domain) {
  return (masterSeed ^ hashStr(domain)) >>> 0;
}

// Example domains:
// 'encounters:ROUTE_1'      → encounter table for Route 1
// 'trainer:VFRick'          → trainer team for Rick in Viridian Forest
// 'itemball:PotionViridian' → item in the Viridian item ball
// 'starters'                → which 3 starters are offered
// 'learnset:pikachu:12'     → Pikachu's learnset at level 12
```

The master seed is set on new game creation and persisted in `sw_game`. The player can see it on the save file screen and share it verbatim.

**Seed entry UI:** An input field on the new-game screen. Blank = random seed (crypto.randomUUID hashed to uint32). A valid seed string produces a byte-for-byte identical world.

---

## 1. Wild Pokémon Encounters

### Current State

`encounter.js` already supports `def.encounterTables === 'random'`. When active, it:
- Seeds the RNG from `(store.state.game.seed + hashStr(tableId)) >>> 0`
- Shuffles `availablePokemon` and picks the top 5 species
- Assigns random levels in `[WILD_LEVEL_MIN, WILD_LEVEL_MAX]` (currently 3–8)

### Gaps to Fill

**Level scaling:** The hardcoded 3–8 range ignores the map's intended level curve. Route 1 and Victory Road should not have the same range. The vanilla encounter table entries carry `level-range-min` / `level-range-max` — in random mode these should still be respected as the level envelope.

**Species pool quality:** Vanilla random mode shuffles from `availablePokemon` completely flat. Several refinements make runs feel more balanced:

| Mode | Species Pool |
|------|-------------|
| `full_random` | Any species from `availablePokemon` with equal weight |
| `bst_matched` | Species within ±15% BST of the vanilla occupant |
| `type_themed` | Keep the vanilla zone's dominant type(s) |
| `regional` | Only species native to the selected generation range |

**Table size:** Random mode currently picks 5 species per table. A real encounter table has 6–12 entries with different rarities. The randomizer should build a weighted pool of 8 species, assigning rarities so common slots (50%) outnumber rare slots (5%).

### Proposed `encounterTables` Option Values

```js
// gameDef property
encounterTables: 'vanilla'        // use Tiled map data as-is
encounterTables: 'random'         // full random from availablePokemon pool  (exists)
encounterTables: 'bst_matched'    // replace each species with a BST-matched alternative
encounterTables: 'type_themed'    // replace within same type(s)
```

### Implementation: `buildRandomEncounterTable(tableId, vanillaEntries, def, masterSeed)`

```js
// character/src/utilities/randomizer/encounters.js

export function buildRandomEncounterTable(tableId, vanillaEntries, def, masterSeed) {
  const rng = seededRng(domainSeed(masterSeed, `encounters:${tableId}`));
  const pool = filterByAvailablePokemon(ALL_SPECIES, def.availablePokemon);

  const slots = vanillaEntries.length || 8;
  const rarities = buildRarityDistribution(slots, rng);   // [50, 25, 15, 5, 5, ...]

  return rarities.map((rarity, i) => {
    const vanilla = vanillaEntries[i];
    const species = pickSpecies(pool, vanilla, def.encounterTables, rng);
    return {
      nat_dex_id: species.nat_dex_id,
      level_min: vanilla?.level_min ?? 3,
      level_max: vanilla?.level_max ?? 8,
      rarity,
    };
  });
}
```

`encounter.js` already calls this path for `encounterTables === 'random'`; the new logic is a drop-in replacement.

---

## 2. Trainer Teams

### Current State

Trainer teams are **hardcoded in Tiled map JSON**. Each NPC object with `type: trainer` has a `trainer-pokemon` property listing species and levels directly. There is no runtime override mechanism.

### Design

A **trainer team override table** is computed once at game start from the master seed and stored in Vuex (`game/trainerOverrides`). When a trainer NPC loads its team, it checks this table by trainer object name before falling back to the Tiled-defined team.

```js
// store.state.game.trainerOverrides:
{
  'VFRick': [
    { nat_dex_id: 92, level: 6 },   // Gastly instead of Weedle
    { nat_dex_id: 41, level: 6 },   // Zubat instead of Caterpie
  ],
  'PWBrock': [
    { nat_dex_id: 74, level: 12 },
    { nat_dex_id: 95, level: 14 },
  ],
  // ...
}
```

### Team Generation Rules

**Level retention:** Always keep the vanilla trainer's level spread. A Bug Catcher with levels 6/6 stays at levels 6/6; only species change.

**Species selection modes:**

| `trainerTeams` value | Behavior |
|---------------------|---------|
| `vanilla` | Tiled JSON as-is |
| `random` | Any species from pool, flat random |
| `bst_matched` | Each slot replaced with species within ±20% BST |
| `type_kept` | Trainer retains their original type theme (gym trainers only) |

**Gym trainer cohesion:** All trainers on a gym's map share the gym leader's type theme when `trainerTeams: 'type_kept'`. Gym trainers in Brock's gym always use Rock/Ground types regardless of which specific species are assigned.

**Move generation:** Pass `movesMode: def.learnsets` to `buildMon()` — either `'learnset'` (use real learnset for assigned species) or `'random'` (random moves from the game's move pool). Learnset mode produces more thematic, competent trainers; random mode is chaotic.

**Held items:** When `trainerHeldItems: true`, each Pokémon on a trainer's team has a 30% chance to receive a randomly selected held item. Tier-gated: early routes get berries and basic held items; post-game trainers can get Leftovers, Choice items, etc.

### Implementation: `buildTrainerOverrideTable(allTrainers, def, masterSeed)`

```js
// character/src/utilities/randomizer/trainers.js

export function buildTrainerOverrideTable(allTrainers, def, masterSeed) {
  const overrides = {};
  for (const trainer of allTrainers) {
    const rng = seededRng(domainSeed(masterSeed, `trainer:${trainer.name}`));
    overrides[trainer.name] = trainer.pokemon.map(slot => {
      const species = pickTrainerSpecies(slot, def, rng);
      return {
        nat_dex_id: species.nat_dex_id,
        level: slot.level,
        heldItem: def.trainerHeldItems ? maybePickHeldItem(slot.level, rng) : undefined,
      };
    });
  }
  return overrides;
}
```

`allTrainers` is built by scanning the MAP_REGISTRY at game start — each registered map's JSON is walked for `type: trainer` objects. This only needs to happen once and costs no runtime per-encounter.

---

## 3. Gym Leader Teams

Gym leaders are a special case of trainers. They have higher levels, defined type themes, and signature Pokémon. Randomization here needs more care than route trainers.

### Mode: `gymLeaders: 'random_themed'`

Each gym leader keeps their **type specialization** but all species within that type are eligible. Brock still uses Rock types, but instead of Geodude/Onix he might have Kabuto/Omanyte/Rhyhorn.

```js
// character/src/utilities/randomizer/gymLeaders.js

const GYM_TYPE_THEMES = {
  Brock:   ['rock', 'ground'],
  Misty:   ['water'],
  Surge:   ['electric'],
  Erika:   ['grass'],
  Koga:    ['poison'],
  Sabrina: ['psychic'],
  Blaine:  ['fire'],
  Giovanni: ['ground', 'poison'],
};

export function randomizeGymLeaderTeam(leaderName, teamSize, levelCap, def, masterSeed) {
  const rng = seededRng(domainSeed(masterSeed, `gymleader:${leaderName}`));
  const types = GYM_TYPE_THEMES[leaderName] ?? [];
  const pool = getSpeciesByTypes(def.availablePokemon, types);

  return Array.from({ length: teamSize }, (_, i) => {
    const species = pickWeightedByBst(pool, rng);
    const level = Math.round(levelCap * (0.85 + rng() * 0.15));   // ±15% of cap
    return buildMon(species.nat_dex_id, level, { rng, movesMode: def.learnsets });
  });
}
```

### Mode: `gymLeaders: 'fully_random'`

Type themes are discarded. Gym 1 might be pure Psychic types, Gym 8 might be a Bug specialist. Level caps remain correct.

### Mode: `gymLeaders: 'scaled'` (non-random)

Preserves all vanilla species but scales levels to match the player's current party average. Useful as a difficulty modifier independent of randomization.

### Ace Pokémon

Each gym leader's final Pokémon (their "ace") is selected from the top BST quartile of eligible species and always gets a held item (Lum Berry, Sitrus Berry, or Oran Berry depending on leader level).

---

## 4. Item Balls

### Current State

Each item ball on the map has a hardcoded `item` property in the Tiled JSON (e.g. `"item": "potion"`). There is no runtime override mechanism.

### Design

Identical pattern to trainer overrides: build an **item override table** at game start, keyed by the Tiled object's `name` (which is already used as the uniqueness key for `overworld.collectedItems`).

```js
// store.state.game.itemBallOverrides:
{
  'PotionViridian':    { name: 'TM24',         qty: 1 },
  'TM24MtMoon':        { name: 'Ultra Ball',    qty: 3 },
  'ReviveCerulean':    { name: 'Rare Candy',    qty: 1 },
  // ...
}
```

### Item Pool

Items are drawn from a **tiered pool** — not all items are equally likely, and the tier scales with map progression.

**Tier 1 — Early Game (Routes 1–10, first 2 gyms)**
| Item | Weight |
|------|--------|
| Potion | 20 |
| Super Potion | 10 |
| Antidote | 8 |
| Poké Ball | 15 |
| Great Ball | 5 |
| Ether | 6 |
| TM (random, power ≤ 60) | 8 |
| Rare Candy | 2 |
| Money (₱200–₱500) | 10 |

**Tier 2 — Mid Game (Routes 11–20, gyms 3–6)**
| Item | Weight |
|------|--------|
| Super Potion | 12 |
| Hyper Potion | 8 |
| Revive | 10 |
| Great Ball | 15 |
| Ultra Ball | 5 |
| Ether | 8 |
| TM (any power) | 12 |
| Rare Candy | 4 |
| Held Item (berry, scope lens) | 6 |
| Money (₱500–₱2000) | 10 |

**Tier 3 — Late Game (Routes 21+, gyms 7–8, Victory Road)**
| Item | Weight |
|------|--------|
| Hyper Potion | 10 |
| Max Potion / Full Restore | 6 |
| Max Revive | 8 |
| Ultra Ball | 15 |
| TM (high power) | 12 |
| Rare Candy | 6 |
| Held Item (Leftovers, Choice items) | 8 |
| Evolution Stone | 5 |
| Money (₱2000–₱5000) | 10 |

Map tier is determined by a per-map `progressionTier` value — a new field on each map scene (defaulting to tier 1 if unset).

### Progression Items in the Pool (Key Items, Badges, Gated Tools)

The randomizer should be able to shuffle **progression-gating items** into the item-ball pool, not just consumables. This turns the world into a hunt: the Bicycle might be behind an item ball on Route 3, the Silph Scope might be hidden in Viridian Forest, and a badge might drop from a route item ball instead of its vanilla gym.

Target categories to include when the appropriate option is enabled:

| Category | Examples | Shuffle Flag |
|----------|----------|--------------|
| HMs | Cut, Fly, Surf, Strength, Flash, Waterfall | `shuffleHMs: true` |
| Key items | Bicycle, Itemfinder, Poké Flute, Old/Good/Super Rod, Card Key, Silph Scope, S.S. Ticket, Lift Key, Secret Key | `shuffleKeyItems: true` |
| Badges | Boulder, Cascade, Thunder, Rainbow, Soul, Marsh, Volcano, Earth | `shuffleBadges: true` |
| TMs (specific) | TM cases normally only awarded by NPCs or post-battle | `shuffleTMs: true` (extends Tier TM weight to cover *all* TMs, including story-gated ones) |
| Evolution items | Moon Stone, Fire/Water/Thunder/Leaf Stone, Link Cable substitute, Dragon Scale, etc. | `shuffleEvolutionItems: true` |

These items are drawn from a **separate "progression pool"** that's distributed across the tier tables with a configurable number of slots (e.g. 24 item balls across the map are randomly elevated to "progression slots" holding one key item each). Remaining slots still draw from the tiered consumable pool above.

#### Logic Constraints

Shuffling progression items introduces routing problems. The generator must guarantee a beatable layout:

- **Reachability graph:** Each progression item is placed only in a location the player can reach *without* that item. Surf cannot be placed on an island that requires Surf.
- **Badge placement:** Badges only drop from locations that require defeating the appropriate number of trainers / completing a gate puzzle, not from random early-route item balls — unless `badgeFreePlacement: true` is also set (true chaos mode).
- **Dependency chain solve:** After placement, the generator walks the reachability graph from the starting area and verifies every location can eventually be reached. If not, it re-rolls the placement with the same sub-seed offset incremented (`itemball:placement:1`, `itemball:placement:2`, …) until a valid layout is found.
- **Soft locks:** Items that *can* be missed (dropped behind a one-way ledge, locked in a building that requires a key item you later sell) must be tracked so the player has an escape hatch (Poké Center NPC that restores missed progression items, debug option to grant missing keys).

This logic layer is significant work — ship the simpler modes first (`shuffleTMs`, `shuffleEvolutionItems`) and add HM/key-item/badge shuffling behind a flag once the reachability solver is in place.

### Implementation

```js
// character/src/utilities/randomizer/itemBalls.js

export function buildItemBallOverrideTable(allItemBalls, def, masterSeed) {
  const overrides = {};
  for (const ball of allItemBalls) {
    const rng = seededRng(domainSeed(masterSeed, `itemball:${ball.name}`));
    const tier = ball.mapTier ?? 1;
    overrides[ball.name] = pickFromTieredPool(tier, rng);
  }
  return overrides;
}
```

The `item.js` interactable already checks object `name` for deduplication — add a single line to check `store.state.game.itemBallOverrides[this.objectName]` before using the Tiled-defined item.

---

## 5. Hidden Items

### Current State

Hidden items do not exist in Spriteworld. They would be invisible item objects found by walking over specific tiles or using an Itemfinder.

### Design

Hidden items are a separate category from item balls — no visual indicator, discovered by exploration or Itemfinder proximity buzz. They are ideal for rare items and large money pickups in the randomizer since they reward thorough play.

**Tiled definition:** A new `type: hidden_item` on the interactions layer. Same fields as `item` but no visible sprite spawned.

```json
{
  "type": "hidden_item",
  "name": "HiddenRoute3A",
  "x": 256, "y": 512,
  "properties": [
    { "name": "item", "value": "Max Ether" },
    { "name": "itemfinder_required", "value": true }
  ]
}
```

**Itemfinder:** A key item (already supported by the bag system). When held, emits a proximity buzz (screen flash + SFX) when within 3 tiles of an uncollected hidden item.

**Randomizer integration:** Hidden items join the same `itemBallOverrides` table — their `name` is used as the key. The tier may be bumped one level higher since they're harder to find.

---

## 6. Trainer Gift Pokémon

Some NPCs give the player a Pokémon via dialogue (`give_pokemon` script command). Examples: Eevee from Bill, Lapras from Silph Co., Magikarp vendor.

### Randomization

Gifts are randomized via a `pokemonGiftOverrides` table in Vuex, keyed by the NPC's object `name` or a stable gift ID defined in the script.

```js
// store.state.game.pokemonGiftOverrides:
{
  'BillEevee':     { nat_dex_id: 54,  level: 25 },  // Psyduck instead of Eevee
  'SilphLapras':   { nat_dex_id: 143, level: 30 },  // Snorlax
  'MagikarpVendor':{ nat_dex_id: 129, level: 5  },  // Magikarp stays (it's a vendor)
}
```

**Rules:**
- Level is always preserved from the vanilla gift
- Species is drawn from the BST-matched pool relative to the vanilla gift's BST
- Legendary gifts (`nat_dex_id >= 144` for Gen 1) are only replaced with other legendaries unless `legendariesInPool: true`
- Vendor gifts (sold for money) are never randomized — the vendor's asking price still makes sense

**Script integration:** `give_pokemon` already dispatches `party/ADD_POKEMON`. The script runner command checks `pokemonGiftOverrides[cmd.giftId]` before using `cmd.species`.

```js
// scriptrunner/commands/pokemon.js — modified give_pokemon
give_pokemon(runner, cmd) {
  const override = cmd.giftId && store.state.game.pokemonGiftOverrides?.[cmd.giftId];
  const natDexId = override?.nat_dex_id ?? resolveSpeciesId(cmd.species);
  const level = override?.level ?? cmd.level ?? 5;
  store.commit('party/ADD_POKEMON', { natDexId, level, nickname: cmd.nickname });
  runner._step();
}
```

Scripts that award gifts gain a `gift_id` field:
```json
{ "cmd": "give_pokemon", "species": "eevee", "level": 25, "gift_id": "BillEevee" }
```

---

## 7. Starters

### Current State

`gameDef.starterMon` is an array of three `nat_dex_id` values. The starter selection screen shows these three choices. Already supported in `gameDefs/randomizer.js`.

### Randomization

```js
// character/src/utilities/randomizer/starters.js

export function randomizeStarters(def, masterSeed) {
  const rng = seededRng(domainSeed(masterSeed, 'starters'));
  const pool = filterByAvailablePokemon(ALL_SPECIES, def.availablePokemon)
    .filter(s => !isLegendary(s));   // no legendary starters by default

  // Pick 3 distinct species, distributed across BST tiers
  const low  = pool.filter(s => bst(s) < 380);
  const mid  = pool.filter(s => bst(s) >= 380 && bst(s) < 480);
  const high = pool.filter(s => bst(s) >= 480);

  return [
    pickRandom(low.length  ? low  : pool, rng),
    pickRandom(mid.length  ? mid  : pool, rng),
    pickRandom(high.length ? high : pool, rng),
  ].map(s => s.nat_dex_id);
}
```

The three starters are intentionally spread across BST tiers so players have a balanced choice. When `def.balancedStarters: false`, three completely random species are picked.

---

## 8. Learnsets

### Current State

`buildMon()` accepts `movesMode: 'learnset'` (4 most recently learned moves at that level) or `movesMode: 'random'` (4 random moves from the game's full move pool). Both already work.

### Randomization Modes

**`learnsets: 'vanilla'`** — Species always learn their canonical moves. Most accessible.

**`learnsets: 'random'`** — Each species gets 4 random moves. Already implemented; can produce OP or completely useless sets.

**`learnsets: 'themed'`** (new) — Moves are random but weighted toward the species' types. A Fire-type gets more Fire/Normal moves than Water moves. Implemented by filtering the move pool by type before picking.

**`learnsets: 'shuffled'`** (new) — Move assignments are globally shuffled: every move a species learns at a given level is replaced with a different move at the same level. Pikachu might learn Flamethrower at level 18 instead of Thunder Wave. Type weighting optional. Preserves learnset structure (species still learn the same *number* of moves at the same levels).

---

## 9. Type Randomization (Advanced)

**`typeRandomizer: 'none'`** — All Pokémon keep their canonical types. Default.

**`typeRandomizer: 'uniform'`** — Each species is assigned 1–2 random types from the full type list, seeded per species. Pikachu might become Dark/Ice. Types are consistent across all encounters of the same species.

**`typeRandomizer: 'theme_preserved'`** — Monotype species stay monotype; dual-type species stay dual-type. Original type assignment is shuffled so Pikachu might become whatever type another species originally had.

Type randomization affects type effectiveness, STAB bonuses, and trainer type-theming logic (gym leaders would need their themed species to be selected before type theming is applied, or type theming is disabled when types are random).

---

## 10. Badges

Gym badges are already game flags (`badge_boulderBadge`, `badge_cascadeBadge`, etc.). In a standard randomizer run, badges are earned in the same order (Brock → Misty → …) regardless of what species the gym leaders use — only the teams change.

### Badge Lock Mode

`badgeRequirements: true` gates HM usage behind specific badge ownership rather than gym order. This is vanilla behavior but important to document explicitly: in a randomized run, if gym 4's badge is required to use Surf, and that gym is now Koga instead of Erika, the logical flow is unchanged — you still need to beat gym 4.

### Badge Shuffle Mode (Advanced)

`badgeShuffle: true` shuffles *which gym* awards *which badge*. The Boulder Badge might come from Misty and the Cascade Badge from Brock. Badge requirements for HMs remain tied to badge identity, not gym number. This creates complex routing: the player must figure out which gym awards the badge needed for a specific HM before they can progress.

This is similar to AP badge distribution but single-player. Implementation: a `badgeGymMapping` table computed from the seed assigns badge → gym. The gym leader's post-battle script grants the mapped badge rather than the default one.

---

## 11. Pokémon Movesets on Evolution

When a vanilla Caterpie evolves to Butterfree, it learns its Butterfree learnset moves. In a randomized learnset run, the evolved form's moves should be drawn from the same randomized pool as if built at that level from scratch.

`buildMon()` already handles this via `movesMode` — the evolution system calls it after evolution. No additional work needed if the gameDef `learnsets` value is threaded through to the evolution handler.

---

## 12. Shiny Rate Modifier

Not strictly randomizer, but commonly paired:

```js
// gameDef property
shinyRate: 1/8192,    // vanilla (default)
shinyRate: 1/512,     // boosted (popular for randomizers)
shinyRate: 1/100,     // very high
shinyRate: 1,         // full odds (everyone is shiny)
```

`buildMon()` already uses `rng()` to determine shininess — passing `shinyRate` through `overrides` makes this trivial.

---

## Randomizer Presets

Presets are named gameDef configurations in `gameDefs/`. Players select one on the new-game screen.

### `vanilla+`

Minimal changes. Same species, same gyms, same story. Only starters and item balls are randomized.

```js
{
  id: 'vanilla_plus',
  name: 'Vanilla+',
  starterMon: randomizeStarters(def, seed),
  encounterTables: 'vanilla',
  trainerTeams: 'vanilla',
  gymLeaders: 'vanilla',
  itemBalls: 'random',
  learnsets: 'vanilla',
  shinyRate: 1/8192,
}
```

### `standard` (recommended)

The classic randomizer experience. Wild Pokémon, trainers, items, and starters are all randomized. Learnsets stay vanilla so species are still recognizable.

```js
{
  id: 'standard',
  name: 'Standard Randomizer',
  encounterTables: 'bst_matched',
  trainerTeams: 'bst_matched',
  gymLeaders: 'random_themed',
  itemBalls: 'random',
  pokemonGifts: 'bst_matched',
  learnsets: 'vanilla',
  shinyRate: 1/8192,
}
```

### `chaos`

Everything randomized. Learnsets are random, types may be shuffled, trainer teams are fully flat-random. Balanced play is not guaranteed.

```js
{
  id: 'chaos',
  name: 'Chaos Mode',
  encounterTables: 'random',
  trainerTeams: 'random',
  gymLeaders: 'fully_random',
  itemBalls: 'random',
  pokemonGifts: 'random',
  learnsets: 'random',
  typeRandomizer: 'uniform',
  shinyRate: 1/512,
}
```

### `nuzlocke`

Standard rules with Nuzlocke constraint layered on. Already partially supported via `gameMode: 'nuzlocke'` (records first catch per zone). The randomizer preset can combine:

```js
{
  id: 'nuzlocke_randomizer',
  name: 'Nuzlocke Randomizer',
  gameMode: 'nuzlocke',
  encounterTables: 'bst_matched',
  trainerTeams: 'bst_matched',
  gymLeaders: 'random_themed',
  itemBalls: 'random',
  learnsets: 'vanilla',
  expRateMultiplier: 1.2,   // slight buff to compensate for lost team members
}
```

---

## New `gameDef` Properties Required

```js
// All new properties with their defaults:
{
  // Existing:
  encounterTables: 'vanilla',      // vanilla | random | bst_matched | type_themed
  learnsets: 'vanilla',            // vanilla | random | themed | shuffled
  starterMon: [1, 4, 7],

  // New:
  trainerTeams: 'vanilla',         // vanilla | random | bst_matched | type_kept
  gymLeaders: 'vanilla',           // vanilla | random_themed | fully_random | scaled
  itemBalls: 'vanilla',            // vanilla | random (use tiered pool)
  pokemonGifts: 'vanilla',         // vanilla | random | bst_matched
  trainerHeldItems: false,         // add held items to trainer Pokémon
  badgeShuffle: false,             // shuffle which gym awards which badge
  badgeRequirements: true,         // gate HM use on badge ownership
  typeRandomizer: 'none',          // none | uniform | theme_preserved
  shinyRate: 1/8192,               // override shiny encounter rate
  balancedStarters: true,          // pick starters from tiered BST pools
  legendariesInPool: false,        // allow legendaries in wild/trainer pools
  hiddenItems: false,              // enable hidden item interactables

  // Progression-item shuffling (§4 — uses reachability solver):
  shuffleHMs:            false,    // HMs can appear in item balls
  shuffleKeyItems:       false,    // Bicycle, Silph Scope, rods, etc. in item balls
  shuffleBadges:         false,    // badges can drop from item balls, not only gyms
  shuffleTMs:            false,    // all TMs (including story-gated) in pool
  shuffleEvolutionItems: false,    // evolution stones in pool
  badgeFreePlacement:    false,    // badges may appear anywhere (disables gym-only constraint)
}
```

---

## Vuex State Changes

New fields in `store/modules/game.js`:

```js
// Added to state:
seed: null,                  // master seed (uint32)
trainerOverrides: {},        // { [trainerName]: MonConfig[] }
itemBallOverrides: {},       // { [objectName]: { name, qty } }
pokemonGiftOverrides: {},    // { [giftId]: { nat_dex_id, level } }
badgeGymMapping: {},         // { [badgeFlag]: gymLeaderName } (badge shuffle only)
```

All overrides are computed **once at new-game creation** by the randomizer service and stored in `sw_game` via `saveGame`. On load, they are restored from localStorage — the game world is identical on reload.

---

## New File: `character/src/utilities/randomizer/index.js`

Entry point that runs all randomizer computations at new-game time:

```js
export function buildRandomizerState(def, masterSeed) {
  const allMaps = scanMapRegistry();     // walk MAP_REGISTRY, extract trainers + item balls

  return {
    seed: masterSeed,
    trainerOverrides: def.trainerTeams !== 'vanilla'
      ? buildTrainerOverrideTable(allMaps.trainers, def, masterSeed)
      : {},
    itemBallOverrides: def.itemBalls !== 'vanilla'
      ? buildItemBallOverrideTable(allMaps.itemBalls, def, masterSeed)
      : {},
    pokemonGiftOverrides: def.pokemonGifts !== 'vanilla'
      ? buildGiftOverrideTable(allMaps.gifts, def, masterSeed)
      : {},
    badgeGymMapping: def.badgeShuffle
      ? buildBadgeGymMapping(def, masterSeed)
      : {},
  };
}
```

This runs synchronously during new-game setup (all operations are pure JS, no async needed). The result goes directly into Vuex and is persisted with the save file.

---

## UI — New Game Screen

The new-game screen needs:

1. **Preset selector** — dropdown of named presets (Vanilla, Vanilla+, Standard, Chaos, Nuzlocke Randomizer, Custom)
2. **Seed field** — shows generated seed; player can overwrite to reproduce a known run
3. **Advanced options** — collapsible panel for individual `gameDef` toggles (only shown in Custom preset)
4. **Spoiler toggle** — show/hide which species are available in starters before choosing

```
┌──────────────────────────────────────────────┐
│  New Game                                    │
│                                              │
│  Mode:    [Standard Randomizer ▾]            │
│  Seed:    [4829201847]  [🎲 Reroll]          │
│                                              │
│  ▸ Advanced Options                          │
│                                              │
│  [Start Game]                                │
└──────────────────────────────────────────────┘
```

---

## Implementation Roadmap

### Phase 1 — Foundation
1. Add new `gameDef` properties with defaults (no behavioral change yet)
2. Extend `sw_game` save format to persist `seed`, `trainerOverrides`, `itemBallOverrides`
3. Build `randomizer/index.js` with `buildRandomizerState()` shell
4. Wire `buildRandomizerState()` into new-game flow

### Phase 2 — Item Balls
5. Build `scanMapRegistry()` to collect all item ball object names + map tiers
6. Build `buildItemBallOverrideTable()` with tiered pool logic
7. Modify `item.js` interactable to consult `itemBallOverrides` before Tiled data
8. Test: start randomized game, verify item balls give expected random items

### Phase 3 — Wild Encounters
9. Enhance `encounter.js` random mode to respect vanilla level ranges
10. Implement `bst_matched` and `type_themed` encounter modes
11. Validate determinism: same seed → same encounter every time

### Phase 4 — Trainer Teams
12. Build `scanMapRegistry()` trainer extraction (extend from Phase 2)
13. Build `buildTrainerOverrideTable()` with BST matching
14. Modify `NPC.js` trainer loading to consult `trainerOverrides`
15. Add gym leader team override for named gym leader trainers

### Phase 5 — Pokémon Gifts and Starters
16. Add `gift_id` support to `give_pokemon` script command
17. Build `buildGiftOverrideTable()`
18. Modify `give_starter` to use `randomizeStarters()` output
19. Add `balancedStarters` BST distribution

### Phase 6 — UI + Presets
20. Build new-game screen with preset selector and seed field
21. Wire all presets into `gameDef` constructors
22. Add spoiler-free starter preview

### Phase 7 — Advanced Options
23. Badge shuffle mode + `buildBadgeGymMapping()`
24. Hidden item type + Itemfinder proximity detection
25. Type randomizer modes
26. Shiny rate modifier UI

---

## Open Questions

- **Scan timing:** `scanMapRegistry()` needs to read Tiled JSON files for all maps. Should this happen at build time (generate a static `trainer-manifest.json`) or runtime (fetch map JSON on game start)? Build-time is faster and avoids shipping extra fetch logic.
- **Evolution chain consistency:** If Caterpie is replaced with species X, should Metapod and Butterfree also be replaced by X's evolution chain, or are they independent encounters? Consistent chains feel better but require tracking family groups.
- **Trade evolutions:** Several species (Machamp, Gengar, etc.) evolve via trade — impossible in a single-player context. Should randomizer exclude them from pools, or add an item-based evolution alternative?
- **BST tiers for gym leaders:** Should level caps for gym leaders scale up if the randomized species are all high-BST? A gym 1 built entirely from 500+ BST Pokémon at level 12 would be unwinnable.
- **HM gate logic:** Currently `has_cut`, `has_surf`, etc. are flags granted by script. With badge shuffle, which badge unlocks Cut? Tie it to the Boulder Badge flag regardless of which gym awards it, or tie to specific badge number?
- **Seeded shiny RNG:** `buildMon()` already uses the passed-in `rng` for shiny determination. Ensuring the same encounter always produces the same shiny status requires passing the seeded RNG into every `buildMon()` call — wild encounters and trainer builds both already do this.
