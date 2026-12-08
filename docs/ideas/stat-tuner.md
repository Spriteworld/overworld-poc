# Stat Tuner — Unlockable EV / IV / Nature Editor

> **Status (2026-12-07):** the Stat Tuner is not implemented. Part of the "Vanilla Consumables" alternative is: the
> vitamins and PP Up / PP Max can be used from the bag (`src/objects/menus/BagTeamPickScreen.js`, data `applyVitamin`
> / `applyPpUp`). There is no `ITEM_EFFECTS` table any more, and no EV berries, Bottle Caps or Mints in
> `worlds/kanto/items.js`. Paths below were updated: the pause menu is `src/objects/PauseMenu.js`, Kanto's gameDef is
> `worlds/kanto/gameDef.js`, maps are in `worlds/kanto/master/maps/`.

The mainline games spread stat manipulation across a dozen consumables introduced over six generations: vitamins (Gen 1) for EVs, Pomeg-line berries (Gen 3) for EV reduction, Bottle Caps (Gen 7) for IV hyper training, and Mints (Gen 8) for nature effects. Each addition acknowledged that a slice of players wanted deliberate control over their team's stat build — and each was locked behind a different currency, location, and level gate.

Spriteworld is a POC, and shipping ten separate consumables is overkill for the size of the party and how infrequently stat-editing actually gets used. A single unlockable **Stat Tuner** key item collapses all three functions into one late-game tool: open it, pick a party member, edit EVs, IVs, and effective nature directly, pay a per-change cost in cash. It's one menu, one unlock, one code path.

---

## The Key Item

**Name:** *Stat Tuner* (working title — alternatives: *Capsule Editor*, *Pokétuner*, *Gene Splicer*, *Workshop Kit*)

**Type:** Key item — permanent, no quantity, cannot be used up. Stored in `gameState.bag.keyItems`, same category as the Bicycle.

**Behavior:** Registering it to Backspace is supported (the existing `REGISTER_ITEM` mutation handles any key item). "Use" from the BAG → Key tab launches the stat-tuner UI on the party screen.

**Acquisition:** Late-game reward. Three viable hooks, in preference order:

1. **Hall of Fame unlock** — After defeating the Champion, a gameFlag `has_stat_tuner` is set and an NPC in Pallet Lab hands it over. This is the cleanest framing — the tool exists precisely because the normal progression is over, and the player is now building competitive teams or running post-game challenges.
2. **Game Corner prize** — Purchasable for a large coin count once the player has ≥5 badges. Creates a sink for Game Corner winnings, which otherwise have limited use.
3. **Scientist sidequest** — A researcher in Cinnabar Mansion or Silph Co. asks for a rare item (Moon Stone, Lucky Egg) and rewards the Tuner. More interactive but requires sidequest scaffolding that doesn't exist yet.

Recommendation: **Hall of Fame**. Matches the spirit of the feature (post-game team refinement) without gatekeeping harder than necessary, and only requires one gameFlag plus one NPC.

---

## What the Tuner Can Edit

Pokémon in `gameState.party.list[]` already carry everything needed:
- `mon.ivs` — `{ hp, attack, defense, 'special-attack', 'special-defense', speed }`, range 0–31
- `mon.evs` — same stat keys, per-stat 0–252, party total 0–510
- `mon.nature` — uppercase name string (e.g. `'ADAMANT'`), looked up in `NATURES` from `@spriteworld/pokemon-data`

The stat panel at `src/objects/common/pokemonStats.js:27` already reads these and computes the live final stat using the Gen 3 formula, so edits made via the tuner immediately flow through to any `drawStatsPanel()` call (team screen, mon detail, party picker) with no extra wiring.

### EV editor
- Per-stat slider 0–252 in steps of 4 (avoids wasted stat-pointage; the `floor(ev / 4)` term in the formula means only multiples of 4 matter).
- Party total cap 510 enforced at edit time — attempting to raise one stat when 510 is spent forces the user to drop another first.
- Changes are bidirectional (unlike vanilla, where berries only go down and vitamins only go up, and vitamins cap at 100 EV per stat). A POC can skip that asymmetry.

