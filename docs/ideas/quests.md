# Quests — Design Proposal

Status: **partly implemented**. How it works now: [../Quests.md](../Quests.md).

> **Status (2026-12-14):** phases 1, 3, 4 and most of 2 and 5 are in:
> - the registry, store module (`sw_quests`), derived `quest:` flags and `checkOnlyIf` through them;
> - the quest commands, `give_money` / `take_money` / `if_money`, `trade_item`, `if_party_has`, `take_pokemon`, and
>   `if_has_item qty`;
> - objectives, the mon filter and the progress plugin;
> - the pause-screen tracker, QUEST LOG, detail Town Map and banner;
> - `rearm_trainer`, `rematch-teams` and `text-rematch-intro`;
> - the gameDef `quests` switch (off: only story quests run, silently);
> - the world editor's command metadata;
> - Oak's Parcel, converted to a quest.
>
> **Still to do:**
> - `choose_party_mon`, `trade_pokemon` and the trade animation;
> - the bag's key-item hint and the item `quest` field;
> - the VS Seeker;
> - the rest of Kanto's key-item quests (§9);
> - ◄► between Town Maps of different regions on the detail page;
> - the world editor's QuestsEditor and quest-state preview (§11).
>
> File and line references below are to the code as it was when this was written.

This doc describes a quest system built from parts the game already has. The new pieces are:

- **a per-world quest registry** (`worlds/<id>/quests.js`) passed to `registerWorld`;
- **a `quests` Vuex module** saved under its own slot key;
- **derived `quest:` flags**, so existing `if_flag` and `only_if` checks can read quest state;
- **a few new script commands**;
- **a store plugin** that ticks objectives;
- **a quest tracker** on the pause screen, which also shows the current route's Pokémon;
- **a QUEST LOG** pause-menu screen, where you can select a quest to see its giver and receiver on the Town Map.

Scripts stay the way quests reach the world. The registry only describes quests and checks their progress. An NPC
still talks, gives and takes items through Tiled command lists (`src/scriptrunner/`), and calls `quest_advance`
when its part is done.

---

## 1. Overview

Story key items are things you take somewhere, but only Oak's Parcel works that way today. The Card Key, Silph
Scope, Lift Key, Secret Key, Gold Teeth, Tea, S.S. Ticket and Bike Voucher are registered (`worlds/kanto/items.js`)
and do nothing when used. Story progress is tracked only with boolean `gameFlags`, per-map `mapVars` and map
variants. The player has nowhere to see what they were asked to do or where to go.

A quest gives those chains a name, a list of stages and a place on screen. The same model also covers side content
that has no home today: rematches, item trades, in-game Pokémon trades, "show me a Pokémon" requests, and catch or
see goals.

**Goals**
- **Quests are data, not code.** A quest is an entry in a world's `quests.js`, which the world editor can write.
- **Reuse what exists:**
  - key-item `trigger: "item"` scripts (`useItem`, `src/objects/interactables/script.js:153`);
  - `if_has_item`, `remove_item` and `give_item`;
  - the `trainer_defeated_<name>` flags (`src/objects/interactables/trainer.js:41`);
  - `start_battle`'s `battle_result`;
  - `store.subscribe`, the achievements plugin pattern.
- **One model for every kind:** deliveries, using an item at a place, rematches, item trades, Pokémon trades,
  showing a Pokémon, catch/see counts and visiting places.
- **Existing scripts read quest state with no new branch command:** `if_flag quest:<id>`.
- **The player can see their quests:** three on the pause screen, all of them in the QUEST LOG with a Town Map of
  where to go, and a short banner when a quest starts, advances or completes.

**Non-goals (v1)**
- Timed or daily quests that need a real-time clock. Cooldowns count battles or badges only.
- `!` markers over quest givers in the overworld (future work).
- Multiplayer or shared quests.

---

## 2. Quest definition

Each world has its own quests, the way it has its own items: a default-export array in `worlds/<id>/quests.js`,
imported in `worlds/kanto/index.js` next to `items.js` and passed to `registerWorld({ …, quests })`
(`src/worlds/registry.js:5`; `items` is handled at line 38). Order is the order the log lists quests in when
nothing else sorts them.

