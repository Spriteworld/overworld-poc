# Exp Share

> **Status (2026-12-07):** mostly implemented, in a different shape — this page is the original plan. The mode is
> the `expShare` battle feature (data `src/mechanics/features.js`), set per world in `battleFeatures` of
> `worlds/<world>/gameDef.js` (Kanto: `'hold-item'`; see [gameDef.md](../gameDef.md)). Its values are
> `'hold-item'` (Gen 2–5 split), `'key-item'` / `'toggle'` (the Gen 6+ party-wide share while it is on) and
> `'always-on'`; there is no `'none'` mode. The EXP split is data's `splitExp` (`src/mechanics/exp.js`), run by
> battle-pr's `ExpPhase` (battle-pr [BattleFeatures.md](../../../battle-pr/docs/BattleFeatures.md)). Still missing:
> the player's on/off switch for `'key-item'` / `'toggle'` — `src/battle/toBattleConfig.js` never sets
> `player.expShare`. `applyExperienceGains.js` below was in the old battle engine.

The Exp Share has had three distinct behaviors across the mainline games, and each feels meaningfully different to play with. Spriteworld should support all three via a `gameDef` toggle so presets and difficulty settings can dial in the right experience curve.

---

## The Three Modes

### `'held_item'` — Gen 1–5 behavior (current implementation)

The Exp. Share is a holdable item. Any non-active party member holding one **splits** the base exp with the battler:

- Battler receives `floor(baseExp / 2)`
- Each Exp. Share holder receives `floor(baseExp / 2)`
- If nobody in the party holds Exp. Share, the battler gets the full `baseExp`

This is already implemented in `applyExperienceGains.js`. The split penalizes the battler slightly but rewards players who equip the item deliberately. It creates a meaningful item slot decision.

### `'full_party'` — Gen 6–9 behavior

The Exp Share becomes a global toggle (key item or gameDef flag — no slot decision needed). When active:

- Battler receives full `baseExp` — **no reduction**
- All other alive party members each receive `floor(baseExp / 2)`
- Lucky Egg still applies ×1.5 to the holder's share

This is the controversial Gen 6 change. The battler loses nothing; the whole party gains passively. It removes the need to rotate team members for leveling but also compresses the party level curve aggressively, making late-game encounters trivially over-leveled.

### `'none'` — No sharing

Only the active battler gains exp. No held item check, no party distribution. The game behaves as if Exp. Share does not exist. Fainted Pokémon also gain nothing (same as vanilla).

This is the right default for Challenge Mode and Nuzlocke runs where deliberate team management is the point.

---

## Current State

`applyExperienceGains.js` already implements `'held_item'` logic fully, including:
- `hasExpShare(p)` — checks `heldItem.name` for `'exp. share'` or `'exp share'`
- `hasLuckyEgg(p)` — checks for `'lucky egg'` and applies ×1.5 multiplier
- `awardExpToPokemon(p, expGain, logger, gainMsg)` — awards exp to one Pokémon, handles level-up, evolution flags, and pending moves

The battle receives `expRate` via `this.data.expRate` (set from `gameDef.expRateMultiplier`). There is no `expShareMode` in the battle data yet.

---

## gameDef Changes

One new property:

```js
// gameDef typedef addition:
// @property {'held_item'|'full_party'|'none'} expShare
//   Controls Exp. Share distribution mode.
//   'held_item'  — Gen 3: only party members holding Exp. Share split exp with the battler.
//   'full_party' — Gen 6: all alive party members receive exp automatically.
//   'none'       — only the active battler gains exp.

expShare: 'held_item',   // default in kanto.js
```

Preset values:

| Preset | `expShare` |
|--------|-----------|
| `kanto` (default) | `'held_item'` |
| `randomizer` | `'held_item'` |
| `challenge` difficulty | `'none'` |
| `assist` difficulty | `'full_party'` |

---

## Passing the Mode to the Battle Engine

The battle config was built in two places: `trainer.js` (`_buildTrainerBattle`) and `encounter.js` (`_buildWildBattle`); it is now built in `src/battle/toBattleConfig.js`. It passes the EXP rate as `features.expMultiplier`. The original plan, for the old engine:

```js
// In _buildTrainerBattle() and _buildWildBattle():
{
  expRate:      getGameDef().expRateMultiplier,
  expShareMode: getGameDef().expShare ?? 'held_item',   // ← new
  // ...
}
```

Inside `applyExperienceGains.js`, read it from `this.data`:

```js
const expShareMode = this.data?.expShareMode ?? 'held_item';
```

---

## Changes to `applyExperienceGains.js`

The existing function handles `'held_item'` already. Wrap the current logic in a mode branch:

```js
export default function applyExperienceGains() {
  const isTrainer    = this.config.enemy.isTrainer;
  const enemyMon     = this.config.enemy.team.pokemon.find(p => !p.isAlive())
                    ?? this.config.enemy.team.pokemon[0];
  if (!enemyMon) return;

  const baseExp      = calcExpGain(enemyMon, isTrainer);
  const battler      = this.config.player.team.getActivePokemon();
  if (!battler?.isAlive()) return;

  const party        = this.config.player.team.pokemon ?? [];
  const expRate      = this.data?.expRate ?? 1;
  const expShareMode = this.data?.expShareMode ?? 'held_item';

  if (expShareMode === 'none') {
    // ── Mode: none ────────────────────────────────────────────────────────────
    // Only the active battler gains exp. No party distribution.
    const gain = Math.floor(
      (hasLuckyEgg(battler) ? Math.floor(baseExp * 1.5) : baseExp) * expRate
    );
    awardExpToPokemon(battler, gain, this.logger);

  } else if (expShareMode === 'full_party') {
    // ── Mode: full_party (Gen 6) ──────────────────────────────────────────────
    // Battler: full baseExp (no reduction).
    // All other alive party members: floor(baseExp / 2) each.
    const battlerGain = Math.floor(
      (hasLuckyEgg(battler) ? Math.floor(baseExp * 1.5) : baseExp) * expRate
    );
    awardExpToPokemon(battler, battlerGain, this.logger);

    const sharedBase = Math.floor(baseExp / 2);
    const others = party.filter(p => p !== battler && p.isAlive?.());
    for (const p of others) {
      const gain = Math.floor(
        (hasLuckyEgg(p) ? Math.floor(sharedBase * 1.5) : sharedBase) * expRate
      );
      awardExpToPokemon(
        p, gain, this.logger,
        `${monName(p)} received ${gain} Exp. Points from Exp. Share!`
      );
    }

  } else {
    // ── Mode: held_item (Gen 3, default) ──────────────────────────────────────
    // Existing logic — unchanged.
    const expShareHolders = party.filter(
      p => p !== battler && p.isAlive?.() && hasExpShare(p)
    );
    const anyExpShare = expShareHolders.length > 0;

    const battlerBase = anyExpShare ? Math.floor(baseExp / 2) : baseExp;
    const battlerGain = Math.floor(
      (hasLuckyEgg(battler) ? Math.floor(battlerBase * 1.5) : battlerBase) * expRate
    );
    awardExpToPokemon(battler, battlerGain, this.logger);

    const sharedBase = Math.floor(baseExp / 2);
    for (const p of expShareHolders) {
      const gain = Math.floor(
        (hasLuckyEgg(p) ? Math.floor(sharedBase * 1.5) : sharedBase) * expRate
      );
      awardExpToPokemon(
        p, gain, this.logger,
        `${monName(p)} received ${gain} Exp. Points from Exp. Share!`
      );
    }
  }
}
```

The existing `'held_item'` branch is byte-for-byte identical to the current implementation — no behavior change for anything that doesn't set `expShareMode`.

---

## Exp Share as a Key Item (`'full_party'` toggle variant)

In Gen 6, `'full_party'` mode was toggled via a key item in the bag rather than being always-on. A gameDef value of `'full_party'` means "always on globally", but a subtler design would be:

- `gameDef.expShare: 'full_party_item'` — the key item exists in the bag, player can toggle it on/off
- Toggling sets a game flag: `exp_share_active: true/false`
- Battle config reads: `expShareMode: def.expShare === 'full_party_item' && store.state.game.gameFlags.exp_share_active ? 'full_party' : 'none'`

This preserves player agency without needing to edit gameDef mid-run. The key item could be given by an NPC early in the game (Oak's lab, first Pokémon Center, etc.) via a `give_item` script command.

For the initial implementation, a plain `'full_party'` value in gameDef (always on for that preset) is simpler. The key item variant is an optional follow-up.

---

## Interaction with `expRateMultiplier`

The two levers compose independently:

- `expRateMultiplier` — scales the total pool of exp awarded (affects all modes equally)
- `expShare` — controls how that pool is distributed across the party

Example with `baseExp = 200`, `expRateMultiplier = 1.5`, a party of 4 alive Pokémon:

| Mode | Battler gets | Each other gets | Total exp given |
|------|-------------|----------------|----------------|
| `none` | 300 | 0 | 300 |
| `held_item` (2 holders) | 150 | 150 each | 450 |
| `full_party` | 300 | 150 each | 750 |

`full_party` gives the most total exp to the party — by a large margin with a full team. Combined with a high `expRateMultiplier`, it can trivialize level curves very quickly. Assist Mode using `full_party` + `expRateMultiplier: 1.5` gives up to 3.75× the exp of a Normal `none` run.

---

## Nuzlocke Interaction

In a Nuzlocke run, fainted Pokémon are considered dead and removed from the party. All three exp modes already skip fainted Pokémon naturally (`p.isAlive?.()` check in `full_party` and `held_item`). No special-casing needed.

One nuance: some Nuzlocke variants put dead Pokémon in the PC box rather than immediately removing them from the party slot. If a slot is occupied by a dead Pokémon that `isAlive()` returns false for, the current filter already handles it correctly.

---

## Summary of Files to Change

| File | Change |
|------|--------|
| `character/src/data/gameDef.js` | Add `expShare` to `@typedef` |
| `character/worlds/kanto/gameDef.js` | Add `expShare: 'held_item'` (done as `battleFeatures.expShare: 'hold-item'`) |
| `character/src/data/gameDefs/randomizer.js` | No change (inherits kanto default) |
| `character/src/battle/toBattleConfig.js` | Pass the switch in battle config (`player.expShare`); this file now builds every battle config, not `trainer.js` / `encounter.js` |
| battle-pr `src/engine/phases/ExpPhase.js` / data `src/mechanics/exp.js` (`splitExp`) | Add `none` and `full_party` branches (old engine: `applyExperienceGains.js`) |

The battle package (`@spriteworld/battle`, `../battle-pr`) is a local package consumed from source — its `src/` is directly editable without a separate publish step.