### IV editor (hyper-training equivalent)
- Per-stat 0–31 picker.
- Gated on `mon.level >= 50` to echo Gen 7's Bottle Cap rule — prevents trivially perfect early-game mons. Configurable via gameDef (`statTuner.ivMinLevel`).
- Unlike Gen 7, edits **change the underlying IV directly** rather than tracking a separate `hyperTrainedIvs` field. Simpler, and the display doesn't need to distinguish "natural 15 hyper-trained to 31" from "natural 31" — the stat panel reads `mon.ivs` either way.

### Nature editor
- Dropdown of all 25 `NATURES`.
- Writes `mon.nature` directly. Unlike Gen 8 Mints (which keep the display nature but swap the effective one), the tuner just rewrites the stored nature. Display and effective nature stay in sync — one less field to track.

### Cost model

Each change costs money. Paying with cash keeps the game's existing economy loop (Trainer payouts → stat optimization) without needing new currencies.

| Change | Cost |
|---|---|
| +4 EV to one stat | ₽200 |
| -4 EV from one stat | ₽100 (refund, kind of) |
| Set one IV to a new value | ₽1,000 × abs(new - old) |
| Change nature | ₽10,000 |

A full 252/252/6 EV spread from zero: `(252 + 252 + 6) / 4 * 200` = ₽25,500. Six perfect IVs from a random base (avg delta ~16): `6 × 16 × 1000` = ₽96,000. Nature change: ₽10,000. Total to fully optimize one mon: ~₽130,000. With Champion prize money and post-game trainers, that's achievable but not trivial — aligns with "optimize your favorites, not your whole PC box."

Costs are `gameDef` knobs (`statTuner.costs.ev`, `statTuner.costs.iv`, `statTuner.costs.nature`) so presets can dial them or zero them out (Assist Mode: free editing; Challenge Mode: 2× cost).

---

## UI Flow

Three new screens plug into the existing PauseMenu machinery. Follow the `BagScreen → BagTeamPickScreen → (apply + close)` pattern already used by Rare Candy at `src/objects/menus/BagTeamPickScreen.js`.

```
BAG (Key tab) → Stat Tuner → [Use]
        ↓
StatTunerPickScreen    ← variant of BagTeamPickScreen, picks a party member
        ↓
StatTunerEditScreen    ← new
        ↓ (confirm)    ← commits via party/SET_EV, party/SET_IV, party/SET_NATURE
   back to BAG
```

### `StatTunerPickScreen`
Near-identical to `BagTeamPickScreen` (`src/objects/menus/BagTeamPickScreen.js`) — party list, Z to pick, X to cancel. Worth factoring out a shared base class if other tools get added later. For now: copy, adjust the title to "TUNE WHICH POKÉMON", swap the effect dispatch for a `_transitionTo('stat-tuner-edit')`.

### `StatTunerEditScreen`

A single screen with three tabs: **EV**, **IV**, **NATURE**. Tab bar reuses the `_drawTabBar()` helper already factored in `MonDetail.js:311`.

**EV tab layout:**
```
┌─────────────────────────────────────────┐
│  Tune EVs — SQUIRTLE  Lv.36             │
│  [EV ▏IV ▏NATURE]                       │
│                                         │
│  HP  [████████░░░░░░]  128 / 252        │
│  ATK [░░░░░░░░░░░░░░]    0 / 252        │
│  DEF [███████████░░░]  176 / 252     ▶  │
│  SPA [░░░░░░░░░░░░░░]    0 / 252        │
│  SPD [░░░░░░░░░░░░░░]    0 / 252        │
│  SPE [█████░░░░░░░░░]   80 / 252        │
│                                         │
│  Spent: 384 / 510        Cost: ₽19,200  │
│  Wallet: ₽214,500                       │
│                                         │
│  ◀▶ adjust  ▲▼ stat  Z confirm  X back  │
└─────────────────────────────────────────┘
```