```js
// worlds/kanto/quests.js
export default [
  {
    id:       'oaks_parcel',
    name:     "Oak's Parcel",
    category: 'story',                          // story | side | rematch | trade
    summary:  'The VIRIDIAN POKé MART clerk asked you to take a parcel to PROF. OAK.',
    giver:    { name: 'MART CLERK', scene: 'KantoPokeMart' },
    receiver: { name: 'PROF. OAK',  scene: 'KantoProfessorLab' },
    requires: { kind: 'flag', flag: 'has_pokemon' },
    stages: [
      { text: 'Take the parcel to PROF. OAK in PALLET TOWN.',
        objectives: [{ kind: 'deliver', item: 'oaks_parcel', to: 'PROF. OAK' }] },
    ],
    rewards: { flags: { has_pokedex: true }, items: [{ id: 'poke_ball', qty: 5 }] },
  },
  {
    id:         'rematch_bug_catcher_rick',
    name:       'BUG CATCHER RICK wants a rematch',
    category:   'rematch',
    giver:      { name: 'BUG CATCHER RICK', scene: 'KantoRoute2' },
    repeatable: { cooldown: { battles: 10 } },  // offered again 10 battles after completion
    requires:   { kind: 'flag', flag: 'has_boulderbadge' },
    stages: [
      { text: 'Battle RICK again on ROUTE 2.',
        objectives: [{ kind: 'defeat_trainer', trainer: 'route2_bugcatcher_rick', rematch: 1 }] },
    ],
    rewards: { money: 500 },
  },
  {
    id:       'show_abra',
    name:     'Show me an ABRA',
    category: 'side',
    giver:    { name: 'LASS', scene: 'KantoCeruleanCity' },
    stages: [
      { text: 'Show the girl in CERULEAN CITY an ABRA of level 10 or more.',
        objectives: [{ kind: 'show_pokemon', filter: { species: 63, minLevel: 10 } }] },
    ],
    rewards: { items: [{ id: 'tm_20' }] },
  },
];
```

(The Route 2 and Cerulean scene keys and the trainer name are examples, not checked against the maps.)

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Unique within the world. Used in commands, flags and the save. |
| `name` | string | Shown in the tracker, the log and the banner. |
| `category` | string | `story`, `side`, `rematch` or `trade`. Sets the log's icon or letter. |
| `summary` | string | One line, shown in the log's message box. |
| `giver` | location | Who gives the quest, and where (§2.1). |
| `receiver` | location | Who it ends with. Optional; a stage's own `receiver` wins. |
| `hidden` | bool | Not listed until started. Default `false`. |
| `requires` | objective | A prerequisite in the same shape as an objective (§3). Makes the quest *available*. |
| `stages[]` | array | In order. Each has `text`, `objectives[]`, and optionally `receiver`, `auto` and `onEnter`. |
| `stages[].auto` | bool | Advance by itself once every objective is met (§8). Otherwise the NPC's script advances it. |
| `stages[].onEnter` | commands | A command list run when the stage starts (e.g. to set a flag or give an item). |
| `rewards` | object | `money`, `items[]`, `pokemon[]` (gift specs) and `flags{}`, granted by `quest_complete`. |
| `repeatable` | object | `{ cooldown: { battles?, badge? } }`. Without it, a quest can be done once. |

### 2.1 Locations

`giver` and `receiver` are `{ name, scene, anchor? }`. `scene` is a scene key from the world's `MAP_REGISTRY`;
`anchor` is an optional Tiled anchor, so an outdoor spot can be pinned more closely than the whole route.

They are placed on the Town Map the way the Pokédex AREA page places an encounter map:

1. a town or route zone (`townMapFor`, `src/utilities/townMap.js:22`);
2. else the cave or building landmark the scene belongs to (`landmarkFor`, `src/utilities/townMap.js:112`);
3. else the name only.

That logic is the private `placeOf` in `src/objects/menus/pokedexArea.js:87`. Export it as
`placeOfScene(scene, townMaps)` so the Pokédex and the quest log share it rather than copy it.

---

## 3. Objective kinds

