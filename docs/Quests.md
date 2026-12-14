# Quests

A quest is a piece of plain data: who gives it and where, its stages and their objectives, and what it gives on
completion. Map scripts move it on with `quest_start` / `quest_advance` / `quest_complete` (see
[scriptables.md](scriptables.md) "Quests"). The store keeps where the player is in each quest and saves it per
slot. The pause menu shows the quests the player follows, and its QUEST LOG lists every quest accepted and
completed. The design and the work still to do are in [ideas/quests.md](ideas/quests.md).

| What | Where |
|---|---|
| A world's quests | `worlds/<id>/quests.js`, passed as `registerWorld({ quests })` |
| Registry (pure) | `src/quests/registry.js`: `registerQuests`, `getQuest`, `questCategory`, `questRuns` |
| Objectives (pure) | `src/quests/objectives.js`; Pokémon filter `src/quests/monFilter.js` |
| Rematches (pure) | `src/quests/rematch.js` |
| Player's progress | `src/store/modules/quests.js`, saved as `sw_quests` |
| Auto stages, banner events | `src/store/plugins/quests.js` |
| Script commands | `src/scriptrunner/commands/quests.js` (+ `if_party_has` / `take_pokemon` in `pokemon.js`, `trade_item` / `if_has_item qty` in `items.js`) |
| Derived flags | `src/utilities/derivedFlags.js`: `quest:<id>`, `quest:<id>:stage`, `quests_enabled` |
| Screens | `src/objects/menus/QuestTracker.js`, `QuestLogScreen.js`; banner text `src/quests/banner.js` |
| Town Map marks | `src/quests/questMarks.js`, on `placeOfScene` (`src/objects/menus/pokedexArea.js`) |

## Switching quests off

The game definition's `quests` (default `true`; [gameDef.md](gameDef.md)) switches the quest system off for a game.
The new-game wizard's **Quests** row sets it. With `quests: false`:

- Only `story` quests run. The story's own scripts drive them, so the story plays the same. They run silently:
  there is no banner, no QUEST LOG entry and no tracker rows.
- Every other quest stays unstarted. `quest_start`, `quest_advance` and the other commands do nothing for it.
  `if_quest` and `quest:<id>` see it as `none`.
- The pause screen still shows the POKéMON on the current route.
- Scripts can read the switch as the derived flag `quests_enabled`.

`questsEnabled()` (`src/data/gameDef.js`) reads it. `questRuns(quest, enabled)` (registry) is the one rule every
part uses.

## Defining a quest

`worlds/<id>/quests.js` default-exports an ordered array:

```js
export default [
  {
    id: 'oaks_parcel',
    name: "OAK's Parcel",
    category: 'story',            // story | side | rematch | trade (default side)
    summary: 'The VIRIDIAN CITY POKé MART clerk asked you to take PROF. OAK the parcel he ordered.',
    giver:    { name: 'POKé MART clerk', scene: 'KantoViridianCity' },
    receiver: { name: 'PROF. OAK', scene: 'KantoPalletTown' },
    stages: [
      { text: "Take OAK's Parcel to PROF. OAK's lab in PALLET TOWN.",
        objectives: [{ kind: 'deliver', item: 'oaks_parcel', to: 'PROF. OAK' }] },
    ],
  },
];
```

| Field | Meaning |
|---|---|
| `id` | Unique key: used by scripts, the save and the derived flags |
| `name`, `summary` | The log's title and its one-line description |
| `category` | `story` quests always run (see above); the log shows the category |
| `giver`, `receiver` | `{ name, scene }`: who, and where the log's Town Map marks them. Use the town or route the NPC is in: a shared interior (a POKé MART) has no square of its own |
| `requires` | One objective that must be met before the quest is `available` (e.g. `{ kind: 'flag', flag: 'has_boulderbadge' }`) |
| `stages[]` | `{ text, objectives?, receiver?, auto?, onEnter? }`. `text` is what the player is asked now. A stage's `receiver` overrides the quest's. `onEnter` is commands run when the stage starts |
| `rewards` | `{ money?, items?: [{ id, qty }], flags?: {}, pokemon?: [giftSpec] }`, given on completion (items with the fanfare) |
| `onComplete` | Commands run after the rewards |
| `repeatable` | `{ cooldown?: { battles?: n, badge?: true } }`: `available` again once every condition has passed since the last completion |

