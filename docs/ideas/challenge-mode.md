# Challenge Mode

Black 2 and White 2 introduced Challenge Mode — a harder difficulty locked behind the Key System, where gym leaders had more Pokémon, higher levels, wider coverage movesets, and held items. It was the first time a mainline game acknowledged that experienced players wanted a real fight.

> **Status (2026-12-07):** not implemented (no difficulty setting in any gameDef). The AI ladder below now lives in
> battle-pr: the `deviation` preset in `src/engine/ai/presets.js` (battle-pr [AI.md](../../../battle-pr/docs/AI.md)),
> with the same deviations per `use-ai` class. `trainer.js` resolves `use-ai` through `src/data/aiTypes.js` and passes
> it as `ai` to `trainerBattle()` in `src/battle/toBattleConfig.js`, which is where an override would go.
> `attackWithAI()` and the `*AI` classes were in the old battle engine.

Spriteworld can go further. Rather than a single hard mode, it can offer a **four-tier difficulty system** that scales every trainable variable: AI decision quality, level curves, team construction, held items, and move coverage. Each tier is a coherent, balanced experience — not just numbers turned up.

---

## The Four Tiers

| Tier | Name | Target Player | Gen 5 Equivalent |
|------|------|--------------|-----------------|
| 0 | **Assist** | First-time players, younger audiences | Assist Mode (BW2) |
| 1 | **Normal** | Standard experience | Default |
| 2 | **Hard** | Veterans who know the systems | — (no direct equivalent) |
| 3 | **Challenge** | Competitive players, challenge runners | Challenge Mode (BW2) |

Difficulty is selected at new game creation and stored in `gameDef.difficulty`. It cannot be changed mid-game — the game world is built around it from the start.

---

## What Changes Per Tier

### AI Decision Quality

The battle engine already has a full ladder of AI classes, keyed by the `randomDeviation` passed to `attackWithAI()`:

| AI Class | `randomDeviation` | Behavior |
|---------|-----------------|---------|
| `Gen1AI` | 0.5 + type bug | RBY-accurate: often picks wrong moves |
| `TrainerAI` | 0.3 | Standard: occasionally suboptimal |
| `GymLeaderAI` | 0.1 | Near-optimal, small unpredictability |
| `EliteFourAI` / `ChampionsAI` | 0.0 | Always picks best scoring move |

The `use-ai` Tiled property already controls which class is assigned per trainer. Challenge mode overrides this at battle config build time — the Tiled value becomes the *floor*, not the ceiling.

| Tier | Route Trainers | Gym Trainers | Gym Leaders | Elite Four / Champion |
|------|---------------|-------------|------------|----------------------|
| Assist | `gen_1` (50% random) | `trainer` | `trainer` | `gym_leader` |
| Normal | `trainer` (30%) | `trainer` | `gym_leader` | `elite_four` |
| Hard | `gym_leader` (10%) | `gym_leader` | `elite_four` | `champions` |
| Challenge | `elite_four` (0%) | `elite_four` | `champions` | `champions` |

**Implementation:** `_buildTrainerBattle()` in `trainer.js` currently passes `trainerClass` directly from Tiled. Add a `applyDifficultyAiOverride(tiledAi, trainerRole, difficulty)` step that clamps the resolved AI class upward (or downward for Assist):

```js
// character/src/utilities/difficulty.js

const AI_RANK = ['wild', 'gen_1', 'gen_2', 'gen_3', 'trainer', 'gym_leader', 'elite_four', 'champions'];

const DIFFICULTY_AI_FLOORS = {
  assist:    { default: 'gen_1',    gym_leader: 'trainer',   elite_four: 'gym_leader' },
  normal:    { default: 'trainer',  gym_leader: 'gym_leader', elite_four: 'elite_four' },
  hard:      { default: 'gym_leader', gym_leader: 'elite_four', elite_four: 'champions' },
  challenge: { default: 'elite_four', gym_leader: 'champions', elite_four: 'champions' },
};

export function applyDifficultyAiOverride(tiledAi, trainerRole, difficulty) {
  const floor = DIFFICULTY_AI_FLOORS[difficulty]?.[trainerRole]
             ?? DIFFICULTY_AI_FLOORS[difficulty]?.default
             ?? tiledAi;
  const tiledRank = AI_RANK.indexOf(tiledAi);
  const floorRank = AI_RANK.indexOf(floor);
  return AI_RANK[Math.max(tiledRank, floorRank)];
}
```