Each kind is a pure predicate in `src/quests/objectives.js`. It takes a state snapshot
`{ flags, mapVars, bag, party, box, pokedex, money, quests }` and returns `{ done, progress, goal }`, which the
tracker and the log show as `3/5`.

A kind is either:
- **auto:** the plugin (§8) marks it done as the state changes; or
- **scripted:** it needs a conversation, so the NPC's script calls `quest_advance`. The predicate still decides
  whether the NPC may: `if_quest ready` branches on it.

| Kind | Auto / scripted | Done when | Builds on |
|---|---|---|---|
| `deliver` `{item, qty?, to}` | scripted | the item is in the bag; the NPC's script removes it | `if_has_item`, `remove_item`, `bagItemCount` (`src/store/modules/bag.js:24`) |
| `use_item_at` `{item, map, trigger}` | scripted | a `trigger: "item"` object's script calls `quest_advance` | `useItem` (`script.js:153`) |
| `have_item` `{item, qty}` | auto | `bagItemCount ≥ qty` | the bag store |
| `trade_item` `{give: {item, qty}, get: {item, qty}}` | scripted | the `trade_item` command ran | bag mutations |
| `show_pokemon` `{filter}` | scripted | a party Pokémon matches the filter | `monFilter.js` (below) |
| `trade_pokemon` `{want: filter, give: giftSpec}` | scripted | the `trade_pokemon` command ran | `give_pokemon` and `giftOt` (`src/utilities/tid.js:28`) |
| `defeat_trainer` `{trainer, rematch?}` | auto | `trainer_defeated_<name>` is set, or the rematch win count is reached (§7) | `trainer.js:41` |
| `win_battle` | scripted | `start_battle`, then `if_var battle_result`, then `quest_advance` | `commands/battle.js` |
| `catch` / `see` `{count, species?}` | auto | the counts in `pokedex.state.entries` | `src/store/modules/pokedex.js` |
| `visit` `{flag}` / `flag` `{flag, value}` | auto | a `visited_*` flag or any flag has the value | `gameFlags` |
| `money` `{amount}` | auto | `game.money ≥ amount` | `game/ADD_MONEY` |

`catch` and `see` read `pokedex.state.entries`, the player's real progress. They don't read the `entries` getter,
which shows every species while `debug_fill_pokedex` is on (`pokedex.js:30`).

**Mon filter.** `src/quests/monFilter.js` is a pure `matchesMon(mon, filter)`. It takes `species`, `minLevel`,
`maxLevel`, `shiny`, `nature`, `gender`, `ability`, `knowsMove`, `heldItem`, `nickname`, `ownOt` and `notFainted`.
- `ownOt` compares against `playerOt` (`src/utilities/tid.js:17`).
- `shiny` uses `monIsShiny` (`src/utilities/monInfo.js:28`), because the stored Pokémon has no shiny field.

Achievements can share the predicates and the filter.

---

## 4. State and saving

A new Vuex module, `src/store/modules/quests.js`:

```js
state: {
  byId: {},     // { [questId]: { status: 'active'|'done'|'failed', stage, progress: {}, times,
                //                startedAt, updatedAt, doneAt, cooldown } }
  tracked: [],  // up to 3 quest ids pinned to the pause-screen tracker (§10.1)
  trainers: {}, // { [trainerName]: { armed, wins } } rematch state (§7)
}
```

- **Mutations:** `START`, `ADVANCE { id, stage? }`, `COMPLETE`, `FAIL`, `SET_PROGRESS`, `TRACK`, `UNTRACK`,
  `ARM_TRAINER`, `TRAINER_WON`, `LOAD` and `RESET`. Completing or failing a quest untracks it.
- **Getters:**
  - `status(id)`: `'none'`, `'available'`, `'active'`, `'done'` or `'failed'`;
  - `active` and `completed`, newest first, for the log's two tabs;
  - `available`: requirement met, not started (or repeatable and off cooldown);
  - `trackerQuests`: the tracked quests, topped up to three with the most recently updated active ones.
- **Saving:** add `sw_quests` to `SLOT_KEYS` (`src/store/index.js:18`) and to `saveGame`, `loadGame` and `RESET` in
  the same file. `LOAD` treats a missing key as empty, so older saves load and `SAVE_FORMAT` (line 17) stays 2.
