# Segmented HP Bars on Boss Pokémon — Design Proposal

Status: **proposal**, not yet implemented.

> **Status (2026-12-07):** the battle side is implemented in battle-pr, after PokeRogue rather than this design;
> this page is the original plan. A MonSpec with `boss: N` (or `{ segments: N, actionsPerTurn }`) gets N HP
> segments in the `boss` and `raid` formats (or with `options.extras.bossSegments`); each break emits
> `boss:segment-break` and the bar is drawn per segment (`src/scenes/battle/BattleInfo.js`, `unitFrame.js`). Rules:
> battle-pr [BattleTypes.md "Boss segments"](../../../battle-pr/docs/BattleTypes.md#boss-segments); data
> `src/mechanics/bossSegments.js`. There are no `segmentTriggers`. Not done in this game: no Tiled property or
> `start_battle` field passes `boss` (or a `boss` format) through `src/battle/toBattleConfig.js` /
> `src/data/tiledMon.js`, and there is no overworld boss (§6). The old-engine paths below (`battle/src/…`) no longer
> apply; the work for §3–4 would go in battle-pr.

This doc brainstorms how segmented (multi-stock) HP bars could be bolted onto boss-tier enemies — both inside the battle engine and as a persistent overworld mechanic. The goal is a Pokémon Legends: Arceus / Zelda-style "stock bar" where a single enemy visibly takes multiple rounds of damage, with phase transitions between segments.

---

## 1. Overview

A segmented bar partitions `maxHp` into N equal chunks ("segments" / "stocks"). Damage drains the current segment first; when it empties, the next segment begins draining. Crossing a segment boundary is a **trigger point** — a place where the boss can change moveset, toggle an ability, recover a status, taunt the player, etc.

**Gameplay goals**
- Make a boss feel like an escalating encounter instead of one long grind.
- Give scripted authoring hooks ("on segment 3, switch to rage stance").
- Reusable in both the battle scene (one long fight) and the overworld (a multi-stage arena encounter).

**Non-goals**
- Not changing the Gen 3 damage formula.
- Not adding per-segment HP pools (each segment is still just `maxHp / N`, same damage calc).
- Not a balance change — baseline Pokémon keep their one-segment bar.

---

## 2. Data model

One new optional field on any team spec:

```js
{
  species: 'onix',
  level:   40,
  hpSegments: 3,          // default 1 — baseline behaviour unchanged
  segmentTriggers: {      // optional per-segment hooks, keyed by remaining-segment count
    2: { setAbility: 'sturdy', message: '{name} hardened its rocks!' },
    1: { addStatus: 'rage', message: '{name} is enraged!' },
  },
}
```

- `hpSegments: 1` (default) is the normal single-bar case. Zero engine behaviour change for non-bosses.
- `segmentTriggers` is keyed by **remaining segment count after the break** (so `2` fires when going from 3 → 2 segments remaining). Keep it a plain object so scripts/Tiled can author easily.
- The segment hooks reuse existing battle primitives: `setAbility`, `addStatus`, `setStat`, `message`, `forceSwitch`, etc. New hook types get added as needed; each is a thin wrapper over an existing engine call so the spec stays declarative.

---

## 3. Battle engine — rendering

`HpBar` (old engine, `battle/src/objects/ui/HpBar.js`) takes a new optional `segments` arg. When > 1:

- Divide the bar into N equal-width slots with thin dark dividers between them.
- Track two ratios internally: `_segmentIdx` (which segment is currently draining, 0-based from the right) and `_segmentRatio` (0–1 within that segment).
- On `update(currentHp, maxHp)`:
  1. Compute `segmentSize = maxHp / segments`.
  2. Derive target `segmentIdx = Math.floor(currentHp / segmentSize)` and target `segmentRatio = (currentHp % segmentSize) / segmentSize`.
  3. If the target crosses multiple segments, tween each one down in sequence (so the player can *see* segments pop one by one on a big hit — Zelda-style). Simple version: tween a synthetic `totalRatio` from old to new and re-derive segment+ratio on every tick.
- Colour policy: each segment drains through the existing green → yellow → red ramp independently. Full segments to the right of the current one stay the colour they started (green). Empty segments to the left dim to the outline colour so you can still see the divisions.
- All the existing `HpBar.update(currentHp, maxHp, onComplete)` callers keep working untouched — `segments` defaults to 1.

**File touch list (rendering):**
- `battle/src/objects/ui/HpBar.js` — add segment support.
- `battle/src/objects/ui/EnemyTrainerStatusBox.js:129` — pass `segments` through from the Pokémon's config.
- `battle/src/objects/ui/ActivePokemonStatusBox.js` (player side, for parity if a player-side boss ever appears).

---

## 4. Battle engine — segment-break hook

In `battle/src/scenes/misc/battle/states/ApplyActions.js::_applyAttack`, after damage resolves and before the death check:

1. Compute the segment crossed this turn from `(prevHp, newHp, maxHp, segments)`. If `floor(prevHp / segmentSize) !== floor(newHp / segmentSize)` *and* `newHp > 0`, a segment just broke.
2. Pause the action queue, emit a **`pokemon-segment-break`** event carrying `{ target, remainingSegments }` (so script / UI listeners can pile onto it without the engine needing to know about each one).
3. Apply the matching `segmentTriggers[remainingSegments]` entry — ability swap, status add, stat bump — via existing primitives already used by items / abilities.
4. Route the trigger's `message` through the normal `this.logger.addItem(...)` + `flush` flow so the break reads like any other battle event: "Onix's HP dropped a level!" → "Onix hardened its rocks!".
5. Resume the action queue.

**Player-side reaction.** Either side can have segments, but v1 only enemies do. A future pass can fire `pokemon-segment-break` on player-side drops too (useful for a "final stand" ability on a boss-level player mon).

**Animation.** A brief shake of the HP box + the logger message is enough for v1. PLA-style "the boss is charging" cutscenes are a stretch goal.

---

## 5. Script authoring (`start_battle` extension)

Pass segments + triggers through `start_battle` team entries. `src/scriptrunner/commands/battle.js::buildTeam` copies them onto the spec in the exact same pattern that `shiny` / `pokerus` / `heldItem` use today:

```js
if (spec.hpSegments != null)    mon.hpSegments    = spec.hpSegments | 0;
if (spec.segmentTriggers)       mon.segmentTriggers = unwrapClass(spec.segmentTriggers);
```

Tiled `trainer-pokemon` class gets two new members: `hpSegments` (int, default 1) and `segmentTriggers` (class — a keyed sub-structure). Documented in `docs/scriptables.md` alongside the existing per-entry fields.

---

## 6. Overworld incorporation — theorize

Two distinct "overworld boss" shapes both fall out of the same segmented-HP idea:

### 6a. Multi-stage arena fight (PLA Noble-Pokémon style)

A boss Tiled object on the interactions layer carries a full team spec with `hpSegments: N`. When engaged, the engine enters the battle scene, but on each segment break, instead of continuing the fight the scene *ends* with a custom `battle-complete` payload `{ result: 'segment-break', remainingSegments, bossPid }`. The overworld then:

- Plays a short cutscene (boss flees a few tiles, swaps sprite, taunts).
- Stores the boss's `currentHp` on the overworld object so it carries across to the next round.
- Re-engages the boss after a short walk / puzzle interlude.

Implementation path: a new `scripted_actions: "retreat"` stop condition (or a `stop_on_segment_break: true` battle-config flag) that short-circuits the normal battle-end flow. The overworld owns segment progression; the battle scene is just a per-segment "round".

Reuses: `start_battle`, `battle-complete` payload extension, `player_override`-style synthetic config that inherits the boss's surviving HP across rounds.

### 6b. Pure overworld HP bar (no battle scene)

For puzzle-boss encounters — think "defeat the boulder Onix by rolling boulders into it" — the overworld carries the HP bar natively. A new interactable:

- `overworld-boss` object on the interactions layer with `{ name, texture, hpSegments, maxHp, damage-triggers, segment-triggers }`.
- A thin persistent HP bar renders above the boss sprite (reuse `HpBar` from the battle package — it's just a `Phaser.GameObjects.Container`, already portable; import it or clone a slim overworld-only version).
- `damage-triggers` are Tiled-authored rules: "when {item} is used within N tiles" or "when {flag} becomes true" or "on receiving `boss-damage` event with amount X" deducts HP.
- On segment break, run the same `segmentTriggers` hook set the battle engine uses — but with an overworld vocabulary: `spawn_npc`, `warp_boss`, `play_sound`, `set_flag`, `move_boss`.

This gives the feel of a Zelda miniboss without ever leaving the overworld scene, which is a strong fit for places like HM-puzzle rooms or a Team-Rocket hideout corridor.

### 6c. Progress meter on an overworld quest

A lighter variant that doesn't involve a literal enemy: a "raid gauge" or "investigation meter" with N segments shown in OverworldUI. Talking to NPCs, finding items, or completing mini-quests chips a segment. Mechanically identical to 6b but decoupled from a specific sprite — more of a UX story than a combat one. Useful for things like "exposing the hideout" in a story arc.

---

## 7. Incremental rollout

1. **Battle-only, rendering:** ship `HpBar` segments + a dummy `hpSegments` team field with no trigger logic. Prove the visual out on a test scenario.
2. **Segment triggers in battle:** `pokemon-segment-break` event + minimal trigger vocabulary (`message`, `setAbility`, `addStatus`). Author one boss in a test map.
3. **Cross-battle persistence (6a):** extend `battle-complete` with the segment-break case, store on an overworld object.
4. **Pure overworld boss (6b):** a new `overworld-boss` interactable + the portable HP bar. Author one puzzle boss.

Each step is independently useful and stops delivering value before the next phase starts — so a half-shipped state still reads as "bosses with long bars" rather than broken.

---

## 8. Open questions

- **Damage display.** Do we log per-segment damage separately ("Onix lost a segment!") or just let the existing "X took N damage" line run? Probably both — existing line for the number, new line only when the boundary crosses.
- **Catch formula interaction.** The Gen 3 formula uses `3*maxHp - 2*currentHp`. That still works on a segmented bar (segments are just a visual partition of `maxHp`), but capturing a boss in its *first* segment feels wrong — probably gate ball throws on "at least N segments gone" via an `onlyCatchAtSegment: 1` flag on the team spec.
- **Status healing between segments?** PLA has bosses shed their statuses between phases. Default should probably be "keep statuses across segments" with an explicit `segmentTriggers[N].clearStatus: true` hook when the author wants the reset.
- **Reward structure.** A boss worth 5 segments probably shouldn't pay exp as if it were one Pokémon. Either multiply rewards by segments or author explicit `segmentTriggers[N].reward: ...` entries.

---

## 9. File-touch summary (for when this becomes "build this")

**Battle package (the old engine; now battle-pr, `../battle-pr`)**
- `src/objects/ui/HpBar.js` — segment rendering.
- `src/objects/battlescene/Pokemon.js` (or equivalent) — store `hpSegments`, `segmentTriggers` on the instance.
- `src/scenes/misc/battle/states/ApplyActions.js` — segment-break detection + trigger dispatch + event emit.
- `src/scenes/misc/battle/states/BattleStart.js` — pass segments through from `data.enemy.team[i]` into the status-box init.

**Character package (`/srv/www/linky/spriteworld-claude/character`)**
- `src/scriptrunner/commands/battle.js::buildTeam` — copy `hpSegments` + `segmentTriggers` onto the spec.
- `worlds/_base/tileset/objecttypes.json` — new `trainer-pokemon` members + a `segment-trigger` class.
- `src/objects/interactables/overworld-boss.js` (new) — the 6b pure-overworld variant.
- `docs/scriptables.md` — document the new fields once they land.

Both local packages are now consumed from source (`src/index.js`), so no rebuild step is needed.