This means a trainer authored as `gym_leader` AI in Tiled will still get bumped to `champions` on Challenge, but a trainer authored as `gen_1` (for flavour accuracy) won't be demoted below the floor.

---

### Level Scaling

In BW2, Challenge Mode teams were hand-authored with specific higher-level compositions. For Spriteworld, a **percentage multiplier** scales all trainer Pokémon levels at battle config build time, then clamps to level 100.

| Tier | Level Multiplier |
|------|----------------|
| Assist | ×0.75 |
| Normal | ×1.00 |
| Hard | ×1.30 |
| Challenge | ×1.50 |

```js
// In trainer.js _buildTrainerBattle(), after parseTrainerTeam():
const levelMult = getDifficultyConfig(getGameDef().difficulty).levelMultiplier;
team.forEach(mon => {
  mon.level = Math.min(100, Math.round(mon.level * levelMult));
});
```

This also scales the prize money calculation naturally — `highestLevel * 50 * prizeMoneyMultiplier` already uses the final level.

**Wild Pokémon:** The same multiplier applies to wild encounter level ranges. In `encounter.js`, the rolled level is scaled before `buildMon()` is called. This keeps grinding viable on all difficulties without changing zone accessibility.

**Level curve sanity check:** A ×1.5 multiplier on Brock (Geodude Lv 12, Onix Lv 14) produces Lv 18 / Lv 21. The player's starter is level 5. This creates a steep wall unless the player has already trained. Challenge Mode is intentionally hard — players who select it understand this.

---

### Team Construction Quality

Beyond levels, Challenge Mode Pokémon should be *built better*: higher IVs, spread EVs, wider move coverage, and held items.

#### IVs

| Tier | All IVs |
|------|---------|
| Assist | 0–15 (random) |
| Normal | 0–31 (random, vanilla `buildMon` default) |
| Hard | 15–31 |
| Challenge | 31 (perfect) |

Pass as `ivs` override into `buildMon()`:

```js
const ivFloor = getDifficultyConfig(difficulty).ivFloor;  // 0, 0, 15, 31
const ivs = {
  hp: ivFloor + Math.floor(Math.random() * (31 - ivFloor + 1)),
  attack: ivFloor + ...,
  // etc.
};
```

For Challenge tier, simply pass `{ hp: 31, attack: 31, defense: 31, 'special-attack': 31, 'special-defense': 31, speed: 31 }`.

#### EVs

| Tier | EV Spread |
|------|----------|
| Assist | All zero |
| Normal | All zero |
| Hard | 85 EVs distributed across 2 relevant stats |
| Challenge | 252/252/6 competitive spread, stat-appropriate per species |

Hard and Challenge EVs are computed by a `buildCompetitiveEvs(species, role)` helper that assigns EVs based on the species' highest base stats. An Onix (high Defense, low everything else) gets 252 Def / 252 HP / 6 Atk. A Starmie (high Speed/SpAtk) gets 252 SpA / 252 Spe / 6 HP.

```js
// character/src/utilities/difficulty.js

export function buildCompetitiveEvs(speciesData, mode) {
  if (mode === 'normal' || mode === 'assist') return {};  // zeros
  const stats = speciesData.base_stats;
  const sorted = Object.entries(stats).sort(([, a], [, b]) => b - a);
  if (mode === 'hard') {
    // 85 in top 2 stats
    return { [sorted[0][0]]: 85, [sorted[1][0]]: 85 };
  }
  // challenge: 252/252/6
  return { [sorted[0][0]]: 252, [sorted[1][0]]: 252, [sorted[2][0]]: 6 };
}
```

#### Move Coverage

`buildMon()` already accepts `movesMode: 'learnset'` (4 most recently learned moves) or `'random'`. Neither is ideal for Challenge Mode — learnset gives the most recent moves which may be redundant, and random can produce garbage.

A new `movesMode: 'coverage'` picks moves from the learnset but prioritises **type diversity**: it prefers moves of different types, includes at least one status move if available, and always includes the best same-type attack (STAB).

```js
// data/src/pokemon/buildMon.js — new movesMode branch

case 'coverage': {
  const learned = getLearnsetUpToLevel(species, level, learnsets);
  const stab    = learned.filter(m => isStab(m, species)).sort(byPower).slice(-1);
  const nonStab = learned.filter(m => !isStab(m, species) && m.power > 0);
  const status  = learned.filter(m => m.power === 0);
  const pool    = [...stab, ...nonStab.slice(0, 2), ...status.slice(0, 1)];
  // pad to 4 with remaining learnset moves
  return deduped(pool).slice(0, 4);
}
```