- **Cooldowns:** the plugin counts battles won, and badges come from the badge flags. There is no step counter yet
  (`docs/gen3-requirements.md:578` plans one); step cooldowns can use it once it exists.

---

## 5. Reading quest state from scripts and `only_if`

Two derived flags go into `DERIVED_FLAGS` (`src/scriptrunner/commands/flags.js:7`), which `readFlag` already
consults:

- `quest:<id>`: `'none'`, `'available'`, `'active'`, `'done'` or `'failed'`;
- `quest:<id>:stage`: the current stage number.

`DERIVED_FLAGS` is keyed by exact name today, so `readFlag` gains a prefix match for `quest:`.

**Prerequisite fix.** `checkOnlyIf` (`src/utilities/tiles.js:110`) reads `gameFlags` directly, so derived flags are
invisible to it (`player_gender` included). It should go through the same `readFlag`. After that, NPCs, warps,
items and triggers can appear or vanish with quest state, using the `in` / `nin` operators it already has:

```json
{ "type": "flag", "key": "quest:silph_scope", "op": "in", "value": ["active", "done"] }
```

---

## 6. New script commands

Each command is added the way `warp_to_variant` was:
- a handler in `src/scriptrunner/commands/quests.js`, added to `HANDLERS`;
- `KNOWN_COMMANDS` and `REQUIRED` in `src/scriptrunner/normalize.js`;
- a `cmd-*` class and a `command-list` enum entry in `worlds/_base/tileset/objecttypes.json` and
  `spriteworld.tiled-project` (`schema.test.js` enforces both);
- in worldeditor, a `commandMeta.js` category, description and required fields, plus a `cmdSummary` case;
- a section in `docs/scriptables.md`.

### 6.1 Quest flow

| Command | Fields | Does |
|---|---|---|
| `quest_start` | `quest` | `START`, unless the quest is active or done (a repeatable quest off cooldown starts again). Shows the "New quest" banner and runs stage 0's `onEnter`. |
| `quest_advance` | `quest`, `stage?` | Moves to the next stage, or the given one, and shows the banner. After the last stage it completes the quest. |
| `quest_complete` | `quest` | Grants the rewards (`game/ADD_MONEY`, `bag/PICKUP` with the item-get fanfare, `party/ADD_POKEMON`, `game/PATCH_FLAGS`) and shows the banner. |
| `quest_fail` | `quest` | `FAIL`. |
| `if_quest` | `quest`, `status?`, `stage?`, `ready?`, `then`, `else` | Branches. `ready` means the current stage's objectives are met, so an NPC can say "You don't have it yet!". |

Oak's Parcel as a quest:

```json
[
  { "type": "if_quest", "quest": "oaks_parcel", "ready": true,
    "then": [
      { "type": "dialog", "text": "Oh, that's the custom POKé BALL I ordered!" },
      { "type": "remove_item", "item": "oaks_parcel" },
      { "type": "quest_complete", "quest": "oaks_parcel" }
    ],
    "else": [{ "type": "dialog", "text": "Hello! How is your POKéMON?" }] }
]
```

### 6.2 Commands the quest kinds need

Each is useful on its own, outside quests.