- ◀ / ▶ adjust the highlighted stat in ±4 EV steps (hold for fast scroll).
- Committed cost accumulates as a *pending* diff while the player edits; only deducted on `confirm`. `back` discards the edit session without charging.
- "Spent" shows new total; goes red if you'd exceed 510.
- "Cost" shows the money required to commit the current diff. If wallet < cost, `confirm` is blocked with a `toast` (same pattern as "Can't use X here.").

**IV tab layout:** Similar but per-stat value pickers 0–31 (no cap total, each stat independent). Shows a "HYPER TRAIN" label and greys out if `mon.level < statTuner.ivMinLevel`.

**Nature tab layout:** A 5×5 grid of natures, highlight cursor. Shows the stat-column multipliers of the highlighted nature live (red up-arrow on +10% stat, blue down-arrow on -10%). ₽10,000 flat cost shown at bottom.

### Commit path

New Vuex mutations in `src/store/modules/party.js`:

```js
SET_EV(state, { pid, evs }) {
  const p = state.list.find(p => p.pid === pid);
  if (p) p.evs = { ...p.evs, ...evs };
},

SET_IV(state, { pid, ivs }) {
  const p = state.list.find(p => p.pid === pid);
  if (p) p.ivs = { ...p.ivs, ...ivs };
  // Force re-derive of maxHp on next stat calc.
  if (p) p.currentHp = null;
},

SET_NATURE(state, { pid, nature }) {
  const p = state.list.find(p => p.pid === pid);
  if (p) p.nature = nature.toUpperCase();
},
```

Money deduction uses the existing wallet mutation (whatever `store/modules/game.js` exposes — `DEDUCT_MONEY` or equivalent; wire to the actual name during implementation).

### HP sync after IV edit

Changing an HP IV alters max HP. The existing `RESTORE_ALL` pattern sets `currentHp = null` to force `BattlePokemon` to re-derive. The `SET_IV` mutation does the same so the party screen and the next battle both compute correct max HP.

Lowering an HP EV/IV when `currentHp` is *above* the new max is a non-issue — when `currentHp = null`, the engine will clamp to the new max on next read. No "heal past cap" exploit, and no need to walk back current HP.

---

## gameDef Integration

```js
// gameDef typedef addition:
// @property {object} statTuner
//   Controls availability and cost of the Stat Tuner key item.
// @property {boolean} statTuner.enabled       - If false, the item never unlocks.
// @property {number}  statTuner.ivMinLevel    - Minimum level for IV editing (Bottle Cap rule).
// @property {object}  statTuner.costs         - Cost per action.
// @property {number}  statTuner.costs.ev      - ₽ per +4 EV change.
// @property {number}  statTuner.costs.ev_refund - ₽ refunded (negative) per -4 EV.
// @property {number}  statTuner.costs.iv      - ₽ per IV delta of 1.
// @property {number}  statTuner.costs.nature  - ₽ flat for a nature change.

statTuner: {
  enabled:     true,
  ivMinLevel:  50,
  costs: {
    ev:        200,
    ev_refund: 100,
    iv:        1000,
    nature:    10000,
  },
},
```

Preset overrides:

| Preset | Changes |
|---|---|
| `kanto` default | as above |
| `randomizer` | no change |
| `challenge` difficulty | `ivMinLevel: 100`, costs ×2 |
| `assist` difficulty | all costs `0`, `ivMinLevel: 1` |

---

## Unlock Wiring

Two pieces:

1. **`gameFlags.has_stat_tuner: false`** — add to `src/data/gameFlags.js`. Flipped true after Champion defeat.
2. **Hall of Fame hook** — wherever the post-Champion script runs (the OverworldUI return path after the final battle), add a `set_flag has_stat_tuner` + `give_item Stat Tuner`. That handler doesn't exist yet; the give_item path already works via `ScriptRunner`.

The Pallet Lab NPC giving the item is a `text` + `give_item` script gated on `has_stat_tuner`:

```js
{ cmd: 'if_flag', key: 'has_stat_tuner', then: [
  { cmd: 'text', text: "Professor: You've beaten the League — let me give you this." },
  { cmd: 'give_item', item: 'Stat Tuner' },
  { cmd: 'set_flag', key: 'given_stat_tuner' },
]}
```

