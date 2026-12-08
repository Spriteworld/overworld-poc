# Achievements — Design Proposal

Status: **proposal**, not yet implemented.

> **Status (2026-12-07):** still not implemented. Line numbers below were updated to the current code. There is no
> `src/store/plugins/` folder yet. `battle-complete` is emitted by battle-pr's `BattleScene` with a BattleResult
> (`result.outcome`, `result.catches`; battle-pr [Integration.md](../../../battle-pr/docs/Integration.md)).

This doc describes how achievements could be bolted onto the existing systems without invasive changes: one new Vuex mutation, one new store plugin, one new registry module, and one new pause-menu screen.

---

## 1. Overview

Achievements are **per-save, one-shot unlocks** surfaced via a toast on unlock and listed on a pause-menu screen. They are cosmetic — no gameplay effects, no rewards beyond the entry itself.

**Goals**
- Zero changes to the save format beyond a single new field on the `game` module.
- Conditions expressed as pure predicates over a state snapshot; no imperative "achievement-aware" code inside gameplay systems.
- Scripted unlocks fall out for free — a script can set a flag, a predicate can read it.

**Non-goals**
- No cross-save meta-progression.
- No external leaderboards / syncing.
- No tiered achievements or progress bars in v1 (future work).

---

## 2. Achievement definition

A flat JS registry at `src/data/achievements.js` exports an ordered array of definitions. Order is the UI display order.

```js
// src/data/achievements.js
export const ACHIEVEMENTS = [
  {
    id:          'first_starter',
    name:        'Choose Your Partner',
    description: 'Received your first Pokémon from Prof. Oak.',
    hidden:      false,
    condition:   (s) => s.party.list.length > 0,
  },
  {
    id:          'first_trainer_win',
    name:        'First Blood',
    description: 'Defeated your first trainer.',
    hidden:      false,
    condition:   (s) => Object.keys(s.game.gameFlags)
                         .some(k => k.startsWith('trainer_defeated_') && s.game.gameFlags[k]),
  },
  {
    id:          'seen_50',
    name:        'Eyes on the Prize',
    description: 'Encountered 50 different species.',
    hidden:      false,
    condition:   (s) => Object.values(s.pokedex.entries)
                         .filter(e => e.seen).length >= 50,
  },
  {
    id:          'first_shiny',
    name:        'One in a Few Thousand',
    description: 'Encountered a Shiny Pokémon.',
    hidden:      true,  // name shown as "???" until unlocked
    condition:   (s) => !!s.game.gameFlags.shiny_seen,
  },
];
```

**Fields**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string | ✅ | Stable key stored on the save. Never rename in-place — migrate instead. |
| `name` | string | ✅ | Display name. |
| `description` | string | ✅ | One-line description shown under the name. |
| `hidden` | boolean | — | If true, name and description read `???` until unlocked. Default `false`. |
| `condition` | `(state) => boolean` | ✅ | Pure predicate. Called with a snapshot of `{ game, party, pokedex, bag, overworld }`. Must be cheap — runs on every flagged mutation. |

---

## 3. State & persistence

Store unlocked achievements on the `game` Vuex module at `src/store/modules/game.js`.

**State extension**
```js
// src/store/modules/game.js — inside state()
unlockedAchievements: [], // [{ id: string, unlockedAt: number }]
```

**New mutation**
```js
UNLOCK_ACHIEVEMENT(state, { id }) {
  if (state.unlockedAchievements.some(a => a.id === id)) return;
  state.unlockedAchievements.push({ id, unlockedAt: Date.now() });
},
```

**Save integration** — add one line to the `sw_game` blob in the `saveGame` action at `src/store/index.js:126–165`:
```js
unlockedAchievements: state.game.unlockedAchievements,
```
And one branch inside the `LOAD` mutation at `src/store/modules/game.js:159–184`:
```js
if (saved.unlockedAchievements != null) state.unlockedAchievements = saved.unlockedAchievements;
```

The five-key localStorage split already covers us — no new save key.

---

## 4. Trigger hooks

A single `store.subscribe` in a new plugin watches for the mutations below and, on any hit, iterates locked achievements and runs their `condition` predicate. Predicates are pure; each runs in O(1)–O(party size) time.

| Hook | Source | Useful for |
|------|--------|-----------|
| `battle-complete` Phaser event | emitted by battle-pr `BattleScene`; OverworldUI listens at `src/scenes/misc/OverworldUI.js:330` | win/lose/catch counters, "defeat first trainer" |
| `pokedex/SEE` / `pokedex/CATCH` mutations | `src/store/modules/pokedex.js:25,33` | species-count achievements |
| `game/PATCH_FLAGS` mutation | `src/store/modules/game.js:128` (driven by `cmd-set_flag`) | story-flag gated unlocks |
| `game/ADD_MONEY` mutation | `src/store/modules/game.js:141` | money thresholds |
| `party/SYNC_AFTER_BATTLE` mutation | `src/store/modules/party.js:203` | level milestones, "full team" |