| Command | Fields | Does |
|---|---|---|
| `if_has_item` (extended) | adds `qty` | Checks a count with `bagItemCount`. |
| `give_money` / `take_money` / `if_money` | `amount` | `game/ADD_MONEY` up or down, and a branch on the balance. |
| `trade_item` | `give`, `give_qty`, `get`, `get_qty`, `yes`, `no` | Checks the bag, removes, gives with the fanfare. Runs `no` when the player is short. |
| `choose_party_mon` | `filter?`, `var`, `text` | Opens the party picker (TeamScreen's pick mode, as `BagTeamPickScreen` uses it). Sets map var `var` to the slot, or -1 on cancel. |
| `if_party_has` | `filter`, `var?`, `then`, `else` | Finds the first matching party Pokémon without asking. For "show me" quests. |
| `take_pokemon` | `slot_var` | Removes that Pokémon with a new `party/REMOVE` mutation. Refuses the last healthy one. |
| `trade_pokemon` | `want` (filter), `give` (species, level, nickname, `from` OT, held item), `yes`, `no` | Choose, confirm, take, then `give_pokemon` with the fixed OT, then `pokedex/SEE` and `pokedex/CATCH`. A trade animation can come later. |
| `rearm_trainer` | `trainer`, `team?` | Arms a rematch (§7). |

### 6.3 Fixes made first

These were found while researching, and quest scripts would run into them. All are done (2026-12-13):

- **Done.** `cmd-if_party_count` declared `comparison`, but the handler read `op`. The handler now reads
  `comparison` (`src/scriptrunner/commands/pokemon.js`); `op` is no longer read.
- **Done.** `cmd-yes_no` declared `else`, but the handler reads `no`. The class now declares `no`
  (`worlds/_base/tileset/objecttypes.json`, `spriteworld.tiled-project`).
- **Done.** `give_pokemon`, `give_starter` and evolution now mark the species caught in the Pokédex (`markOwned` in
  `pokemon.js`; `commitEvolution` in `src/battle/toBattleConfig.js`, used by both evolution paths in OverworldUI).
  A trade must do the same.
- **Kept, documented.** `set_flag` stores a boolean (`flags.js`). Quests don't need number flags, because they keep
  their own state; `docs/scriptables.md` says so.
- **Done.** A world's `flags.js` is loaded: `registerWorld({ flags })` adds it over the game's base flags
  (`registerWorldFlags` / `defaultGameFlags` in `src/data/gameFlags.js`), and a new game starts from the merge.

---

## 7. Rematches

Today `trainer_defeated_<name>` is permanent, and the VS Seeker is registered with no handler
(`docs/gen3-requirements.md:76`).

- **Trainer properties:** `rematch-teams`, a list of teams (tier 1, 2 …), and an optional `rematch-text-intro`.
- **State:** `quests.trainers[name] = { armed, wins }` keeps the rematch state. The original flag keeps meaning
  "first beaten", so story scripts that test it keep working.
- **`trainer.js`:**
  - an armed trainer counts as undefeated in the `init()`, interact and spot checks (`trainer.js:42`, `:177`);
  - a win commits `TRAINER_WON`, which adds to `wins` and disarms;
  - the team is `rematch-teams[min(wins, n - 1)]`, with prize money from the same formula.
- **Arming:**
  - `rearm_trainer` from any script (a phone call, an NPC);
  - `quest_start` of a `rematch` quest arms the trainer it names;
  - later, the VS Seeker's `onUse` arms beaten trainers on screen.
- **Objective:** `defeat_trainer` with `rematch: n` is done at `wins ≥ n`.

---

## 8. Progress plugin

`src/store/plugins/quests.js`, the same shape as [achievements.md](achievements.md) §4:

- It uses `store.subscribe` on `bag/*`, `party/*`, `pokedex/*`, `game/PATCH_FLAGS`, `game/ADD_MONEY` and
  `quests/TRAINER_WON`.
- For each active quest it evaluates the current stage's **auto** objectives and commits `SET_PROGRESS` when a
  count changes.
- When every objective of a stage marked `auto: true` is met, it advances the quest. Other stages wait for the NPC.
- It emits `quest-updated` on the EventBus, for the banner and an open log.
- It counts battles won, for cooldowns.

---

## 9. Key items as quests (Kanto)

Each story key item becomes a quest. The items are the world's own classes in `worlds/kanto/items/`.

| Item | Picked up at | Taken to | How | Reward / unlock |
|---|---|---|---|---|
| Oak's Parcel | Viridian Poké Mart (already a chain: `poke_mart.json`, `prof_lab.json`) | Prof. Oak | convert to `quest_start` / `quest_complete` | Pokédex, Poké Balls |
| Tea | Celadon Mansion | Saffron gate guards | `deliver` | the guards' `only_if` reads `quest:tea` done |
| S.S. Ticket | Bill | Vermilion dock sailor | `deliver`, kept and shown | boards the S.S. Anne |
| Bike Voucher | Fan Club chairman | Cerulean Bike Shop | `deliver` | Bicycle (`has_bike`) |
| Card Key | Silph Co. 5F | Silph Co. doors | `use_item_at`, or door `only_if` | the doors open |
| Silph Scope | Rocket Hideout B4F | Pokémon Tower ghost | `use_item_at`; the ghost battle is gated | Marowak revealed |
| Lift Key | Rocket Hideout | the lift | `use_item_at` | the lift works |
| Secret Key | Pokémon Mansion B1F | Cinnabar Gym door | `use_item_at` | the gym opens |
| Gold Teeth | Safari Zone | the Warden | `deliver` | HM04 Strength (`has_strength`) |
| Poké Flute | Mr. Fuji | Snorlax | already a map script; wrap it in a quest | the route opens |

- **Bag hint.** When a key item has no use, `useKeyItem` shows "This isn't the time to use that!"
  (`src/utilities/keyItemUse.js:57-64`). If the item belongs to an active quest, show the quest's stage text
  instead, e.g. "Take this to PROF. OAK in PALLET TOWN."
- **`quest` field on items.** A key item can name its quest (`quest: 'oaks_parcel'`), as a new optional field on
  data's `BaseItem` (documented in data's `docs/items.md`). The bag's description then adds the stage text.

