# Battle wiring (battle-pr M12) and the stored Pokémon shape

Status: **done and play-tested** (2026-12-03; planned 2026-12-02). The play-test is `e2e/battles.spec.js` (docs/E2E.md). This is battle-pr's milestone M12, "Character wiring"
([battle-pr ImplementationPlan.md](../../battle/docs/ImplementationPlan.md)). The engine side of the contract
is [battle-pr Integration.md](../../battle/docs/Integration.md); the shared party / summary screens are
[battle-pr SharedPartyUI.md](../../battle/docs/SharedPartyUI.md).

## Why

Character registers battle-pr's `BattleScene` (key `'BattleScenePR'`) but OverworldUI still launches `'BattleScene2'`,
the old engine's key, so no battle starts. Renaming the key is not enough:

- every `battle-start` emitter builds the old engine's config (`player.team`, `player.inventory`, `enemy.team`,
  `enemy.isTrainer`, `tilesetBaseUrl`, `nuzlocke`, `scriptedActions` …), while battle-pr wants
  `{ battle: BattleConfig, assets, theme, … }` (battle-pr `docs/Integration.md`);
- the `battle-complete` handler reads `{ result, prizeMoney, tutorial }` and `battleScene.config.player.team`, while
  battle-pr emits a `BattleResult` (`{ outcome, party, catches, money, pendingEvolutions, … }`).

Rather than translate between two Pokémon shapes at every battle, character adopts one shape for the Pokémon it
stores. The shape is defined in **data** (where `buildMon` already lives), and battle-pr's MonSpec is that shape.

## 1. The stored Pokémon (data)

A JSDoc typedef plus `normalizeMon(mon, { generation, player, rng })` in `data/src/pokemon/storedMon.js` (see
[data StoredMon.md](../../data/docs/StoredMon.md)). `buildStoredMon` (buildMon, then `normalizeMon`) returns it;
character's party and box hold it; battle-pr accepts it as a MonSpec and returns it in `result.party` / `catches`.