| Tier | Trainer `movesMode` | Gym Leader `movesMode` |
|------|--------------------|-----------------------|
| Assist | `learnset` | `learnset` |
| Normal | `learnset` | `learnset` |
| Hard | `learnset` | `coverage` |
| Challenge | `coverage` | `coverage` |

Tiled-authored moves (explicit `move1`–`move4`) are always respected regardless of difficulty — they override `movesMode`.

#### Held Items

| Tier | Trainer Held Items | Gym Leader Held Items |
|------|-------------------|----------------------|
| Assist | None | None |
| Normal | None | None |
| Hard | 30% chance, basic tier | Always, mid tier |
| Challenge | 50% chance, mid tier | Always, competitive tier |

**Item tiers by trainer level:**

| Trainer Level | Basic Tier | Mid Tier | Competitive Tier |
|--------------|-----------|---------|-----------------|
| 1–20 | Oran Berry, Potion | Sitrus Berry, Lum Berry | Sitrus Berry, Lum Berry |
| 21–40 | Sitrus Berry | Shell Bell, Scope Lens | Leftovers, Choice Band |
| 41–60 | Lum Berry, Cheri Berry | Leftovers, Lum Berry | Leftovers, Choice Specs |
| 61+ | Lum Berry, Shell Bell | Choice Band, Choice Specs | Choice Band, Choice Specs, Leftovers |

Gym leaders' ace Pokémon (last slot) always gets a tier-up item regardless of difficulty — this is vanilla-accurate to how gym leaders are designed in the mainline games.

---

### Experience & Economy

| Tier | Exp Gain Multiplier | Prize Money Multiplier |
|------|--------------------|-----------------------|
| Assist | ×1.5 | ×0.5 |
| Normal | ×1.0 | ×1.0 |
| Hard | ×1.0 | ×1.5 |
| Challenge | ×0.75 | ×2.0 |

Challenge Mode gives less exp (you level slower, the fight is meaningful) but more money (you earn the reward). Hard Mode gives the same exp as Normal but better prize payouts — a pure money incentive for extra difficulty. Assist Mode accelerates progression via boosted exp.

Both multipliers already exist in gameDef (`expRateMultiplier`, `prizeMoneyMultiplier`) — difficulty just sets their values.

---

### Gym Leader Team Sizes

BW2 Challenge Mode gave gym leaders extra Pokémon. In vanilla Kanto FRLG, most gym leaders field 2–3 Pokémon. Challenge Mode should push them toward 4–6.

| Gym Leader | Normal Team Size | Hard | Challenge |
|-----------|-----------------|------|---------|
| Brock | 2 | 3 | 4 |
| Misty | 2 | 3 | 4 |
| Surge | 3 | 4 | 5 |
| Erika | 3 | 4 | 5 |
| Koga | 4 | 5 | 6 |
| Sabrina | 3 | 4 | 5 |
| Blaine | 3 | 4 | 5 |
| Giovanni | 5 | 5 | 6 |
| Elite Four (each) | 4 | 5 | 6 |
| Champion | 6 | 6 | 6 |

Extra team slots are filled by pulling species from the leader's type theme at an appropriate level. These additions should be hand-curated per leader for best results, or auto-generated by `buildChallengeGymLeaderTeam()` from the type pool.

**Implementation:** Gym leaders are defined as Tiled trainer objects. Rather than editing map JSON per difficulty, a `challengeTeamOverrides` table in `gameDef` can define the extra slots:

```js
// character/src/data/gameDefs/challengeTeams.js

export const CHALLENGE_TEAM_OVERRIDES = {
  hard: {
    'PWBrock': [
      // Vanilla: Geodude Lv12, Onix Lv14
      // Hard adds: Rhyhorn Lv13
      { species: 'rhyhorn', level: 13 },
    ],
    'CCMisty': [
      { species: 'horsea', level: 18 },
    ],
    // ...
  },
  challenge: {
    'PWBrock': [
      { species: 'rhyhorn',   level: 18 },
      { species: 'graveler',  level: 17 },
    ],
    // ...
  },
};
```