---

## 10. Screens

### 10.1 Tracker on the pause screen

When the pause menu is open, its column is on the right (`MX = 612`, `MW = 170`,
`src/objects/common/constants.js`), and the overworld shows to the left of it. The tracker fills that space with two
windows, built with `kitWindow` / `KitPanel` in the menu theme, so `refreshTheme()` re-skins them. The tracker hides
when a sub-screen opens and comes back on return to the main menu.

**Active quests (three rows).**
- Each row has the quest name, its current stage text (one line, cut short with `…`), and the objective progress as
  `2/5` with a small bar.
- The three rows are `trackerQuests`: the quests the player pinned in the log, topped up with the most recently
  started or advanced active quests.
- With no active quests, one dim row: "No active quests".

**Pokémon on this route.**
- One cell per species the encounter tables here can give.
- **Unseen species** show the unknown icon, `pokemonIcon(0)`: the same "?" the Pokédex list uses
  (`src/objects/menus/PokedexScreen.js:266`). **Seen species** show their icon. **Caught species** add the small
  caught ball, as in the Pokédex list.
- The cells grouped under how they are met: GRASS, CAVE, WATER, FISHING, ROCK SMASH, HEADBUTT
  (`ENCOUNTER_METHODS`, `src/utilities/encounterMethods.js`, shared with the Pokédex's AREA page). *(Built this way;
  the first draft had method letters under each cell.)*
- The header is the place name. On a map with no wild Pokémon it reads "No wild POKéMON here".
- **Which tables:** `mapEncounterTables(MAP_REGISTRY[sceneKey])` (`src/utilities/encounterTables.js:57`), narrowed
  to the table that applies where the player stands: the `location` object they are inside, else the map's own.
  That is the choice `src/objects/interactables/encounter.js:92` makes when it rolls an encounter.
- **Seen and caught** come from `pokedex.state.entries`, not the debug-filled getter, so a "?" is always true.
  Without `has_pokedex`, which also hides the POKéDEX menu entry, every cell is "?".
- **Pure helper:** `routeEncounters(mapJson, location, entries)` returns
  the groups, `[{ key, label, cells: [{ species, id, seen, caught }] }]`. It lives in `src/objects/menus/routeEncounters.js` and is tested without
  Phaser. This half of the tracker needs no quests and can ship first.

### 10.2 QUEST LOG

- **Menu entry:** a new `quests` key in `MENU_KEYS` / `MENU_LABELS` (`src/objects/PauseMenu.js:22-23`), labelled
  `QUEST LOG` and placed after BAG. `_activeItems` shows it once any quest has been accepted.
- **Screen:** `src/objects/menus/QuestLogScreen.js`, on `KitPanel`, with two tabs (`TabCursor`):
  - **ACCEPTED:** active quests, newest first. Pinned ones carry a pin mark.
  - **COMPLETED:** finished quests, newest first. A repeatable quest shows how often it was done (`×3`). Failed
    quests are listed here too, dimmed and marked FAILED.