And add a Stat Tuner key item to `worlds/kanto/items.js` (the old `KEY_ITEMS` list in `bag.js` is gone).

---

## Use-Key-Item Routing

The existing `use-key-item` listener at `src/scenes/misc/OverworldUI.js:299` currently handles only `'Bicycle'`. Extend it:

```js
this.game.events.on('use-key-item', (itemName) => {
  if (itemName === 'Bicycle')    return this._toggleBike();
  if (itemName === 'Stat Tuner') return this._openStatTuner();
  // future: Surf/Fly/fishing rods
});
```

`_openStatTuner()` opens the PauseMenu directly onto the `stat-tuner-pick` screen (bypassing the Bag → Key tab → submenu path). Using the item from the Bag → Key tab goes through the normal flow and still lands on the same pick screen.

---

## Interaction with Other Systems

### Rare Candy + Stat Tuner

Rare Candy edits level/exp and can trigger evolution. The Tuner edits ivs/evs/nature and does not alter level. They don't collide — the party mutation for each writes different fields. A mon with a Rare Candy pending evolution (`readyToEvolve` set) can still be tuned; evolution consumes the flag when accepted, and stats survive because species evolution only changes `mon.species`, not IVs/EVs/nature.

### Challenge Mode

Challenge Mode's `ivFloor: 31` / `evMode: 'competitive'` apply to *trainer* Pokémon at battle-config build time — they don't touch the player's team. The Stat Tuner is how the player matches that investment on their own side. Under Challenge Mode's ×2 cost multiplier, the investment is deliberately more expensive than the trainer AI gets for free. That's intentional: the AI is balanced against a human who's willing to grind.

### Randomizer

The tuner is orthogonal to randomization. Natures, IVs, and EVs are rolled once at catch time (in `encounter.js` / `trainer.js`) and then owned by the mon. Editing them post-catch doesn't interact with the seed or the randomizer's fairness model. Nuzlocke runs might want to disable the Tuner as a self-imposed rule — `statTuner.enabled: false` handles that.

### Save compatibility

No migration needed. Existing saves have `evs`, `ivs`, `nature` on every party mon already (`cloneParty()` at `src/store/modules/party.js:10` preserves them). The Tuner just exposes mutations that write to fields that already exist.

---

## Alternative Design — Vanilla Consumables

Instead of a single key item, ship the actual Gen 3 / Gen 7 / Gen 8 items as consumables. This is more faithful to the mainline games:

- **Vitamins** (HP Up, Protein, Iron, Calcium, Carbos, Zinc): +10 EV to one stat, cap at 100 EV per stat (the real Gen 3 rule). Sold at department stores.
- **EV berries** (Pomeg, Kelpsy, Qualot, Hondew, Grepa, Tamato): -10 EV to one stat. Grown or gifted, rare.
- **Bottle Caps**: +31 IV to one stat. Post-game only, expensive.
- **Gold Bottle Caps**: all six IVs to 31. Very rare.
- **Mints** (Adamant Mint, Jolly Mint, etc. — 20 flavor-text variants): change effective nature.

Each plugs into the bag's use-on-Pokémon flow in `BagTeamPickScreen.js` (the old `ITEM_EFFECTS` table is gone; vitamins already go through data `applyVitamin`). Every item gets an `apply*Effect(mon, stat?)` function in `src/data/items/`, a `party/APPLY_VITAMIN` (etc.) mutation, and an entry in `OVERWORLD_USABLE` in `BagScreen.js`. Stat-targeted items (pick which stat) need a secondary picker screen between team-pick and apply.

**Why not this:** the item catalog balloons by ~20 items, each needs a sprite/icon, vitamin caps add a special case the Rare Candy flow doesn't model, and the gameplay loop (buy → walk to party → apply → repeat 25× for a full spread) is tedious. The Tuner compresses all of that to one menu.

**When this would be better:** if Spriteworld ever shifts away from POC and wants canonical item pickup economy (sweeping `worlds/kanto/master/maps/` for placed vitamins, trainer drops, TM-style rewards), the consumables approach fits that world better. Both designs can coexist — the Tuner is the convenient version, the consumables are the collection version, and `statTuner.enabled: false` turns off the convenience.