`_buildTrainerBattle()` merges these extra slots after parsing the Tiled team when `difficulty` is `'hard'` or `'challenge'`.

---

## Unlock Condition

In BW2, Challenge Mode was locked behind Key Exchange with another player who had beaten the game in Challenge. For Spriteworld, three options:

**Option A — New Game Only (simplest)**
Challenge Mode is selected at new game creation. No unlock required. The player knows what they're getting into. This is what most ROM hacks do.

**Option B — Post-Game Unlock**
After defeating the Champion, a `challenge_mode_unlocked` flag is set. The next new game file can select Challenge tier. The first run is always capped at Hard.

**Option C — Hall of Fame Gate**
The Hall of Fame (final save state after Champion) stores which difficulty was completed. Completing Normal unlocks Hard. Completing Hard unlocks Challenge. This creates a linear unlock ladder.

**Recommendation: Option A** — modern players don't need gatekeeping, and it creates unnecessary friction. The difficulty selector is enough; players self-select appropriately.

---

## gameDef Changes

New `difficulty` property and a `getDifficultyConfig()` helper:

```js
// gameDef property
difficulty: 'normal',   // 'assist' | 'normal' | 'hard' | 'challenge'
```

```js
// character/src/utilities/difficulty.js

export const DIFFICULTY_CONFIGS = {
  assist: {
    label:              'Assist Mode',
    levelMultiplier:    0.75,
    expRateMultiplier:  1.5,
    prizeMoneyMult:     0.5,
    ivFloor:            0,
    ivCeiling:          15,
    evMode:             'none',
    movesMode:          'learnset',
    trainerHeldItems:   false,
    gymLeaderHeldItems: false,
    aiOverride:         DIFFICULTY_AI_FLOORS.assist,
  },
  normal: {
    label:              'Normal',
    levelMultiplier:    1.0,
    expRateMultiplier:  1.0,
    prizeMoneyMult:     1.0,
    ivFloor:            0,
    ivCeiling:          31,
    evMode:             'none',
    movesMode:          'learnset',
    trainerHeldItems:   false,
    gymLeaderHeldItems: false,
    aiOverride:         DIFFICULTY_AI_FLOORS.normal,
  },
  hard: {
    label:              'Hard',
    levelMultiplier:    1.3,
    expRateMultiplier:  1.0,
    prizeMoneyMult:     1.5,
    ivFloor:            15,
    ivCeiling:          31,
    evMode:             'hard',     // 85 in top 2 stats
    movesMode:          'learnset', // coverage only for gym leaders
    trainerHeldItems:   true,       // 30% chance
    gymLeaderHeldItems: true,
    aiOverride:         DIFFICULTY_AI_FLOORS.hard,
  },
  challenge: {
    label:              'Challenge',
    levelMultiplier:    1.5,
    expRateMultiplier:  0.75,
    prizeMoneyMult:     2.0,
    ivFloor:            31,
    ivCeiling:          31,
    evMode:             'competitive',  // 252/252/6
    movesMode:          'coverage',
    trainerHeldItems:   true,           // 50% chance
    gymLeaderHeldItems: true,
    aiOverride:         DIFFICULTY_AI_FLOORS.challenge,
  },
};

export function getDifficultyConfig(difficulty = 'normal') {
  return DIFFICULTY_CONFIGS[difficulty] ?? DIFFICULTY_CONFIGS.normal;
}
```

The `expRateMultiplier` and `prizeMoneyMult` from the difficulty config **multiply** the values already in gameDef. A randomizer preset with `expRateMultiplier: 1.2` combined with Challenge (`0.75`) produces a final rate of `1.2 × 0.75 = 0.9`.

---

## New Game Screen Integration

The new-game screen (proposed in the randomizer doc) gains a difficulty selector below the mode picker:

```
┌──────────────────────────────────────────────┐
│  New Game                                    │
│                                              │
│  Mode:       [Standard Randomizer ▾]         │
│  Difficulty: [● Assist  ○ Normal  ○ Hard  ○ Challenge]  │
│  Seed:       [4829201847]  [🎲 Reroll]        │
│                                              │
│  Challenge: Trainers play perfectly. Teams  │
│  have higher levels, better moves and items. │
│  Exp gain reduced. Prize money doubled.      │
│                                              │
│  [Start Game]                                │
└──────────────────────────────────────────────┘
```

A short description line beneath the selector explains what the selected tier means in plain terms. This prevents players from selecting Challenge and being blindsided.