- **Rows:** the category icon or letter, the name, and the giver's place.
- **Message box:** the summary of the quest under the cursor.
- **Keys:**
  - ▲▼ move;
  - ◄► switch tabs;
  - Z opens the quest;
  - START or SELECT pins or unpins it for the tracker (three at most; a full tracker says so);
  - X goes back.

### 10.3 Quest detail

Selecting a quest opens its detail, in the same frame as the Pokédex entry pages.

**Left column:**
- the name and category;
- the giver, with name and place: `MART CLERK — VIRIDIAN CITY`;
- the receiver of the current stage;
- finished stages, dimmed, then the current stage's text;
- the objective checklist: ✓, or `2/5` with a bar;
- the rewards, once the quest is done.

**Right column: a Town Map.**
- It is drawn the way the Pokédex AREA page draws one (`PokedexScreen.js:435-470`: `townMapBounds`, then
  `areaMarks`).
- Two marks in different colours: **G** for the giver and **R** for the receiver. When both are in the same place
  there is one mark. The player's own position comes from `locatePlayer` (`src/utilities/townMap.js:142`).
- A legend under the map: `G GIVER  R RECEIVER  ● YOU`.
- When a place isn't on any Town Map (an interior with no landmark), its name is written instead, like the AREA
  page's "AREA UNKNOWN".
- When the giver and the receiver are on different Town Maps (two regions), ◄► switches between them.
- **Pure helper:** `questMarks(quest, stage, townMaps)` returns
  `[{ role: 'giver' | 'receiver', squares, label, townMap }]`. It lives in `src/quests/questMarks.js`, uses
  `placeOfScene` (§2.1) and is tested without Phaser.

### 10.4 Banner

A small window at the top of the screen says "New quest", "Quest updated" or "Quest complete" with the quest's
name. `OverworldUI` shows it on `quest-updated`. The achievements toast can share it.

### 10.5 Wiring

Follow the "add a screen" steps the other pause screens used:
- `PauseMenu`: the constructor, `_transitionTo`, the navigation cases and `showSubScreen`;
- the tracker, built with the main panel (`_rebuildMainPanel`) and hidden in `_transitionTo`;
- `OverworldUI._handleMenuConfirm`;
- `src/data/startPauseScreen.js`, so tests and screenshots can open the log directly;
- `src/objects/menus/kitScreens.test.js`;
- `shots/ui.shots.js`: the main menu with the tracker, both log tabs and a quest detail, in each theme;
- `docs/MenuThemes.md`, "What uses the kit".

---

## 11. World editor

- **Command metadata:** a "Quests" category in `utils/commandMeta.js` for the new commands, with `cmdSummary` cases.
  `commandMeta.test.js` requires a category and a description for every `cmd-*` class.
- **Quest picker:** a `quest` field in the command card, listing the world's quests, like `FieldSearchSelect`.
- **Quests editor tab:**
  - the server, Tauri and `api.js` gain `getQuests` / `putQuests`, which pass the raw `source`, as the other data
    file editors do (all three places: `api.js`, `server/worldsApi.js`, `src-tauri/src/commands.rs`);
  - `utils/questsSource.js` reads and patches the file with `utils/jsSource.js`. It finds the default-export array,
    reads it with `readArray` / `readObject`, and patches one quest at a time with `patchObjectSource` /
    `applyEdits`, so comments and formatting elsewhere are kept. It has a byte-for-byte round-trip test;
  - `components/QuestsEditor.vue`, a `WorldTabBar` tab and the `App.vue` window wiring. It has a giver and receiver
    scene picker.
- **Map preview:** `if_flag` and `only_if` on `quest:<id>` flags are followed (`utils/scriptSimulator.js`), with a
  quest-state picker next to the variant picker.

---

## 12. Phases

1. **Foundations:**
   - the registry and `registerWorld({ quests })`;
   - the `quests` store module and `sw_quests`;
   - the derived `quest:` flags, and `checkOnlyIf` reading through `readFlag`;
   - `quest_start`, `quest_advance`, `quest_complete` and `if_quest`;
   - Oak's Parcel converted, as the first quest.