---

## Files to Change / Add

| File | Change |
|---|---|
| `src/data/gameDef.js` | Add `statTuner` to `@typedef`; set default in `worlds/kanto/gameDef.js` |
| `src/data/gameFlags.js` | Add `has_stat_tuner: false` |
| `worlds/kanto/items.js` | Add a Stat Tuner key item (world items live here, not in `bag.js`) |
| `src/store/modules/party.js` | Add `SET_EV`, `SET_IV`, `SET_NATURE` mutations |
| `src/objects/menus/StatTunerPickScreen.js` | **new** — variant of `BagTeamPickScreen` |
| `src/objects/menus/StatTunerEditScreen.js` | **new** — tabbed EV/IV/nature editor |
| `src/objects/PauseMenu.js` | Register `stat-tuner-pick` and `stat-tuner-edit` screens |
| `src/scenes/misc/OverworldUI.js` | Extend `use-key-item` handler for `'Stat Tuner'` |
| `worlds/kanto/master/maps/kanto_inside.json` (Oak's lab; sliced to `worlds/kanto/maps/prof_lab.json`) | Add the post-Champion NPC give-item script |

No changes needed to the battle (battle-pr) or `pokemon-data` packages. Stat calculation already reads `mon.evs`/`mon.ivs`/`mon.nature` at battle build time via `buildMon()`, so tuned values propagate automatically to the next fight.

---

## Implementation Roadmap

### Phase 1 — Plumbing
1. Add `statTuner` to gameDef typedef + `worlds/kanto/gameDef.js` default.
2. Add `has_stat_tuner` to gameFlags.
3. Register the Stat Tuner item in `worlds/kanto/items.js`.
4. Add `SET_EV`, `SET_IV`, `SET_NATURE` mutations (with HP re-derive).

### Phase 2 — Pick screen
5. Create `StatTunerPickScreen.js` (copy `BagTeamPickScreen`, swap action).
6. Register in `PauseMenu`.
7. Wire `use-key-item` handler to open it.

### Phase 3 — Edit screen
8. Create `StatTunerEditScreen.js` with EV/IV/NATURE tabs.
9. Implement EV slider interactions with 510 cap and live cost calc.
10. Implement IV value picker with `ivMinLevel` gate.
11. Implement nature grid with multiplier preview.
12. Commit logic: apply mutations, deduct money, toast confirmation.

### Phase 4 — Unlock flow
13. Add NPC / script in Pallet Lab gated on `has_stat_tuner`.
14. Set `has_stat_tuner` after Champion battle.
15. Playtest the full loop: beat game → receive item → tune a Pokémon → see updated stats in battle.

### Phase 5 — Presets
16. Wire Challenge Mode cost multiplier and `ivMinLevel: 100` override.
17. Wire Assist Mode free-edit override.

---

## Open Questions

- **Per-mon edit history:** should the tuner show "this stat is hyper-trained" or let the player see the original IVs? Probably not — storing original values adds a field for cosmetic benefit only. Destructive edits are consistent with the rest of the game (Rare Candy irreversibly changes level).
- **Box Pokémon:** the pick screen currently only shows party. Should box-stored mons be tunable? Yes, long-term, but needs a fuller box UI first. Scope it out for Phase 1.
- **Refund abuse:** `ev_refund` lets the player spend 200 to raise, then refund 100 to drop, a 100 net loss per cycle. At scale this is just an expensive way to lose money — but if the refund were ever raised above 200, it'd become a money exploit. Keep refund strictly `<` forward cost.
- **Nature change economy:** ₽10,000 is a single fight's worth of prize money at Champion level. Is that too cheap for a full stat re-spread? If so, scale nature cost on `mon.level` (e.g. `level × 500`) so endgame mons cost more to re-nature than early catches. Not load-bearing for MVP; trivial to change later.
- **Key item UX:** should the Tuner also be accessible from the main TEAM screen (as a "Tune" option on each party member) rather than only through BAG → Key → Use? Probably yes in v2; for v1 the key-item route is uniform with how Bicycle works and cheaper to build.