`registerQuests` skips a quest that has no id or no stages, and warns about what an `auto` stage can't do (below).

## Objectives

Each objective is a pure predicate over the store's state that returns `{ done, progress, goal }`. The log and
tracker show `progress/goal`. **Auto** objectives are met by playing. **Scripted** ones need a conversation: the
NPC's script checks `if_quest ready: true` and then calls `quest_advance`.

| Kind | Fields | Auto | Met when |
|---|---|---|---|
| `deliver` | `item`, `qty?`, `to` | no | the bag holds the items (the NPC's script takes them) |
| `use_item_at` | `item` | no | the bag holds it; the object's `trigger: item` script advances |
| `have_item` | `item`, `qty?` | yes | the bag holds `qty` |
| `trade_item` | `give: {item, qty}`, `get` | no | the bag holds what is to be given (`trade_item` command) |
| `show_pokemon` | `filter` | no | a party Pokémon matches the filter |
| `trade_pokemon` | `want` (filter) | no | a party Pokémon matches `want` |
| `defeat_trainer` | `trainer`, `rematch?` | yes | `trainer_defeated_<trainer>` is set, or `rematch` rematches are won |
| `win_battle` | | no | never by itself: the script that runs the battle advances |
| `catch` / `see` | `count?`, `species?` (id or list) | yes | the Pokédex's own records reach the count |
| `visit` | `flag` | yes | the flag is set |
| `flag` | `flag`, `value?` (default true) | yes | the flag equals the value |
| `money` | `amount` | yes | the player has at least that much |

An objective may carry its own `text` for the log; otherwise `objectiveLabel` builds one from its kind.

### Pokémon filter

`matchesMon(mon, filter, ctx)` (`monFilter.js`). Every field given must match, and an empty filter matches any
Pokémon. The fields are:

- `species` (an id or a list), `minLevel`, `maxLevel`;
- `shiny`, worked out from the personality, because a stored Pokémon has no shiny field;
- `nature`, `gender`, `ability`;
- `knowsMove` (a move id or name), `heldItem`, `nickname`;
- `ownOt`: true means caught by the player;
- `notFainted`.

## State and saving

The `quests` module keeps only where the player is: `byId[id] = { status, stage, times, startedAt, updatedAt,
doneAt, cooldown }`. It also holds the tracked ids, the trainers' rematch state, the battles won and a change
counter. Objective progress isn't stored: it is worked out from the rest of the state whenever it is shown.

- **Status:** `quests/status(id)` is `none`, `available`, `active`, `done` or `failed`. A repeatable quest whose
  cooldown is over is `available` again.
- **Mutations:** `START`, `ADVANCE {id, stage?}`, `COMPLETE`, `FAIL`, `TRACK`, `UNTRACK`, `LOAD`, `RESET`.
  Finishing a quest untracks it.
- **Getters for the screens:**
  - `active` and `completed`, newest first;
  - `stage(id)`: the current stage's objectives with progress, and `ready`;
  - `trackerQuests`: the pinned quests, topped up to 3 with the most recently changed;
  - `anyAccepted`: whether QUEST LOG shows in the menu.
- **Saving:** the module is saved per slot as `sw_quests`. An older save without that key loads with no quests.

## Reading quest state from scripts

- `if_quest` branches on `status`, `stage` (with `comparison`) and `ready`.
- In `if_flag` and `only_if`, these derived flags show or hide objects by quest state:
  - `quest:<id>`: the status;
  - `quest:<id>:stage`: the stage number. It is -1 before the quest starts and the stage count once it is done.

  For example: `only_if: { type: 'flag', key: 'quest:oaks_parcel', value: 'done' }`.

## Progress

The plugin (`src/store/plugins/quests.js`) watches the mutations an objective can read: `bag/*`, `party/*`,
`pokedex/*`, `game/PATCH_FLAGS` and `game/ADD_MONEY`.

- **Auto stages:** a stage marked `auto: true` moves on as soon as all its objectives are met. Past the last stage
  the quest completes, and its money, items and flags rewards are given straight from the store.
- **Other stages** wait for their NPC's script.
- **What an auto stage can't run:** there is no script in the store, so an auto stage skips the `onEnter` of the
  stage after it. A quest whose last stage is auto skips its `onComplete` and its Pokémon rewards.
  `registerQuests` warns about both.
- **Events:** every quest change is emitted on the EventBus as `quest-updated` `{ id, kind }`, where `kind` is
  `start`, `advance`, `complete` or `fail`. The overworld turns it into a toast ("New quest: OAK'S PARCEL"), only
  when quests are on.

## Rematches

A trainer's `trainer_defeated_<name>` flag keeps meaning "first beaten", so story scripts that read it keep
working. The rematch state lives in the store as `quests.trainers[name] = { armed, wins }`.

- **Arming:** `rearm_trainer trainer: <object name>` arms a trainer, and so does entering a stage with a
  `defeat_trainer` objective that has `rematch: n`.
- **An armed trainer** battles again as if undefeated. It uses its `rematch-teams` entry for the rematches won so far
  (the last one repeats) and its `text-rematch-intro`, if set ([map_building.md](map_building.md)).
- **A rematch win** counts in `wins` and disarms the trainer.

## Screens

- **Pause-screen tracker** (`QuestTracker`): drawn beside the main menu with the menu's kit, so it follows the window
  theme. Top down:
  - **Where the player is:** the Town Map's name for the place (e.g. ROUTE 1), in the toast's window
    (`toastParts`, `src/utilities/toast.js`), fading in. Opening the menu takes away a toast still showing on the map.
  - **WILD POKéMON**, only where the encounter tables give some:
    - **Where the species come from:** the encounter tables of the `location` object under the player. On a
      merged world map (Kanto's `KantoWorld`) these are read from the scene's live tilemap. Otherwise the map's
      own tables are used.
    - **Grouped by how they are met:** a heading per group — GRASS, CAVE, WATER (surfing), FISHING (every rod),
      ROCK SMASH, HEADBUTT — over its species (`ENCOUNTER_METHODS`, `src/utilities/encounterMethods.js`; the Pokédex's AREA page names them the same). A species
      met more than one way shows in each of its groups.
    - **Unseen species** show the "?" icon. A caught species gets a ball.
    - **Icons are drawn at one scale**, standing on a shared baseline, so a big POKéMON looks bigger than a small one.
    - **Without the POKéDEX** every cell is "?".
  - **QUESTS**, only with quests on the go (never when quests are off): up to 3, the pinned ones topped up with the
    most recently changed, each with its stage text and progress.
- **QUEST LOG** (`QuestLogScreen`): in the menu after BAG, once a quest has been accepted.
  - **Tabs:** ACCEPTED and COMPLETED. Failed quests are listed dimmed under COMPLETED, and a repeatable quest shows
    `×n`.
  - **Detail page:** A on a quest opens it. It shows the stage text, the objectives with progress, the giver and
    receiver with their places, and the rewards.
  - **Town Map:** the detail page marks the giver (yellow), the receiver (pink, or orange when it is the same place
    as the giver) and the player (a violet disc).
  - **Tracking:** A on the detail page pins the quest to the tracker or unpins it. Only 3 can be pinned.

## Kanto

`worlds/kanto/quests.js` has one quest, **OAK's Parcel** (story). The Viridian POKé MART clerk's script starts it
(`quest_start`), and PROF. OAK's lab script completes it (`quest_complete`). The key-item quests planned in
[ideas/quests.md](ideas/quests.md) §9 are still to come.

## Tests

- **Unit tests:**
  - `src/quests/*.test.js`;
  - `src/store/modules/quests.test.js`;
  - `src/scriptrunner/commands/quests.test.js`;
  - `src/objects/menus/questScreens.test.js`.
- **Kanto's quests:** `worlds/kanto/quests.test.js` runs in Jest. The world editor's vitest leaves `worlds/**` out.
- **Screenshots:** `26-quests-*` in `npm run shots:ui` cover the log, and `04-menu` covers the tracker.