2. **Gap commands:** `if_has_item` qty, the money commands, `trade_item`, `if_party_has`, `choose_party_mon`,
   `take_pokemon` and `trade_pokemon` (the §6.3 fixes are already done).
3. **Objectives and the plugin:** `objectives.js`, `monFilter.js`, `src/store/plugins/quests.js` and auto stages.
4. **Screens:**
   - the route-Pokémon half of the tracker (needs no quests, so it can come first);
   - the quest half of the tracker;
   - the QUEST LOG with its two tabs;
   - the quest detail with its Town Map;
   - the banner.
5. **Rematches:** `rearm_trainer`, `rematch-teams`, the `trainer.js` changes and one rematch quest. The VS Seeker
   comes after.
6. **Kanto content:** the key-item quests from §9, one in-game trade, one show-a-Pokémon quest and one item trade.
7. **World editor:** the command metadata, then the quests editor.

---

## 13. Testing

- **Unit:**
  - the objectives and the mon filter;
  - `routeEncounters`: seen, caught and "?" cells, and a `location` table winning over the map's own;
  - `questMarks` and `placeOfScene`: a zone, a landmark, a name only, and a giver and receiver in one place giving
    one mark;
  - `trackerQuests`: pinned first, then topped up by most recent;
  - the quests store: start, advance, complete, a repeat after its cooldown, and `LOAD` of a save with no
    `sw_quests`;
  - each command handler, after the existing `commands/*.test.js`;
  - `schema.test.js` and `normalize.test.js`;
  - worldeditor's `commandMeta.test.js` and `kantoScripts.test.js`.
- **Integration:** a Kanto quest run through `ScriptRunner` from `quest_start` to its rewards.
- **Screens:** `kitScreens.test.js` and screenshots.
- **End to end:** a Playwright run that delivers Oak's Parcel and checks the log.

---

## 14. Summary of files to change

- **New, character:**
  - `src/quests/{registry,objectives,monFilter,questMarks}.js`;
  - `src/store/modules/quests.js` and `src/store/plugins/quests.js`;
  - `src/scriptrunner/commands/quests.js`, plus the trade and money commands;
  - `src/objects/menus/{QuestLogScreen,QuestTracker,routeEncounters}.js`;
  - `worlds/kanto/quests.js`.
- **Changed, character:**
  - `src/worlds/registry.js`, `worlds/kanto/index.js`, `src/store/index.js`;
  - `src/scriptrunner/{index,normalize}.js` and `commands/{flags,items,pokemon,dialogue}.js`;
  - `src/utilities/tiles.js`, `src/utilities/keyItemUse.js`;
  - `src/objects/interactables/trainer.js`;
  - `src/objects/PauseMenu.js`, `src/objects/menus/pokedexArea.js` (export `placeOfScene`),
    `src/scenes/misc/OverworldUI.js`, `src/data/startPauseScreen.js`;
  - `src/objects/menus/kitScreens.test.js`, `shots/ui.shots.js`;
  - docs: `scriptables.md`, `map_building.md`, `MenuThemes.md`, `gen3-requirements.md`, `worlds.md`.
- **world-base:** `tileset/objecttypes.json` and `spriteworld.tiled-project`.
- **data:** an optional `quest` field on `BaseItem` (`docs/items.md`).
- **worldeditor:** `utils/commandMeta.js`, `utils/scriptSimulator.js`, `utils/questsSource.js`,
  `components/QuestsEditor.vue`, `WorldTabBar.vue`, `App.vue`, `api.js`, `server/worldsApi.js`,
  `src-tauri/src/commands.rs`.

---

## 15. Open questions and future work

- **Story quests in the log:** proposed yes, all of them, with `hidden` for surprises.
- **Rewards in the detail before completion:** shown for side quests, hidden for story quests?
- **Failing quests:** `quest_fail` exists, but nothing fails by itself in v1.
- **Daily quests** need a clock. The day/night `TimeOverlay` exists; this comes later.
- **`!` markers** over quest givers in the overworld.
- **Sharing** the predicates and the mon filter with achievements.
- Quest-related flag defaults live in the world's `flags.js`, which the game now loads (§6.3).
- **A trade animation scene** in the battle repo, like `EvolutionScene`.