| Field | Old character field | Notes |
|---|---|---|
| `pid` | `pid` | character's identity for a Pokémon; battle-pr passes it through untouched |
| `species`, `level`, `exp` | same | |
| `nickname` | `nickname` | |
| `personality` | not stored | 32-bit, rolled first by `buildMon`. Gen 3+: nature, gender, ability slot and shininess come from it (section 2) |
| `nature` | `nature` | the data `NATURES` name; Gen 3+ it is `personality % 25`, stored so readers needn't recompute |
| `gender` | `gender` (`'male'`) | `'MALE'` / `'FEMALE'` / `'GENDERLESS'`; Gen 3+ from the personality's low byte against the species ratio |
| `ability` | `ability: { name }` | a plain ability name; Gen 3 from the personality's lowest bit (ability slot) |
| `item` | `heldItem` | a data item id |
| `hp` | `currentHp` (`null` = full) | unset = full |
| `status` | not stored | kept after battle, as in the games |
| `moves` | `[{ name, pp: { max, current } }]` | `[{ id, pp, ppUps }]`: max PP is worked out from the move's base PP and `ppUps` (0–3) |
| `ivs`, `evs` | same | Gen 1/2 keep DVs and stat exp in the same fields (battle-pr's rules) |
| (shiny) | `shiny` in the party, `isShiny` from `buildMon` | **not stored**: data's `isShiny(mon, generation)` works it out (section 2). Both old fields go |
| `pokerus` | boolean (`1` in debug code) | `{ strain, days }`: `days > 0` infected, `days === 0` cured, `null` never had it (section 2) |
| `friendship` | not stored | default 70 (battle-pr already raises it on level-up) |
| `ball` | not stored | the ball it was caught in (Luxury Ball friendship, summary screen) |
| `tid`, `sid` | `tid` | original trainer's public and secret ID (16-bit each). Shininess uses both; the battle adapter sets `traded` when they aren't the player's (EXP ×1.5) |
| `readyToEvolve`, `pendingMovesToLearn` | same | character-only bookkeeping, passed through |

## 2. Mechanics to add (data, each takes a generation)

Checked against the local decomps (`decomps/pokeemerald-master`, `decomps/pokecrystal-master`).

### Vitamins: HP Up, Protein, Iron, Calcium, Zinc, Carbos

- **Gen 3** (pokeemerald `pokemon.c`, `ExecuteTableBasedItemEffect`): +10 EVs in the stat. Refused ("It won't have
  any effect.") at 100 or more in that stat (`EV_ITEM_RAISE_LIMIT`); capped at 100 and at 510 in total
  (`MAX_TOTAL_EVS`). Raises friendship.
- **Gen 1/2** (pokecrystal `item_effects.asm`, `VitaminEffect`): +2560 stat exp (+10 on the high byte), refused once
  the high byte is 100 or more (25 600). Raises friendship (Gen 2). Stats are recalculated at once.
- Helper: `applyVitamin(mon, itemId, generation) → { ok, mon }`. Item classes in `data/src/items/` (Carbos and the
  others) get the effect; today they carry only a name and price.
- They stay out of the battle bag, as in the games (data's `src/items/battle/battleEffects.js` already says so). Battles see the
  result as `evs`.

### PP Up and PP Max

- `ppUps` per move (0–3). PP Up adds one, PP Max sets 3. Each step adds a fifth of the base PP (the per-gen rules
  for which moves can take them live with the helper).
- Helper: `applyPpUp(mon, moveIndex, itemId, generation)`. Current PP rises by the same amount.

### Pokérus

The Gen 3 rules (pokeemerald `pokemon.c`):

- **Byte:** strain in the high nibble, days left in the low nibble. Stored here as `{ strain, days }`.
  - Infected: `days > 0`. Only an infected Pokémon spreads it.
  - Cured: `days === 0` with a strain. It still doubles EVs, so battle-pr reads "has or had" (`hadPokerus`).
- **After every non-link battle** (`battle_main.c`, `ReturnFromBattleToOverworld`):
  - `RandomlyGivePartyPokerus`: one 16-bit roll; the values `0x4000`, `0x8000` and `0xC000` (3 in 65 536) infect a
    random party member that has never had it.
  - `PartySpreadPokerus`: then, with a 1 in 3 chance, each infected Pokémon passes its strain to the party
    neighbours that have no strain.
- **Daily** (`clock.c` → `UpdatePartyPokerusTime(days)`): days left go down by the days passed. More than 4 days
  passed, or more than are left, cures it.
- **Gen 2 uses the Gen 3 rules** (decided); Crystal's own version (`GivePokerusAndConvertBerries`) is not ported.
  Gen 1 has no Pokérus.
- **Helpers:** `hasPokerus`, `hadPokerus`, `givePokerusRandomly(party, rng, generation)`,
  `spreadPokerus(party, rng, generation)`, `pokerusDayTick(mon, days, generation)`.

### Shiny (decided: from personality, as the games do)

- **Gen 3+** (pokeemerald `pokemon.c`, `IsShinyOtIdPersonality`): shiny when
  `tid ^ sid ^ (personality >>> 16) ^ (personality & 0xFFFF) < 8` (`SHINY_ODDS`, 8 in 65 536). Gen 6+ raises the
  threshold to 16. **Gen 2:** from the DVs (Defense, Speed and Special 10, Attack 2, 3, 6, 7, 10, 11, 14 or 15).
  **Gen 1:** never.
- Helper: `isShiny(mon, generation)`. Nothing stores a shiny flag; sprites, the summary star and the battle sparkle
  all ask the helper.
- **Who the OT is** (pokeemerald `CreateMon` callers):
  - Wild Pokémon and the starter are made with the player's `tid` / `sid` (`OT_ID_PLAYER_ID`), so their roll uses
    the player's IDs (`playerOt(store.state.game)` in `utilities/tid.js`).
  - **Gift Pokémon carry the gifter's OT, not the player's** (decided 2026-12-03; the games stamp the player's).
    `give_pokemon` takes `tid` / `sid`, else `giftOt(gifter)`: a fixed OT hashed from the gifter's name (`from`, else
    the NPC running the script, else the map), so a gifter always gives the same OT.
  - Trainer Pokémon use `OT_ID_RANDOM_NO_SHINY`: a random OT that is re-rolled until the Pokémon isn't shiny.
    Here that is the `canTrainerMonBeShiny` battle feature (default off): character's trainer builders pass
    `trainer: true` and the world's `battleFeatures` to `buildMon`.
  - In-game trades carry their own fixed OT.
- **Forcing it:** a script or gift asking for `shiny: true` (or a shiny-locked `false`) gets a personality chosen so
  the rule gives that answer. `buildMon` solves the low half from the high half, then re-rolls the high half until
  nature and gender also match, as pokeemerald's `CreateMonWithGenderNatureLetter` re-rolls.
- `buildMon` takes `ot: { tid, sid }` and `shiny` / `nature` / `gender` constraints instead of rolling the flag.
- **The player needs a secret ID:** `game.secretId` (16-bit, random at New Game; generated on load for older saves),
  next to `game.trainerId`. It is never shown, as in the games. *Done (2026-12-03), with the wild, starter and gift
  OTs above.*

## 3. battle-pr changes

- **Typedef:** document MonSpec as data's stored-Pokémon typedef. Pass unknown fields (`pid`, `tid`,
  `readyToEvolve` …) through to `result.party` unchanged.
- **Pokérus:**
  - Read `hadPokerus(spec.pokerus)` for the EV doubling; a plain `true` keeps working.
  - At battle end, run `givePokerusRandomly` then `spreadPokerus` on the player's party, on a BattleRng stream.
    Gen 2+ only, and only when `options.pokerus` is on (default on; off for link and Battle Frontier style battles).
  - The new values come back in `result.party`. This keeps it deterministic and in the event log
    (`pokemon:pokerus`).
- **Shiny:**
  - The sprite reads `isShiny(spec, generation)` from data instead of `spec.shiny` (a plain `shiny: true` on a
    hand-written harness spec still works).
  - Add the sparkle on send-out and on a wild Pokémon's entrance (Gen 2+).
  - The wild Pokémon's spec, with `shiny`, `pokerus`, `nature`, `gender`, `personality` and `item`, goes into
    `result.catches[i].spec`, plus `ball` and `metLevel`. Its `tid` / `sid` are already the player's (it was made
    with them), so it stays shiny once caught.
- **Features the old engine had and battle-pr lacks:**
  - `expRate`: the gameDef's `expRateMultiplier`. Add an `expMultiplier` battle feature.
  - The trainer battle sprite, and mid-fight, post-defeat and won-fight text: `enemy.sprite` / `enemy.text`.
  - The scripted tutorial catch: the old man's demonstration (`tutorial`, `forceCatch`, `scriptedActions`). Either
    a driver that answers requests from a script (BattleScene accepts any `{ start, submit, getState }`), or
    `player.trainers[0].controller: 'script'`.
  - Nuzlocke: one catch per zone. battle-pr gets `options.canCatch: false` when the zone is used; character keeps
    the rule.

## 4. character changes

- **Adapter (`src/battle/toBattleConfig.js`):** one function per kind (`wildBattle`, `trainerBattle`,
  `scriptBattle`; overworld spawns use `wildBattle`) builds the `battle-start` payload
  `{ battle, assets, theme, speed, volume, fov, damageNumbers, meta }` (`damageNumbers`: the Damage Numbers option,
  the HP lost and gained splashed on the Pokémon; battle's docs/Scene.md). `meta` is character's own:
  `{ kind, isTrainer, writeBack, nuzlockeFlag }`; BattleScene ignores it.
  - The party is passed as stored (no copy-and-rename).
  - The bag is battle-pr's adapter over the Vuex store (`list` / `remove`), so there's no inventory sync after
    battle.
  - `badges` come from the badge flags, and `caughtSpecies` from the Pokédex.
  - `field.timeOfDay` comes from the clock; `assets.background` from `getBattleTheme(scene)`.
  - `speed` comes from `textSpeed` (`TEXT_SPEED`); `theme` from `battleThemeSpec()`. No `textDelay` is passed, so
    BattleScene uses its own.
- **Emitters:** `encounter.js`, `overworld_encounter.js` (two), `trainer.js` and `scriptrunner/commands/battle.js`
  call the adapter.
- **OverworldUI:**
  - Launch, get and stop `SCENE_KEY` (imported from `@spriteworld/battle`).
  - Launch it through `withPokedexSeen(payload)` (`src/battle/seenDriver.js`): the battle becomes a driver that
    passes everything to the engine and commits `pokedex/SEE` for each `switch:in` on the enemy side, so the
    Pokédex marks what the player actually saw (a trainer's whole team only if the battle reaches it). Skipped
    when nothing is written back (a `scripted` battle or `meta.writeBack: false`).
  - Rewrite `battle-complete` from the `BattleResult`:
    - `result.party` → `party/SYNC_AFTER_BATTLE`, matched by `pid`, writing the stored shape field for field.
    - `result.catches` → party or box, setting `tid`, `ball` and the Pokédex caught flag.
    - `result.money` → `game/ADD_MONEY`.
    - `pendingEvolutions` → EvolutionScene.
    - `lose` / `draw` → white-out: the blackout money and `RESTORE_ALL`.
    - Nuzlocke zone flags: a zone already used gets `options.canCatch: false`; a fresh one carries
      `meta.nuzlockeFlag`, set on the first catch.
    - Tutorial battles (a `scripted` result) and stand-in players (`meta.writeBack: false`) write nothing.
  - All of this is `applyBattleResult(result, meta)` (`src/battle/applyBattleResult.js`); OverworldUI then runs the
    evolutions and returns to the map (or the heal location on a white-out).
- **Overworld items:**
  - BagScreen's usable set gains the vitamins, PP Up and PP Max (Pokémon picker, then a move picker for PP items),
    calling the data helpers.
  - Rare Candy stays as is.
- **Pokérus:**
  - The day change (the game clock behind TimeOverlay) calls `pokerusDayTick`.
  - The summary screen shows the PKRS icon while infected and a cured mark after.
- **Old saves (decided 2026-12-03: no migration):** the game isn't released, so old saves are dropped, not
  converted. `sw_game` carries `saveFormat` (`SAVE_FORMAT` in `src/store/index.js`, now 2); a slot with another or no
  version shows as empty (`listSaves` marks it `outdated`) and `loadGame` refuses it. Bump `SAVE_FORMAT` whenever a
  saved shape changes.
- **Box:** the `box` array in the party store holds the same shape. It is saved per slot (`sw_box_slot<n>`), filled by
  catches when the party is full and by the `move_to_box` script command, and emptied through the PC
  (`src/utilities/PcMenu.js`, `party/WITHDRAW_FROM_BOX`).
- **Readers:** the menus (TeamScreen, now through `monViewAdapter`; helpers, BagTeamPick), Rare Candy, `REPLACE_MOVE`, `ADD_POKEMON`,
  healing and the debug party builder move to the new field names (about 45 references in 15 files).

## 5. Steps

Each step leaves both projects green: character `npx jest`, then `npm run build`; battle-pr `npx jest`; data
`npx jest --watchAll=false`.

1. **data:** the typedef, `normalizeMon`, `isShiny`, and `buildMon` → stored shape (personality first; OT IDs;
   shiny / nature / gender constraints). Add the vitamin, PP Up and Pokérus helpers
   and item effects, with unit tests (EV caps, stat exp caps, PP maths, the Pokérus roll values, spread and day
   tick). Update `data/docs/`.
   *Done (2026-12-03), additively:* `buildMon` builds personality-first and emits `personality`/`tid`/`sid`/
   `friendship`, but keeps character's old field names (`heldItem`, `ability: {name}`, `{name, pp: {max,
   current}}` moves, `STATS`-keyed IVs/EVs, `isShiny`) until step 2; `normalizeMon` gives the stored shape. New
   Pokémon no longer roll Pokérus, and Gen 1 Pokémon are never shiny. See `data/docs/StoredMon.md`.
2. **character store:** the readers, and `SAVE_FORMAT` in place of a save migration. The old battle path stays disconnected (it is today).
   *Done (2026-12-03):*
   - data: `buildStoredMon` (buildMon, then `normalizeMon`) and `storedStats` / `storedMaxHp` / `storedCurrentHp`
     (stats from stored keys); `generationForGame` and the Pokérus helpers are exported.
   - character: `src/utilities/monInfo.js` reads a stored Pokémon for menus and scripts (`monIsShiny`,
     `genderSymbol`, `pokerusState`, `abilityName`, `moveName`, `movePp`, `newMoveSlot`, `sameMove`, `monStats`,
     `monHp`), each with the world's generation.
   - The party store holds stored Pokémon: `ADD_POKEMON` uses `buildStoredMon`; `RESTORE_ALL` clears `hp` and
     `status` and fills PP from `ppUps`; `REPLACE_MOVE` takes a move name or id (full PP; the `teach_move` command's
     `pp` is ignored); `SYNC_AFTER_BATTLE` takes stored snapshots by `pid`; new `SET_MON`.
   - Rare Candy reads data's level-up learnset for the generation (`getLevelUpMoves`; it used to look up FRLG
     learnsets by dex number, which never matched), the species' growth rate, and a held Everstone
     (`holdEffectOf`).
   - The menus (TeamScreen, helpers, BagTeamPick, MovesPanel) and the debug party read the
     stored fields. The summary shows the PKRS icon while infected and a smiley once cured.
3. **character overworld:** vitamins and PP items in the Bag, the Pokérus day tick, the summary icons.
   *Done (2026-12-03):* BagTeamPickScreen uses Rare Candy, the vitamins (`applyVitamin`) and PP Up / PP Max
   (`applyPpUp`, after a move picker); the item is used up only when it had an effect ("It won't have any
   effect."). `src/utilities/clockDays.js` counts local-clock days since `game.clockDay` (saved) and commits
   `party/POKERUS_DAY_TICK`; TimeOverlay checks it once a minute.
4. **battle-pr:**
   - The Pokérus end-of-battle step and the sparkle.
   - Catch specs.
   - The `expMultiplier` feature and the trainer sprite and texts.
   - The scripted driver.
   - Goldens updated on purpose; Integration.md, Scene.md and Events.md updated.
   *Done (2026-12-03).* `ScriptedBattle` (`@spriteworld/battle/engine`) plays a battle from a list of actions and
   marks its result `scripted`.
5. **character battles:** the adapter, the emitters, the OverworldUI launch and result handling. Play-test wild,
   trainer, catch, white-out, evolution, tutorial and nuzlocke.
   *Done (2026-12-03); play-tested by `e2e/battles.spec.js` (8 cases then, 9 with the overworld encounter):*
   - `toBattleConfig.js` and `applyBattleResult.js`, with tests; `party/ADD_CAUGHT` (party, else box).
   - Blackout money is the data `blackoutMoney` feature (`'badges'` in Kanto, the FRLG table; `'half'` otherwise),
     from the highest party level and the badge count.
   - The emitters keep listening to `battle-complete` for the outcome only, through `legacyOutcome`
     (`'won' | 'lost' | 'run' | 'caught'`), e.g. the script var `battle_result`.
   - Trainer lines in battle (added 2026-12-03): battle-pr's `enemy.text` takes `start`, `firstDown`, `lastSwitchIn`,
     `lastLowHp`, `defeat` and `victory` (battle-pr `src/engine/field/trainerLines.js`). `toBattleConfig.trainerLines`
     maps the game's lines onto it; `midFight` becomes `lastSwitchIn`, or `lastLowHp` for a one-Pokémon team. The
     script fields and Tiled properties are in docs/scriptables.md (`start_battle`) and docs/map_building.md.
     Play-tested in `e2e/battles.spec.js`.
   - Overworld-spawn catches now set the nuzlocke flag too.
6. **Clean-up:** remove the old engine's leftovers in character (`buildBattleInventory`, `getBattleItemClass`, the
   `BattleScene2` comments), then data's `@deprecated` legacy (battle-pr ImplementationPlan, "Legacy").
   *Done (2026-12-03):* the character leftovers are gone; data's legacy closures (`onEffect` / `onAttack`,
   `MOVE_EFFECTS`, `MOVE_OVERRIDES`, `CalcDamage.calculate`) and the deprecated `calcAccuracy` / `calcEscape` /
   `comparePriority` are removed.

## Validation (2026-12-04)

- **What runs the real engine.** character's Jest suite maps `@spriteworld/battle` to `__mocks__/spriteworldBattle.js`
  (themes real, widgets inert) and `@spriteworld/battle/engine` to a stub that loads the real engine only for
  `ScriptedBattle`. So the unit tests check the adapter's shapes, not a battle. The real engine and scene run in
  `e2e/battles.spec.js` (9/9 pass: wild win, catch into the box, white-out, level-up evolution, trainer, trainer
  lines, Old Man tutorial, nuzlocke, overworld encounter).
- **Headless check across generations.** The real builders (`wildBattle`, `trainerBattle`) were run through the real
  `Battle` and back through `applyBattleResult` on the real store for Red, Gold and FireRed: wins, catches, a ball and
  a potion leaving the Vuex bag, prize money, the party synced by `pid`. All pass. This check is now kept as a Jest
  suite (see "Tests" below).
- **Found and fixed:** data's `buildMon` gave Gen 1 Pokémon FRLG moves (Metal Claw on a Red Charmander), which
  battle-pr rejects (`Unknown move … for generation 1`). Gen 1's generated learnset now carries pokered's
  starting moves (data `docs/BattleRules.md`, `learnsets/levelUp/`). Both shipped worlds are FireRed, so the game
  never hit it.

## Tests

| Suite | Engine | What it checks |
|---|---|---|
| `src/battle/toBattleConfig.test.js`, `applyBattleResult.test.js` | mocked | the payload shapes and the write-back on its own, against hand-written results |
| `src/battle/battle.integration.test.js` | **real** | the whole round trip, headless: the real Vuex store (party, bag, Pokédex, flags, money) → the real builders → battle-pr's real `Battle` (imported by path, past the Jest mock) → `applyBattleResult` → the store. Wild: a win (HP, PP, EXP, EVs back by `pid`), HP and PP carrying into the next battle, a catch (ball out of the Vuex bag, party, ball and met level, Pokédex), a catch into the box, nuzlocke (zone flag, then `catch:blocked`), a Potion used in battle, running, a level-up evolution listed for the scene. Trainer: prize money, Amulet Coin, a blocked ball, a white-out (badge money, healed party), badges reaching `player.badges`. Script: a stand-in player and the Old Man tutorial write nothing; an own-party script battle writes back. And a trainer battle and a catch-then-lead in a Red, Crystal and FireRed world |
| `e2e/battles.spec.js` | real, with BattleScene | the same flows played through the browser (docs/E2E.md) |

Item names resolve through the world's item registry, so the integration suite registers Kanto's items
(`registerItemDefs`) as the game does when a world loads. It plays battles with a fixed policy (the strongest usable
move, the next Pokémon in, no new moves) and forces the catch and escape rolls through the battle's `rng.force`.
battle-pr's side of the contract (stored Pokémon in, the same records out, the bag adapter) is its
`src/engine/storedMon.test.js`.

### Trainer items

A trainer's items reach battle's `enemy.items` from the Tiled `trainer-items` property (trainer.js) or a
`start_battle`'s `items` (scriptrunner `commands/battle.js`). Both are `inventory-entry` lists (`name`, `qty`).
`toBattleConfig.js trainerItems` expands each entry by its qty and resolves names through data's
`getBattleItemEffect`. It drops anything battle's `aiItemType` says a trainer can't use, and anything past the
fourth item, with a warning, so a map typo never stops a battle from starting. When the AI uses an item follows
battle's rules (docs/AI.md "Trainer items").

FRLG trainers get their `trainers.h` `.items`: `frlg_events.Trainers.items` → `build_kanto_frlg.py` writes
`trainer-items`. Tests: `toBattleConfig.test.js` (trainerItems), `battle.integration.test.js` (a hurt Champion
uses a Full Restore in the real engine), and `trainerItems.maps.test.js`, which checks every item list in the
checked-out worlds' maps.

### Not wired yet

- **Formats.** No builder passes `format` or `ruleset`, so every battle is a single battle. The planned per-world
  ruleset (`worlds/<world>/battleRules.js` → `config.ruleset`, battle-pr ImplementationPlan) doesn't exist yet.
- **Prize money** without a Tiled `prize-money` (`trainer.js _calcPrizeMoney`) or from `start_battle` is the Gen 3
  formula (highest level × 50 × `prizeMoneyMultiplier`) in every generation.
- **AI presets.** `aiTypes.js` accepts the trainer presets only; battle-pr's `random`, `smartRandom` and `smart`
  can't be picked from a map or script.

## Decisions

- **Shininess** comes from personality and the OT's IDs, as in the games (2026-12-02).
- **The box** is not migrated (old saves are dropped; see section 4).
- **Pokérus** uses the Gen 3 rules in Gen 2 as well.