---

## Nuzlocke + Challenge Interaction

Challenge Mode and Nuzlocke are natural companions. The difficulty doc for the randomizer already proposes a `nuzlocke_randomizer` preset. A combined preset adds:

- Challenge AI and level scaling
- Nuzlocke first-catch-per-zone rule
- Exp multiplier set to `1.2` to partially compensate for lost team members
- Prize money at `×2.0` so the player can afford more Pokéballs

The gameMode `'nuzlocke'` and difficulty `'challenge'` are separate properties — they compose freely. No special-casing needed.

---

## Assist Mode Details

Assist Mode reduces friction rather than just lowering levels. Beyond the numbers, it can also offer:

**Set battle format:** In competitive play, the "Set" format means you don't see what the opponent sends out next and can't switch freely. "Shift" format (default in all games) asks you to switch before the enemy sends their next Pokémon. Assist Mode locks Shift format, giving the player the pre-send switch prompt always. Normal and above use Shift by default; Challenge could optionally lock Set.

**Bag use in trainer battles:** Standard rules allow item use in trainer battles. No change needed — it's already allowed. Assist Mode could additionally allow in-battle healing without turn cost (a "soft" assist), but this may undermine learning.

**Lowered encounter rate:** Assists Mode could halve the encounter step counter threshold, reducing grinding friction on routes. The encounter step count is managed in `encounter.js` — halving the threshold requires a `encounterRateMultiplier` gameDef property.

---

## Implementation Roadmap

### Phase 1 — Core Scaffolding
1. Add `difficulty: 'normal'` to gameDef typedef and kanto default
2. Write `character/src/utilities/difficulty.js` with `DIFFICULTY_CONFIGS` and `getDifficultyConfig()`
3. Wire `expRateMultiplier` and `prizeMoneyMultiplier` in gameDef to multiply against difficulty config values

### Phase 2 — Battle Config
4. Add `applyDifficultyAiOverride()` and call it in `trainer.js _buildTrainerBattle()`
5. Apply level multiplier to team in `_buildTrainerBattle()` after `_parseTrainerTeam()`
6. Apply IV floor/ceiling in `_parseTrainerTeam()` when no explicit IVs are set in Tiled

### Phase 3 — Team Quality
7. Implement `buildCompetitiveEvs()` in difficulty.js; call from `_parseTrainerTeam()`
8. Implement `movesMode: 'coverage'` in `data/src/pokemon/buildMon.js`
9. Add held item assignment in `_parseTrainerTeam()` per difficulty tier

### Phase 4 — Gym Leader Extra Slots
10. Write `character/src/data/gameDefs/challengeTeams.js` with hand-curated extra slots
11. Merge challenge team overrides into `_parseTrainerTeam()` based on `obj.name` + difficulty
12. Validate all 8 gym leaders + Elite Four + Champion have defined overrides

### Phase 5 — Wild Encounters
13. Apply level multiplier in `encounter.js` to rolled wild level
14. Add `encounterRateMultiplier` gameDef property; apply in encounter step counter

### Phase 6 — UI
15. Add difficulty selector to new-game screen (four radio buttons)
16. Add description tooltip per tier
17. Persist `difficulty` in `sw_game` save key

---

## Open Questions

- **Mid-game difficulty lock:** Should players be able to change difficulty after starting? BW2 locked it. Allowing mid-game changes makes testing easier but feels like cheating. Simplest answer: lock it, but display it on the pause/status screen.
- **`coverage` movesMode in the data package:** `buildMon()` lives in `@spriteworld/pokemon-data`, a compiled external package. Modifying it requires either building from source (symlinked in the workspace) or adding a `movesMode` override hook. Since the data package is a local symlink at `data/`, editing it directly is viable.
- **Set vs Shift format:** Where in the battle engine is the pre-switch prompt handled? This needs investigation before Assist Mode can hardcode Shift.
- **Elite Four scaling:** At ×1.5, a Lv 54 Lorelei Dewgong becomes Lv 81. Does the player realistically have Lv 80+ Pokémon at that point in the game? Challenge Mode may need a separate level cap floor rather than a flat multiplier for post-game trainers.
- **Gym leader extra slots and save size:** `challengeTeams.js` becomes a maintenance file — every new map with a gym leader needs entries. A code-gen script that reads Tiled files and scaffolds missing entries would reduce that burden.