**Plugin sketch** — `src/store/plugins/achievements.js`:

```js
import { ACHIEVEMENTS } from '@Data/achievements.js';

const TRIGGER_TYPES = new Set([
  'game/PATCH_FLAGS', 'game/ADD_MONEY',
  'pokedex/SEE', 'pokedex/CATCH',
  'party/SYNC_AFTER_BATTLE',
]);

export default function achievementsPlugin(gameEvents) {
  return store => {
    const check = () => {
      const unlocked = new Set(store.state.game.unlockedAchievements.map(a => a.id));
      for (const a of ACHIEVEMENTS) {
        if (unlocked.has(a.id)) continue;
        if (a.condition(store.state)) {
          store.commit('game/UNLOCK_ACHIEVEMENT', { id: a.id });
          gameEvents.emit('achievement-unlock', { id: a.id, name: a.name });
        }
      }
    };
    store.subscribe(m => { if (TRIGGER_TYPES.has(m.type)) check(); });
    // battle-complete isn't a Vuex mutation — hook the event bus too
    gameEvents.on('battle-complete', check);
  };
}
```

---

## 5. Unlock flow

1. A trigger fires → plugin iterates locked achievements.
2. A predicate returns true → `commit('game/UNLOCK_ACHIEVEMENT', { id })`.
3. Plugin emits `achievement-unlock` on the Phaser `game.events` bus (Vuex → Phaser bridge, same shape as the existing `toast` event consumed at `src/scenes/misc/OverworldUI.js:201`).
4. `OverworldUI` listens and forwards to the existing toast: `this.game.events.emit('toast', 'Achievement Unlocked: ' + name)`. Toast helper at `src/utilities/toast.js` — no new UI component needed.

Adding the listener to `OverworldUI` is a two-line change near its other `game.events` subscriptions (`_onGameEvent`, `src/scenes/misc/OverworldUI.js:190–264`).

---

## 6. Menu integration

Add an **Achievements** entry to the pause menu, mirroring the existing screen classes in `src/objects/menus/` (e.g. `PokedexScreen.js`, `BagScreen.js`, `TeamScreen.js`).

**Steps**
1. Create `src/objects/menus/AchievementsScreen.js` following the structural pattern of `PokedexScreen.js`. The screen should:
   - Read `ACHIEVEMENTS` from the registry.
   - Read `state.game.unlockedAchievements` from the store.
   - For unlocked entries, render name + description.
   - For locked `hidden: true` entries, render `???`.
   - For locked `hidden: false` entries, render name in a dimmed style with description hidden or greyed.
2. Register the screen in `PauseMenu.js`:
   - Add `'achievements'` to `MENU_KEYS` at `src/objects/PauseMenu.js:22`.
   - Instantiate the screen alongside `teamScreen`, `pokedexScreen`, `bagScreen`.
   - Add a `case 'achievements':` branch to `_transitionTo` at `src/objects/PauseMenu.js:189`.
   - Add nav cases to the up/down/select handlers nearby (same pattern as pokedex/bag).

---

## 7. Scripted unlocks

Some unlocks don't fall out of numeric state — "talked to the old man," "beat the first gym." Cover these by having the existing `cmd-set_flag` command set a sentinel flag, and an achievement's `condition` read it:

```json
{ "cmd": "set_flag", "key": "achievement_beat_brock", "value": true }
```

```js
{
  id: 'beat_brock',
  name: 'Rock Steady',
  description: 'Defeated Brock at Pewter City Gym.',
  condition: (s) => !!s.game.gameFlags.achievement_beat_brock,
}
```

No new scriptrunner command required. `cmd-set_flag` is documented at `docs/scriptables.md` and implemented at `src/scriptrunner/commands/flags.js:14`.

---

## 8. Example registry entry with a composite predicate

```js
{
  id:          'kanto_master',
  name:        'Kanto Master',
  description: 'Caught all 151 Gen 1 Pokémon and hit level 50 on at least one.',
  hidden:      false,
  condition: (s) => {
    const caught = Object.entries(s.pokedex.entries)
      .filter(([id, e]) => e.caught && Number(id) <= 151).length;
    const hitFifty = s.party.list.some(p => (p.level ?? 0) >= 50);
    return caught === 151 && hitFifty;
  },
}
```

---

## 9. Open questions / future work

- **Icons** — entries could carry an `icon` key referencing a tileset frame. Out of scope for v1; the menu can use a generic medal glyph.
- **Progress bars** — tiered achievements ("catch 10 / 50 / 151") could expose a `progress(state)` returning a 0–1 value. Not in v1.
- **Sort order in UI** — v1 uses registry order. A future rev could group by category or sort unlocked entries to the top.
- **Condition changes across builds** — if a condition definition tightens in a later build, already-unlocked entries stay unlocked; newly-evaluated locked ones use the new rule. Re-evaluation on `loadGame` covers the case where a player already satisfies a new achievement at load time.
- **Scripted-flag collision** — namespace sentinel flags with `achievement_` so they don't collide with story flags.
