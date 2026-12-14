# Gen 3 Parity Requirements

Comparison of the current character project against a Generation 3 Pokémon game (FireRed/LeafGreen target, Emerald secondary). Organised by system, with status and implementation notes for each requirement.

> **Status (2026-12-07):** spot-checked against the code: §9, §16 and §17 updated for the shared party / summary screens (battle-pr `src/scenes/party/`, [SharedPartyUI.md](../../battle/docs/SharedPartyUI.md)), the ball and met level kept on caught Pokémon, and data's decomp level-up learnsets; data paths fixed. Other marks still hold.

Last full audit: 2026-12-04, covering §1–13 and §15 re-verified against the code, plus the new §16 (menus), §17 (Pokémon systems), §18 (social / post-game) and §19 (battle engine). World content (maps, scenes, flags, `gameDef`) lives in `worlds/<world>/` (Kanto: `worlds/kanto/`, 224 maps). The battle engine is `../battle-pr`, wired in through `src/battle/toBattleConfig.js` and `src/battle/applyBattleResult.js`.

---

## Legend

| Symbol | Meaning |
|--------|---------|
| ✅ | Done |
| ⚠️ | Partial / stub |
| ❌ | Missing |

---

## 1. Overworld Movement

| Feature | Status | Notes |
|---------|--------|-------|
| Grid-based tile movement | ✅ | GridEngine, 32 × 32 tiles |
| 4-directional movement | ✅ | |
| Running (hold B) | ✅ | `InputManager` Action.RUN (X / C keys); gated by `has_running_shoes` game flag; "Always Run" option |
| Bike riding | ✅ | Bicycle key item; its `onUse` (@spriteworld/data `Bicycle.js`, run by `src/utilities/keyItemUse.js`) toggles BIKE state (not indoors, on `can_bike: false` maps or while surfing); the BIKE state keeps `onBike` and `player-bike-change` in step, so any way off the bike (warp, Surf, riding into water with autoSurf) clears them; water blocks the bike like walking; `red_bike`/`leaf_bike` textures swap on mount |
| Ledge jumping | ✅ | `sw_jump` tile property |
| Ice sliding | ✅ | `sw_slide` tile property |
| Surfing on water | ✅ | Player `SURF` state (`src/objects/characters/Player.js`); mount by pressing A on water, using the HM03 key item (its `onUse`, run by `src/utilities/keyItemUse.js`), or the `autoSurf` option; gated by `has_surf`; all three need water the mount can hop onto (`Player.canSurfOnto`: no rock, wall, building or character on it), and Surf can't be used while surfing; to land, press toward the shore (a direction held from the water bumps the shore and turns the surfer, as in FRLG); implicit surf encounter table; `SurfMount` + `WaterFx` wake. Waterfall / Dive / currents still missing — see §15 |
| Fishing | ❌ | Old / Good / Super Rod are registered items (`worlds/kanto/items.js`) but have no `onUse` (using one gets Oak's "Now isn't the time to use that."); `old-rod` / `good-rod` / `super-rod` slots on the `encounterTable` Tiled class are unused; proposal at `docs/todo/fishing.md` |
| Collision | ✅ | Tile-based via GridEngine |
| Mobile controls | ✅ | On-screen D-pad + buttons via MobileControls.vue → InputManager |

---

## 2. World & Maps

| Feature | Status | Notes |
|---------|--------|-------|
| Tiled map format | ✅ | |
| Seamless outdoor regions | ✅ | `.world` file adjacency loading |
| Indoor/outdoor transitions | ✅ | Warp plugin |
| Kanto region layout | ✅ | All 10 towns + Routes 1–25; 224 maps and scenes registered in `worlds/kanto/index.js` |
| All 1st-gen towns & routes | ✅ | Interiors populated with NPCs / trainers (e.g. `silph_co_floor5`, `mt_moon_floor1`) |
| Dungeons (caves, towers) | ✅ | Mt. Moon, Rock Tunnel, Pokémon Tower F1–7, Cerulean Cave, Seafoam Islands, Diglett's Cave, Rocket Hideout, Silph Co. scenes in `worlds/kanto/scenes/`. Dungeon puzzle mechanics (holes, currents, switches, warp pads) are still missing — see §15 |
| Gyms (8) | ✅ | All 8 gym maps have a `use-ai: gym_leader` leader and set a badge flag via `cmd-set_flag` (e.g. `worlds/kanto/maps/pewter_gym.json`). Gym puzzles (Vermilion trash cans, Saffron warp pads, Cinnabar quiz) are approximated or absent |
| Pokémon Center (shared interior) | ✅ | Single `pokemon_center.json` map + `PokemonCenter` scene; `if_variant` selects town flavour |
| Victory Road | ✅ | F1–3 with 13 trainers. Strength-switch boulder puzzle not functional (§15.4) |
| Pokémon League | ⚠️ | Lorelei / Bruno / Agatha / Lance rooms have trainers (`use-ai: elite_four`); `pokemon_league_champions_room.json` has **no Champion trainer**; Hall of Fame room has no script (§18) |
| Safari Zone | ⚠️ | Maps + encounter tables exist (`worlds/kanto/maps/safari_zone_*.json`); no entry fee, Safari Balls, step limit or Safari battle mode (§15.1, §19) |
| Legendary locations | ✅ | Scripted `cmd-start_battle` for Mewtwo (`cerulean_cave_bfloor1.json`), Articuno (`seafoam_islands_bfloor4.json`), Moltres (`victory_road_floor2.json`), Zapdos (`power_plant.json`) |
| Day/night cycle (FR/LG has none, but RS does) | ⚠️ | `src/objects/TimeOverlayFx.js` tints outdoor maps from the real clock; `field.timeOfDay` passed to battle (`src/battle/toBattleConfig.js`) for Dusk Ball / time evolutions. Encounter tables don't vary by time |
| Weather on routes | ✅ | Per-map `map-settings.weather_type` + `effect_zone` objects; see `docs/Weather.md`. Overworld weather is **not** handed to battle as `field.weather` (§19) |
| Map variants | ✅ | `if_variant` scriptrunner command + `map-variant` property swap map scripts based on story state; `warp_to_variant` switches the current map's variant in place (fade, same tile) |

---

## 3. NPCs & Trainers

| Feature | Status | Notes |
|---------|--------|-------|
| Static NPCs with dialogue | ✅ | |
| NPC wandering / patrol | ✅ | `move`, `move-radius` tile properties |
| NPC spin / facing | ✅ | |
| Dynamically spawned NPCs | ✅ | `cmd-spawn_npc` / `cmd-remove_npc` scriptrunner commands — e.g. Gary in Oak's lab |
| Trainer line-of-sight detection | ✅ | `seen-radius` Tiled property (default 5 tiles, `0` = only when talked to); `spinner` trainers with `spin-directions`; triggers confrontation sequence |
| Trainer walk-to-player animation | ✅ | GridEngine `moveTo` with arrival check; stops 1 tile away |
| Exclamation mark sprite | ✅ | `animation` spritesheet frames 21–24 above the trainer's head; also `cmd-show_exclamation` (`src/scriptrunner/commands/character.js`) |
| Trainer battle initiation | ✅ | Full flow: sight → exclamation → optional intro text → walk → battle |
| Trainer defeated flag | ✅ | `trainer_defeated_<objectName>` game flag auto-set on player victory; trainer permanently skips sight after defeat |
| Post-defeat trainer dialogue | ✅ | `text-post-defeat` Tiled property shown after player wins |
| Trainer-won dialogue | ✅ | `text-won-fight` Tiled property shown before the white-out warp when the player loses (`src/objects/interactables/trainer.js`) |
| Two trainers spotting at once (multi) | ❌ | FRLG/Emerald double-spot battles; engine has no two-trainer enemy side (§19) |
| Rematch trainers | ❌ | VS Seeker is a registered item with no handler; defeated flag is permanent |
| Rival scripted encounters | ⚠️ | First rival battle scripted (Oak's lab exit → type-advantage starter); later rival fights not yet scripted |
| Professor / story NPCs | ✅ | Oak + Gary spawn flow with starter selection scripted in `worlds/kanto/maps/prof_lab.json` |
| NPC blocking paths (badge gate) | ✅ | e.g. Pewter aide gated on `has_boulderbadge` (`worlds/kanto/maps/pewter_city.json`) |
| Trainer items (potions, X items) | ❌ | Engine supports `enemy.items` (pokeemerald `ShouldUseItem`); trainer Tiled objects have no item list and `toBattleConfig` never passes one (§19) |

---

## 4. Dialogue & Scripting

| Feature | Status | Notes |
|---------|--------|-------|
| Basic linear text | ✅ | Textbox with typing animation and pagination |
| Text interpolation | ✅ | `{player}`, `{rival}`, `{starter:N}`, `{species:N}`, `{e}`, `{KEYBIND.*}` placeholders in `src/utilities/textbox.js` |
| Yes/No choice prompt | ✅ | `cmd-yes_no` branches script on YES/NO (`src/scriptrunner/commands/dialogue.js`) |
| Named choices (menu-style) | ⚠️ | `src/utilities/ChoicePrompt.js` accepts any label list (used for BUY / SELL / CANCEL in `src/scriptrunner/commands/shop.js`); no general `cmd-choice` script command yet |
| Number / quantity prompt | ✅ | `src/utilities/QuantityPrompt.js` (shop) |
| Dialogue portraits | ❌ | Gen 3 shows character/trainer portrait during story dialogue |
| Script triggers on tile entry | ✅ | `trigger: "enter"` / `"map_enter"` / `"interact"` / `"item"` (see `docs/scriptables.md`) |
| One-time vs repeating dialogue | ✅ | `once` on triggers, `script-repeatable` on NPCs; completion recorded as `script_done_<name>` |
| Flag-gated dialogue | ✅ | `only_if` property + `checkOnlyIf` evaluate flag/variable/variant comparisons before running a script (`src/utilities/tiles.js`) |
| Event flag checks in scripts | ✅ | `cmd-if_flag` / `cmd-if_var` / `cmd-if_variant` / `cmd-if_has_item` / `cmd-if_party_count` / `cmd-if_facing` / `cmd-if_npc_at` branch commands |
| Town Map hand-off sequence | ✅ | Daisy in Oak's lab gives the TOWN MAP once `has_pokedex` is set (a `cmd-if_has_item` / `cmd-if_flag` / `cmd-give_item` script in `kanto_inside.json`). No Oak's-parcel errand chain yet |

---

## 5. Story & Progression

| Feature | Status | Notes |
|---------|--------|-------|
| Game intro (title screen) | ✅ | `NintendoLogo` → `CopyrightScene` → `TitleScreen` boot chain in `src/scenes/misc/`; TitleScreen offers NEW GAME / CONTINUE plus a new-game preset wizard |
| Professor intro sequence | ⚠️ | Oak + Gary spawn inside the lab with the starter-choice script; no Oak speech / lead-from-Pallet-Town preamble |
| Player / rival name entry | ⚠️ | Trainer card can rename the player via `window.prompt` (`src/objects/menus/UserScreen.js`); no new-game naming screen, no rival naming, no nickname screen (`FR/naming_screen.c`) |
| Starter Pokémon selection | ✅ | Three pokeballs in Oak's lab; `cmd-give_starter` awards `gameDef.starterMon[index]`; `has_pokemon` flag set on pick |
| Rival scripted fights | ⚠️ | First rival battle scripted; subsequent rival encounters (Route 22, S.S. Anne, Pokémon Tower, Silph, Route 22 #2, Champion) not scripted |
| Badge tracking (8 badges) | ✅ | `badgeFlags` in `worlds/kanto/gameDef.js` (defaults in `worlds/kanto/flags.js`), set by gym leaders, read by `ownedBadges()` in `src/battle/toBattleConfig.js` (badge stat boosts / obedience) |
| HM prerequisite checks | ⚠️ | `has_cut` / `has_strength` / `has_surf` / `has_flash` flags gate field use; not tied to badges or to a party member knowing the move |
| Pokédex delivery event | ✅ | Oak's Parcel → "received a POKéDEX" → `set_flag has_pokedex` (`worlds/kanto/maps/prof_lab.json`) |
| Event flag system | ✅ | `gameFlags` map + `mapVars` per-scene; `cmd-set_flag` / `cmd-set_var`; trainer defeated flags set automatically |
| Champion battle + Hall of Fame entry | ❌ | See §2 Pokémon League and §18 |
| Credits sequence | ❌ | |
| Post-game content unlock | ❌ | National Dex flag exists (`national_dex`); no post-game trigger, Sevii Islands absent |

---

## 6. Trainer Battles

| Feature | Status | Notes |
|---------|--------|-------|
| Wild Pokémon battles | ✅ | Via encounter.js + battle-pr |
| Overworld Pokémon encounters | ✅ | Visible overworld sprites spawn within a radius; collision triggers battle (`src/objects/interactables/overworld_encounter.js`) |
| NPC trainer battle trigger | ✅ | Line-of-sight or face-to-face interaction both initiate battles |
| Scripted battles | ✅ | `cmd-start_battle` supports wild + trainer battles with arbitrary teams, AI class, mid-fight and win/loss text |
| Pre-battle trainer dialogue | ✅ | `text-intro` shown alongside the exclamation; player input locked |
| Mid-fight trainer text | ✅ | `text-mid-fight`, `text-battle-start`, `text-first-down`, `text-last-switch-in`, `text-last-low-hp` (battle-pr trainer slides) |
| Post-battle trainer dialogue (won) | ✅ | `text-post-defeat` shown after player wins; prize money message precedes it |
| Post-battle trainer dialogue (lost) | ✅ | `text-won-fight` shown before the white-out warp to the last heal point |
| Trainer defeated flag | ✅ | Permanent; skips future sight and updates post-battle dialogue |
| Prize money | ✅ | Gen 3 formula or explicit `prize-money` Tiled property; Amulet Coin; committed to `game/ADD_MONEY` |
| Tutorial / autopilot battles | ✅ | `tutorial: true` + `scripted_actions` (Old Man catching demo via battle-pr `ScriptedBattle` + `alwaysCatch`) |
| Gym leader battles | ✅ | 8 leaders with `use-ai: gym_leader`; badge flag set on win. Badge-get fanfare / TM reward text not checked |
| Rival battles | ⚠️ | First rival fight wired; later ones not yet |
| Elite Four / Champion | ⚠️ | E4 placed with `use-ai: elite_four`; no Champion fight; no "no healing between rooms" enforcement / League gate |
| Rematch trainers | ❌ | See §3 |
| Double battles | ❌ | battle-pr **supports** doubles (`../battle/docs/BattleTypes.md`), but `baseConfig` in `src/battle/toBattleConfig.js` never sets `format`, and trainers have no "double" property — every game battle is single |

---

## 7. Pokémon Centers & Marts

| Feature | Status | Notes |
|---------|--------|-------|
| Pokémon Center building | ✅ | Shared `pokemon_center.json` map + `PokemonCenter` scene |
| Nurse Joy interaction | ⚠️ | `cmd-heal_party` on interact; placeholder "Healing!" text — no "We hope to see you again!" script |
| Full-party heal mechanic | ✅ | `cmd-heal_party` restores HP + PP for the whole party |
| Heal-location persistence | ⚠️ | Nothing commits `game/SET_HEAL_LOCATION`: Kanto Centers never do, so white-out uses the hardcoded default in `OverworldUI.js` |
| Healing animation | ❌ | No pokeball-on-rack sequence / jingle |
| PC storage system | ⚠️ | `computer-open` → `src/utilities/PcMenu.js`: FRLG text flow (booted up → SOMEONE'S PC / BILL'S PC via `not_someones_pc` flag → WITHDRAW / DEPOSIT / SEE YA!), last-battler deposit guard, box saved as `sw_box`. Box is one flat list shown as a text menu: no 14-box grid, MOVE POKéMON, box names/wallpapers, summary from the PC, or release. Item storage: the bedroom PC (`personalComputer`) opens ITEM STORAGE only (WITHDRAW / DEPOSIT ITEM with a quantity, `bag.pcItems`: 30 slots × 999, key items allowed, a Potion on a new game via gameDef `startPcItems`); the Pokémon Center PC (`pokecenterComputer`) also offers {PLAYER}'s PC. No MAILBOX, PROF. OAK's PC or Hall of Fame PC; no PC object is placed in Pokémon Centers yet |
| Poké Mart building | ✅ | `worlds/kanto/maps/poke_mart.json` → `KantoPokeMart` scene; clerk runs `cmd-open_shop` |
| Shop buy flow | ✅ | `src/utilities/ShopMenu.js` + `QuantityPrompt.js` |
| Shop sell flow | ❌ | SELL replies "I can't do that yet." (`src/scriptrunner/commands/shop.js`) |
| Per-town / badge-dependent stock | ⚠️ | Stock comes from the `cmd-open_shop` item list per map; no badge-count scaling (Emerald) |
| Currency (Pokédollars) | ✅ | `store.state.game.money`; `game/ADD_MONEY`; white-out money loss |

---

## 8. Items & Bag

| Feature | Status | Notes |
|---------|--------|-------|
| Bag UI (tabs: items / balls / TMs / key items) | ✅ | BagScreen in pause menu |
| Berry Pouch / TM Case (FRLG) | ❌ | Berries and TMs live in the normal pockets |
| Item pickup from overworld | ✅ | Visible item sprites + `cmd-give_item` script command |
| Item use in battle | ✅ | Via battle-pr |
| Healing / status items on Pokémon (overworld) | ❌ | `isPartyItem` (`src/objects/menus/BagTeamPickScreen.js`) allows only Rare Candy, vitamins, PP Up/Max — Potions / Full Heal / Revive / Ethers are battle-only |
| Rare Candy (level up) | ✅ | `rareCandyEffect.js` — plain LEVEL evolutions only (§17) |
| Pokéballs in bag | ✅ | `pokeballs` tab populated |
| Key items | ✅ | Bicycle toggles BIKE; HM03 Surf mounts; any other key item runs the map's `trigger: "item"` script (Poké Flute wakes the Route 12/16 Snorlax) |
| Registered key item (Select) | ✅ | BagScreen "Register" |
| HM use from bag | ⚠️ | HM03 Surf via its `onUse` (`use-key-item`); Cut / Strength work off flags only; no party-menu field-move entry point (§15.5, §16) |
| Repel | ❌ | Repel items registered but no handler; no step counter (§15.1) |
| Escape Rope out of battle | ❌ | `cmd-escape_rope` script command exists (honours `map-settings.can_escape`); not usable from the bag |
| Evolution stones from bag | ❌ | `isPartyItem` excludes them; no bag→party stone flow |
| Give / take held items | ❌ | Bag offers Use / Register only (`src/objects/menus/BagScreen.js`); no Give, no party-menu Item → Take (§16) |
| Sell items | ❌ | See §7 |
| TM / HM teach to Pokémon | ❌ | `isPartyItem` excludes TMs/HMs; no compatibility check / forget-move flow from the bag |
| Itemfinder / Coin Case / Fame Checker / Teachy TV | ❌ | Stubs or absent (§15.5, §18). The Town Map works (§16) |

---

## 9. Pokédex

| Feature | Status | Notes |
|---------|--------|-------|
| Seen / caught tracking | ✅ | `pokedex/SEE` as each wild or trainer Pokémon is sent out in battle (`src/battle/seenDriver.js`); `pokedex/CATCH` on capture |
| Pokédex screen in pause menu | ✅ | List view |
| Species detail page | ✅ | `src/objects/menus/PokedexScreen.js`: STATS / INFO / MOVES / AREA / EVOLUTIONS pages (Architecture.md "Pokédex screen") |
| Pokédex area data | ✅ | AREA page: Town Map with the species' places marked, and each place with how it's met (GRASS, WATER, FISHING …) |
| Pokédex flavour text | ❌ | No per-species description view |
| Size comparison / cry playback | ❌ | Depends on cries (§10) |
| National Pokédex (386 entries) | ✅ | `PokedexScreen.js` lists all 386 once `national_dex` is set |
| Habitat / search / sort modes (FRLG) | ❌ | FRLG dex has numerical / A–Z / type / weight / height orderings and habitat pages (`FR/pokedex_screen.c`) |

---

## 10. Audio

| Feature | Status | Notes |
|---------|--------|-------|
| Audio manager | ✅ | `src/utilities/AudioManager.js` ([Audio.md](Audio.md); BGM cross-fades); `cmd-bgm_start` / `cmd-bgm_stop` / `cmd-play_sound` / `cmd-stop_sound` |
| Background music | ⚠️ | 11 BGM tracks (`worlds/_base/bgm/` 8 + `worlds/kanto/bgm/` 3): pallet, lab, bicycle, battle themes, victory, evolution. Most Kanto towns / routes / dungeons / gyms / League have no track of their own |
| Per-map BGM | ✅ | `map-settings.bgm` Tiled property auto-starts a track on map load |
| Music transitions | ✅ | BGM fades/swaps on battle entry/exit |
| SFX | ✅ | 13 sound effects in `worlds/_base/soundfx/` |
| Level-up / item jingles | ✅ | `level_up`, menu/stat jingles wired; `item_get` fanfare with the item's box, `key_item_get` for a key item (`src/utilities/itemGet.js`) |
| Heal / badge / evolution-complete jingles | ❌ | Badge flag is set silently (item-get and key-item fanfares are done, row above) |
| Pokémon cries | ❌ | No per-species cry bank in the game or battle-pr |

---

## 11. Visual Polish

| Feature | Status | Notes |
|---------|--------|-------|
| Animated water/waterfall tiles | ✅ | AnimatedTiles plugin driven by per-tile `animation` property |
| Grass rustle animation on encounter | ✅ | `grass.js` interactable |
| Screen flash on battle transition | ✅ | 3-flash white transition in OverworldUI; no per-type transitions (trainer / gym / legendary swirl) |
| Exclamation mark sprite (trainer sight) | ✅ | See §3 |
| Question mark / other reaction sprites | ❌ | Surprise, sleep etc. |
| Shadow sprite under player | ❌ | Shown during ledge jumps in Gen 3 |
| Water reflections (player + follower) | ✅ | `Reflection` helper, opt-in via `reflect: true` |
| Pokémon footprint on routes | ❌ | |
| Title screen | ✅ | `TitleScreen.js` |
| Nintendo / copyright splash | ✅ | `NintendoLogo.js` → `CopyrightScene.js` |
| Continue / New Game screen | ✅ | Part of TitleScreen; no Continue info panel (name, time, dex, badges) |
| White-out / Game Over | ⚠️ | Money loss + heal + warp work (`src/battle/applyBattleResult.js`, `OverworldUI.js`); no "{player} is out of usable POKéMON! … whited out!" sequence |

---

## 12. Following Pokémon (FR/LG specific — actually HGSS-style; not in vanilla FRLG)

| Feature | Status | Notes |
|---------|--------|-------|
| First-party Pokémon follows player | ✅ | Spawns behind the player and walks its trail (`src/objects/interactables/player.js`); toggled in Options |
| Correct follow speed / offset | ✅ | Matches player speed, one tile behind, snaps back beyond 3 tiles |
| Follow Pokémon persisted in save | ✅ | `follower_pokemon` game flag |
| Following Pokémon dialogue | ❌ | Press A behind Pokémon to see its mood |

---

## 13. Game Modes & Engine Config

| Feature | Status | Notes |
|---------|--------|-------|
| Game definition file | ✅ | `worlds/<world>/gameDef.js` (Kanto: `worlds/kanto/gameDef.js`); presets in `src/data/gameDefs/` |
| Pokémon-data game id | ✅ | `game: GAMES.POKEMON_FIRE_RED` drives Pokedex / Movedex / move-pool lookups everywhere |
| Available Pokémon pool | ✅ | `availablePokemon`: `'gen_1'` / `'gen_2'` / `'gen_3'` / range `[min,max]` / explicit id list |
| Exp rate multiplier | ✅ | `expRateMultiplier` |
| Prize money multiplier | ✅ | `prizeMoneyMultiplier` |
| Starter list | ✅ | `starterMon: [1, 7, 4]` |
| Defer evolution | ✅ | `deferEvolution` |
| Infinite TMs | ✅ | `infiniteTMs` (no TM-teach flow yet, §8) |
| Capture gives exp | ✅ | `battleFeatures.catchExp` |
| Max IVs | ✅ | `maxIvs` |
| Vanilla mode | ✅ | Default; standard FRLG rules |
| Nuzlocke mode | ✅ | First catch per zone only |
| Random encounter tables | ✅ | `encounterTables: 'random'` |
| Random learnsets | ✅ | `learnsets: 'random'` |
| Map randomizer mode | ✅ | `entranceRandomizer: 'random'` shuffles warp destinations (`src/objects/interactables/warp.js`) |
| Custom overworld scene | ✅ | `overworldScene` |
| Overworld Pokémon toggle | ✅ | `owEncounters` |
| **Exp Share mode** | ⚠️ | `battleFeatures.expShare`: `'hold-item'` / `'key-item'` / `'toggle'` / `'always-on'` (`worlds/kanto/gameDef.js`). For `'key-item'` / `'toggle'` the player's on/off switch is never passed in `playerSide` (`src/battle/toBattleConfig.js`); see `docs/ideas/exp-share.md` |
| **Difficulty system** | ❌ | See `docs/ideas/challenge-mode.md` |
| **Randomizer — trainer teams** | ❌ | See `docs/ideas/randomizer.md` |
| **Randomizer — item balls** | ❌ | See `docs/ideas/randomizer.md` |
| **Randomizer — Pokémon gifts** | ❌ | See `docs/ideas/randomizer.md` |
| **Randomizer — badge shuffle** | ❌ | See `docs/ideas/randomizer.md` |
| **Randomizer — hidden items** | ❌ | Needs Itemfinder; see `docs/ideas/randomizer.md` |
| **Randomizer — new-game UI** | ⚠️ | New-game wizard has preset selector (Kanto / Nuzlocke / Randomizer) + toggles (`src/scenes/misc/TitleScreen.js`); no seed entry |
| **Archipelago support** | ❌ | See `docs/ideas/archipelago-support.md` |
| Online multiplayer | ⚠️ | Custom WebSocket rooms (`src/multiplayer/`, `OnlineScreen`); see `docs/ideas/multiplayer.md` and §18 |

---

## 14. Scriptable Events

A Tiled-driven scripting system covers most per-map event authoring without touching engine code. See `docs/scriptables.md` for the full reference.

| Feature | Status | Notes |
|---------|--------|-------|
| ScriptRunner engine | ✅ | `src/scriptrunner/index.js` — normalizes Tiled-class JSON, handles branching, survives scene transitions |
| Dialogue commands | ✅ | `text`, `yes_no` |
| Flag / var commands | ✅ | `set_flag`, `if_flag`, `set_var`, `if_var`, `if_variant` |
| Item commands | ✅ | `give_item`, `remove_item`, `if_has_item` |
| Shop command | ✅ | `open_shop` (buy only) |
| Pokémon commands | ✅ | `give_pokemon`, `give_starter`, `teach_move`, `heal_party`, `move_to_box`, `if_party_count` |
| Movement commands | ✅ | `move_player`, `move_npc`, `walk_to_char`, `walk_warp_continue`, `warp_player`, `warp_to_variant`, `warp_npc`, `teleport_to_pokecenter`, `escape_rope` |
| NPC commands | ✅ | `spawn_npc`, `remove_npc`, `spawn_pkmn`, `flock`, `look`, `face_char`, `movement_behavior`, `show_exclamation`, `knockback` |
| Camera commands | ✅ | `camera_pan`, `camera_follow_player`, `camera_follow_npc`, `fade_in`, `fade_out` |
| Audio commands | ✅ | `bgm_start`, `bgm_stop`, `play_sound`, `stop_sound` |
| Battle command | ✅ | `start_battle` — wild or trainer, configurable team / AI / loss text / tutorial mode |
| Input commands | ✅ | `enable_input`, `disable_input`, `wait`, `wait_input` |
| Branching | ✅ | `then` / `else` / `yes` / `no` sub-scripts, `cmd-if_*` conditions |
| Trigger types | ✅ | `interact`, `enter`, `map_enter`, `item` |
| `only_if` gating | ✅ | |
| Once vs repeatable | ✅ | |
| Cross-map script continuation | ✅ | Pending commands persist through `warp_player` / `warp_to_variant` into the next scene |
| Commands still needed for Gen 3 parity | ❌ | `choice` (named menu), `trade` (NPC trade), `choose_party_mon` (tutor / Name Rater / Day Care), `give_coins` / `if_coins`, `give_egg`, `nickname`, `play_fanfare`, `set_heal_location` |

---

## 15. Overworld Interactions — Decomp Parity

Audit (2026-12-02, re-checked 2026-12-04) of the decomps' field-interaction dispatch against the character project's interactable plugins, tile flags (`sw_*`, `ge_collide_*`), Tiled object types, field moves and key items.

Primary reference is FireRed's `ProcessPlayerFieldInput` in `../decomps/pokefirered/src/field_control_avatar.c`, which runs in this order: trainer sight → on-frame map script → step-based scripts (`TryStartStepBasedScript`) → walk-into signpost → wild encounter → arrow / stair warps → A-press interaction (`TryStartInteractionScript`) → door warps → Start / Select. The Emerald equivalent is `../decomps/pokeemerald-master/src/field_control_avatar.c`. Metatile behaviours are in `include/constants/metatile_behaviors.h` in each decomp.

**Already covered:** tall-grass / cave / surf wild encounters; visible overworld Pokémon; trainer sight; NPCs; signs; item balls (including `hidden: true`); step-on and walk-into warps; ledges (`sw_jump`); ice (`sw_slide`); spin / stop tiles (`sw_spin` / `sw_stop`); directional collision (`ge_collide_*`); Cut trees; Strength boulders; Surf; Flash / dark caves (`can_see`); Bicycle; weather zones; per-map `can_run` / `can_bike`; scripted triggers (`interact` / `enter` / `map_enter` / `item`); Poké Flute Snorlax; PC Pokémon storage (withdraw / deposit as a text menu) and bedroom-PC item storage (`PcMenu.js`).

### 15.1 Step-based scripts (FR/LG)

`TryStartStepBasedScript` / `TryStartStepCountScript` / `UpdateRepelCounter`. The character project has no generic per-step counter yet. One subscription to the player's `positionChangeFinished` in `src/objects/interactables/player.js` could drive all of these.

| Feature | Status | Notes |
|---------|--------|-------|
| Repel step countdown | ❌ | `UpdateRepelCounter`; skipped on forced-movement tiles; Repel items registered but not usable |
| Field poison damage | ❌ | `UpdatePoisonStepCounter` + `src/fldeff_poison.c` — 1 HP every 4 steps, faint / survive at 1 HP message, screen flash |
| Egg hatch step counter | ❌ | `ShouldEggHatch` — depends on Day Care / eggs (§17) |
| Friendship step counter | ❌ | `UpdateHappinessStepCounter` — +1 friendship every 128 steps |
| VS Seeker charge / rematches | ❌ | `UpdateVsSeekerStepCounter`; VS Seeker item registered, no handler |
| Safari Zone step limit | ❌ | `SafariZoneTakeStep` — Safari maps exist, no step limit |
| Fall warp (holes) | ❌ | `MB_FALL_WARP` → `EventScript_DoFallWarp` (Seafoam Islands, Victory Road boulder holes) |

### 15.2 Warp styles (FR/LG)

`TryDoorWarp`, `TryArrowWarp`, `TryStartWarpEventScript`. Every warp in `src/objects/interactables/warp.js` currently behaves the same: it fires on step-on, or on walking into a blocked warp tile, with a plain fade.

| Feature | Status | Notes |
|---------|--------|-------|
| Door open / close animation | ❌ | `src/field_door.c`; door tile animates open, player walks in, closes |
| Arrow-mat warps (direction-gated) | ⚠️ | `MB_*_ARROW_WARP` only fire when holding the matching direction; walk-into-blocked warps approximate this without the direction check |
| Directional stair warps | ❌ | `IsDirectionalStairWarpMetatileBehavior` → `DoStairWarp` (dismounts bike, stair-walk animation) |
| Escalators | ❌ | `MB_UP_ESCALATOR` / `MB_DOWN_ESCALATOR` → `DoEscalatorWarp` (Celadon Dept. Store) |
| Warp pads | ❌ | `MB_REGULAR_WARP` + `IsWarpPad` → `DoTeleportWarp` spin-out (Silph Co., Saffron Gym) |
| Ladders | ❌ | `MB_LADDER` — no distinct transition |

### 15.3 A-press interactions (FR/LG)

`GetInteractedWaterScript`, `GetInteractedMetatileScript`, `TrySetUpWalkIntoSignpostScript`.

| Feature | Status | Notes |
|---------|--------|-------|
| Surf from shore | ✅ | Player.js A-press fallback + HM03 key item + `autoSurf` |
| Waterfall | ❌ | `MB_WATERFALL`; needs Badge 7 and surfing north; otherwise `EventScript_CantUseWaterfall` |
| "The current is too fast!" | ❌ | `MB_FAST_WATER` refusal (Seafoam) |
| Rock Smash rocks | ❌ | `src/fldeff_rocksmash.c`; `rock-smash` slot on `encounterTable` exists but nothing uses it |
| Fishing | ❌ | See §1 |
| Walk-into signpost | ❌ | Holding a direction into a signpost shows its text without pressing A |
| Facing-direction signs / TVs | ❌ | `IsPlayerFacing…` checks — signs, TVs and Mart / Center signs only readable from the front; `sign` objects here read from any side |
| Fixed-tile flavour scripts | ⚠️ | Bookshelf, Mart shelf, trash bin, cabinet, kitchen etc. — achievable today with `sign` objects; wall Town Map (`MB_REGION_MAP`) has no equivalent |

### 15.4 Forced movement & special tiles (FR/LG)

`sForcedMovementFuncs` in `src/field_player_avatar.c`.

| Feature | Status | Notes |
|---------|--------|-------|
| Ice slide | ✅ | `sw_slide` |
| Spin tiles / stop tile | ✅ | `sw_spin` (directional) / `sw_stop` |
| Ledges | ✅ | `sw_jump` |
| Directional impassable | ✅ | `ge_collide_up/down/left/right` |
| Forced-walk tiles | ❌ | `MB_WALK_EAST/WEST/NORTH/SOUTH` |
| Water currents | ❌ | `MB_*_CURRENT` (Seafoam B4F) — pushes the surfer |
| Strength switches | ❌ | `MB_STRENGTH_BUTTON` (Victory Road boulder plates) |
| Boulders into holes | ❌ | Seafoam boulder drop to lower floor; `StrengthBoulder` has no hole / switch handling |
| Cycling Road pull-down | ❌ | `MB_CYCLING_ROAD_PULL_DOWN` (Route 17) — bike drifts south without input |
| Per-tile no-running | ❌ | `MB_RUNNING_DISALLOWED`; only map-wide `can_run` exists |

### 15.5 Field moves & overworld items (FR/LG)

`FIELD_MOVE_*` in `include/constants/party_menu.h`; `src/item_use.c`. There is no party-menu "use field move" entry point — HMs are gated by game flags.

| Feature | Status | Notes |
|---------|--------|-------|
| Flash | ✅ | Auto-applied on dark maps when `has_flash` |
| Cut | ✅ | `cutTree` objects, `has_cut` |
| Strength | ✅ | Boulders, `has_strength` |
| Surf | ✅ | See §1 |
| Fly | ❌ | HM02 registered, no handler; needs a destination-picking mode on the Town Map scene (`src/scenes/misc/TownMap.js`) + visited-town flags; proposal at `docs/todo/fly.md` |
| Rock Smash | ❌ | See §15.3 |
| Waterfall | ❌ | See §15.3 |
| Teleport / Dig | ❌ | `teleport_to_pokecenter` / `escape_rope` script commands exist; no field-move hook |
| Soft-Boiled / Milk Drink | ❌ | Transfer HP between party members |
| Sweet Scent | ❌ | Forces a wild encounter on an encounter tile |
| Repel items | ❌ | See §15.1 |
| Itemfinder | ❌ | Hidden items exist (`item` object with `hidden: true`) but no detector |
| Old / Good / Super Rod | ❌ | See §1 |
| Poké Flute gate | ✅ | Route 12/16 Snorlax via `trigger: "item"` + `start_battle` (`worlds/kanto/maps/route12.json`) |
| Silph Scope gate | ❌ | Pokémon Tower has flavour text only; no ghost battles / Marowak gate (§19) |

### 15.6 Emerald-only (lower priority for an FR/LG target)

| Feature | Status | Reference |
|---------|--------|-----------|
| Dive / emerge | ❌ | `TrySetupDiveDownScript` / `TrySetupDiveEmergeScript` |
| Mach vs Acro Bike | ❌ | Only one Bicycle; needed for the slope and rail tiles below |
| Deep sand / muddy slope / bumpy slope / rails | ❌ | `MB_DEEP_SAND`, `MB_MUDDY_SLOPE`, `MB_BUMPY_SLOPE`, `MB_*_RAIL` |
| Cracked floor holes | ❌ | `MB_CRACKED_FLOOR_HOLE` (Sky Pillar) |
| Thin / cracked ice | ❌ | `MB_THIN_ICE` / `MB_CRACKED_ICE` (Sootopolis Gym) |
| Ash grass + Soot Sack | ❌ | `MB_ASHGRASS` (Route 113) |
| Long grass / sand footprints / puddle splash | ❌ | `MB_LONG_GRASS`, `MB_FOOTPRINTS`, `MB_PUDDLE` field effects |
| Diagonal ledges | ❌ | `MB_JUMP_NORTHEAST` etc. |
| Berry trees + Wailmer Pail | ❌ | `MB_BERRY_TREE_SOIL`, `ItemUseOutOfBattle_WailmerPail` |
| Secret bases | ❌ | `MB_SECRET_BASE_*` |
| Pokéblock feeder, slot machine, roulette | ❌ | `MB_POKEBLOCK_FEEDER`, `MB_SLOT_MACHINE`, `MB_ROULETTE` |
| Trick House door, Regi braille puzzle | ❌ | `MB_TRICK_HOUSE_PUZZLE_DOOR`, `ShouldDoBrailleRegicePuzzle` |
| Match Call / step-triggered phone calls | ❌ | `TryStartMatchCall`, `ShouldDoWallyCall` etc. |
| Abnormal weather | ❌ | `AbnormalWeatherHasExpired` |
| Lead-ability encounter effects | ❌ | Synchronize, Cute Charm, Static, Magnet Pull, Pressure/Hustle/Intimidate, Keen Eye (`EM/wild_encounter.c`). FRLG only has Stench / Illuminate (`FR/wild_encounter.c`) — also missing; `encounter.js` uses a flat rate |

### 15.7 Gen 2 / Gen 4 extras

| Feature | Status | Reference |
|---------|--------|-----------|
| Headbutt trees | ❌ | `../decomps/pokecrystal-master/engine/events/overworld.asm`; `headbutt` slot already exists on `encounterTable` |
| Whirlpool | ❌ | pokecrystal / pokeheartgold field moves |
| Rock Climb / Defog | ❌ | `../decomps/pokeheartgold/src/field_move.c` |
| Bug-Catching Contest | ❌ | `../decomps/pokecrystal-master/engine/events/bug_contest/` |

**Suggested order:** Repel + field poison (one shared step counter), fishing (encounter slots already exist), Rock Smash, Waterfall, a party-menu field-move entry point, then the warp-transition styles.

---

## 16. Menus & UI

Decomp references are `../decomps/pokefirered/src/` (`FR/`) unless noted.

| Feature | Status | Notes |
|---------|--------|-------|
| Start menu entries | ✅ | `src/objects/PauseMenu.js`: POKéDEX, POKéMON, BAG, [player], OPTION, SAVE, CLOSE (+ ONLINE, DEBUG extras) (`FR/start_menu.c`) |
| Save prompt | ⚠️ | `OverworldUI.js` saves immediately — no "Would you like to save the game?" yes/no, no info window (location, dex, badges, time), no overwrite warning (`FR/save_menu_util.c`) |
| Party menu actions | ⚠️ | `src/objects/menus/TeamScreen.js` (battle-pr's shared `PartyScreen`) offers SWITCH / SUMMARY / CANCEL only. Missing ITEM (give / take / mail), field-move entries (Cut / Fly / Surf / Strength / Flash / Rock Smash / Waterfall / Dig / Teleport / Soft-Boiled / Milk Drink / Sweet Scent) (`FR/party_menu.c`) |
| Summary screen | ⚠️ | battle-pr's shared `SummaryScreen` (opened from SUMMARY in `TeamScreen.js`; data from `src/objects/menus/monViewAdapter.js`), tabs MOVES / STATS / INFO. STATS has EXP. POINTS, to-next and an exp bar; INFO shows species, type, nature, ability, held item, Pokérus, ID No. and ball. Missing OT name, Trainer Memo (met location / level / nature line), ribbons (`FR/pokemon_summary_screen.c`) |
| Trainer Card | ⚠️ | `src/objects/menus/UserScreen.js`: name, ID No., playtime, location. Missing money, Pokédex count, badges, card stars/colour, back side (Hall of Fame debut, link record, trades) (`FR/trainer_card.c`) |
| Options menu | ⚠️ | `src/objects/menus/OptionScreen.js`: Text Speed, BGM/SFX volume, Window Theme (≈ Frame), Battle Style Shift/Set + extras (Nicknames Ask/Off/Always, Damage Numbers, …), in tabs (Game, Battle, Graphics, Sound). Missing **Battle Scene** on/off, Sound Mono/Stereo, Button Mode (`FR/option_menu.c`) |
| Town Map / region map | ⚠️ | Using the TOWN MAP key item opens `src/scenes/misc/TownMap.js`: the world's generated region map (`worlds/_mapbuild/townmap.py`) with a blinking marker where the player is (outdoors: their zone square; in a cave: its landmark; in a building: the last outdoor spot) and a cursor that names each square. Only Kanto registers one. Missing: the wall map (`MB_REGION_MAP`), zoom, Fly, the Pokédex area view (`FR/region_map.c`) |
| Naming screen | ❌ | Keyboard UI for player / rival / nickname / box names (`FR/naming_screen.c`); see §5 |
| PC box UI | ⚠️ | Text-menu withdraw / deposit only (`PcMenu.js`); no box grid. See §7 (`FR/pokemon_storage_system*.c`) |
| Item PC (deposit / withdraw items) | ✅ | `PcMenu.js` + `bag.pcItems`; no MAILBOX (`FR/player_pc.c`) |
| Fame Checker | ❌ | FRLG key item (`FR/fame_checker.c`) |
| Teachy TV | ❌ | FRLG key item (`FR/teachy_tv.c`) |
| Help system (L/R context help) | ❌ | FRLG only (`FR/help_system.c`, `help_message.c`) |

---

## 17. Pokémon Systems

`D` = `../data` (Pokémon data package). Data is in good shape; most gaps are game-side wiring or UI.

| Feature | Status | Notes |
|---------|--------|-------|
| Personality value, nature, gender, ability slot | ✅ | `D/src/pokemon/personality.js` (`D/docs/StoredMon.md`); party built via `buildStoredMon` (`src/store/modules/party.js`) |
| Shiny generation | ✅ | Data `isShiny` / `shinyValue`; shiny overworld sprites (`overworld_encounter.js`) |
| Trainer ID / Secret ID | ✅ | `src/store/modules/game.js`, `src/utilities/tid.js`; gifts carry the gifter's OT |
| OT name, met location / level, Poké Ball caught in | ⚠️ | Caught Pokémon keep `ball` and `metLevel` (`caughtMon` in `src/battle/applyBattleResult.js`) and the OT's TID / SID. No OT name or met location; needed for the summary Trainer Memo and the met-location friendship bonus (StoredMon.md "Known gaps") |
| Unown forms / Spinda spots | ❌ | No form-from-personality code in data (`FR/pokemon.c` `GetUnownLetter`) |
| Nicknames | ⚠️ | "Do you want to give a nickname?" YES/NO on catch / gift (`src/utilities/nicknamePrompt.js`); the Nicknames option turns it off or (nuzlocke) forces a name every time. Name typed in the browser prompt until there is a naming screen |
| Name Rater | ❌ | Route 15 house NPC is dialogue only |
| Friendship — level-up / vitamins | ✅ | `D/src/mechanics/exp.js` `levelUpFriendship` (Soothe Bell, Luxury Ball); synced back via `party.js` |
| Friendship — other sources | ❌ | Walking (128 steps), fainting, field poison, healing items, massage/haircut NPCs, gym/E4 battles (`FR/pokemon.c` `AdjustFriendship`) |
| Friendship checker NPC | ❌ | Celadon (FRLG) / Verdanturf (RSE) — dialogue only |
| Evolution rule table | ✅ | `D/src/evolution.js` + `D/src/pokemon/evolutions/levelUpEvolution.js`: level, friendship (day/night), Tyrogue, Wurmple, Ninjask/Shedinja `alsoCreates`, Feebas beauty, Everstone |
| Level evolution in game | ⚠️ | After battle via `applyBattleResult.js`; Rare Candy (`src/data/items/rareCandyEffect.js`) only checks plain LEVEL methods, from the world's dex |
| Friendship / time / Tyrogue / Wurmple / Feebas evolution | ⚠️ | Data supports them; game never stores `beauty`; Rare Candy path skips them |
| Shedinja split | ❌ | `alsoCreates` returned by data but ignored by `applyBattleResult.js` |
| Stone evolution | ❌ | No bag → party stone flow (§8) |
| Trade / held-item trade evolution | ❌ | No trade system |
| Duplicate evolution table | ✅ | Removed: the dex UI reads the world's dex (`src/data/dex.js`, data `createDex`), so a world's evolution changes show there |
| Day Care / breeding / eggs / hatching | ❌ | `KantoRoute5PokemonDayCare` scene has warps only; no egg field; data has `getEggGroups()`; Pokérus already skips `isEgg` (`FR/daycare.c`) |
| Egg moves | ❌ | No egg-move data in `D/src/learnsets/` (level-up only) |
| TM / HM / tutor compatibility data | ❌ | `D/src/learnsets/` (`levelUp/gen1.js`–`gen3.js`, `frlg.js`) holds level-up learnsets only; belongs in the data package; game has no teach flow (§8) |
| Move tutors | ⚠️ | `cmd-teach_move` writes a fixed slot (`src/scriptrunner/commands/pokemon.js`); no tutor compatibility data, party pick or forget-move prompt (`FR/party_menu.c` tutor) |
| Move Relearner / Move Deleter | ❌ | Only the level-up forget flow exists (`OverworldUI.js`) (`FR/learn_move.c`) |
| Pokérus | ⚠️ | Infect / spread / daily tick via data + `src/utilities/clockDays.js`; the shared summary shows it (INFO row); no PC indicator, no Nurse Joy message |
| Ribbons | ❌ | No field in StoredMon, no UI |
| Contest conditions / Pokéblocks / Contests | ❌ | Emerald; `beauty` only read by the evolution matcher (`EM/contest*.c`, `pokeblock.c`) |
| Berries (pouch, planting, Berry Crush, Berry Powder) | ❌ | Held-berry battle effects only (`D/src/items/held/gen_3.js`) (`FR/berry.c`, `berry_crush.c`) |
| RSE learnsets | ✅ | Gen 3 level-up moves come from pokeemerald (`D/src/learnsets/levelUp/gen3.js`, read by `getLevelUpMoves` in battle-pr's `ExpPhase` and by `buildMon`); `D/src/learnsets/frlg.js` is only the fallback. There is no separate FRLG table in the generated set |

---

## 18. Social, Events & Post-game

| Feature | Status | Notes |
|---------|--------|-------|
| NPC in-game trades | ❌ | Cerulean / Route 15 etc. houses have dialogue only; no `trade` command or trade scene (`FR/trade_scene.c`, trades table in `FR/data/trade.h`) |
| Link trading | ⚠️ | Message types in `src/multiplayer/protocol.js` relayed by the server; no client handler or trade UI |
| Link battles | ❌ | Not supported in battle-pr |
| Union Room / Wireless | ❌ (custom alternative) | `src/multiplayer/` online rooms fill a similar role |
| Mystery Gift / event distributions | ❌ | Mew / Deoxys / Aurora & Mystic Ticket islands (`FR/mystery_gift*.c`) |
| Roaming legendaries | ❌ | Raikou / Entei / Suicune (FRLG post-game), Latias / Latios (RSE) (`FR/roamer.c`) |
| Hall of Fame record + PC | ❌ | `KantoPokemonLeagueHallOfFame` scene is empty (`FR/hall_of_fame.c`, `hof_pc.c`) |
| Game Corner (slots, prize exchange) | ❌ | Scenes + Rocket poster script only; Coin Case stub (`../data/src/items/CoinCase.js`); no coin balance in `game.js` state (`FR/slot_machine.c`, `coins.c`) |
| Sevii Islands (FRLG post-game) | ❌ | No maps |
| Trainer Tower / Battle Tower / Battle Frontier | ❌ | Not in game or engine (no Lv50 normalisation / item clause) |
| Pokémon Contests | ❌ | Emerald; see §17 |
| Secret Bases | ❌ | Emerald; see §15.6 |

---

## 19. Battle Engine (battle-pr) Gaps

battle-pr itself is broad. Per its coverage tests, every Gen 1–3 move has an effect (`../data/src/moves/attrs/attrs.test.js`) and all 76 Gen 3 abilities are registered. Held items cover every Gen 3 hold effect. Weather, statuses, the Gen 3 damage formula, crit stages, the type chart, type-based physical/special, turn order, Pursuit, escape, catch (all balls except Safari), EXP / EVs / Lucky Egg / Amulet Coin / Pay Day / Pickup, level-up forget prompt, HP/EXP tweens and ball shake are all ✅. The gaps are below; most are game-side wiring.

### 19.1 Missing battle modes

| Feature | Status | Notes |
|---------|--------|-------|
| Safari Zone battle (Bait / Rock / Safari Ball) | ❌ | "Not supported" in `../battle/docs/BattleTypes.md`; Safari Ball missing from `../data/src/items/battle/balls.js` |
| Ghost Marowak / unidentified ghosts | ❌ | Only `options.canCatch:false`; no "GHOST" identity, "too scared to move", "Get out… get out…" (needs Silph Scope check in game) |
| Double battles in game | ❌ | Engine ✅ (`trainerDouble` golden test); game never sets `format` |
| Partner doubles (Steven) | ❌ | Engine supports `player.trainers` with `controller:'ai'`; not wired |
| Two-trainer enemy side (multi / double-spot) | ❌ | Engine: "Multi battles work on the player's side only" |
| Battle Tower / Frontier rules | ❌ | No level normalisation or item / species clauses |
| Link battles | ❌ | Not planned in battle-pr |

### 19.2 Presentation

| Feature | Status | Notes |
|---------|--------|-------|
| Per-move animations | ⚠️ | Hit flash/shake, faint, send-out only; see `docs/ideas/battle-animations.md` |
| Battle Scene on/off option | ❌ | Engine has a `speed` multiplier only; game Options lacks the toggle |
| Battle Style Shift / Set | ✅ | Battle Style option (default Shift) → `options.battleStyle` on trainer battles; the engine's `ShiftOfferPhase` asks "Will {player} change POKéMON?" before a trainer's next Pokémon (single battles) |
| Pokémon cries | ❌ | No cry assets in game or engine |
| Trainer-class intro music / transitions | ⚠️ | Generic trainer / wild themes; no gym-leader / rival / legendary-specific themes or swirls |

### 19.3 Game → engine wiring (`src/battle/toBattleConfig.js`, `applyBattleResult.js`)

| Engine supports, game doesn't pass / read | Effect |
|---|---|
| `format: 'double'`, `player.trainers` | All battles single |
| `enemy.items`, `enemy.aiFlags` | Trainers never use items; AI flags unused |
| `field.weather` | Rain / sand / snow routes don't carry weather into battle |
| `field.terrain: 'UNDERWATER'`, `field.fishing` | Dive Ball bonus never applies; fishing encounters not flagged |
| `player.expShare` (on/off switch) | `'key-item'` / `'toggle'` Exp Share modes can't be switched |
| `result.alsoCreates` | Shedinja never created |
| `result.trainers` | Unused |

Also: the trainer AI is PokeRogue-style scoring (`../battle/docs/AI.md`), not a port of the FRLG / Emerald `battle_ai_scripts.s` flags (CHECK_VIABILITY, SETUP_FIRST_TURN, RISKY, HP_AWARE…), so trainers behave differently from the cartridge.

---

## Milestone Roadmap

Ordered roughly by impact on "playability" as a game rather than a tech demo.

### Milestone 1 — Playable Loop ✅ (mostly)
_Goal: player can start a new game, receive a starter, and battle both wild Pokémon and one trainer._

1. ~~Yes/No prompt, trainer sight → battle, prize money / defeated flag, title screen, starter selection, first rival battle, party heal, shared Pokémon Center~~ ✅
2. **Name entry flow** — new-game naming screen for player / rival (§5, §16)
3. **Heal-location bind** — commit `game/SET_HEAL_LOCATION` on Kanto Center entry / heal (§7)

### Milestone 2 — Core Region (mostly ✅)
_Goal: full Kanto traversal with gym progression._

1. ~~Badge state~~ ✅ · ~~Interiors~~ ✅ · ~~Major dungeons~~ ✅ · ~~8 gyms~~ ✅ · ~~Badge-gate NPCs~~ ✅ · ~~Poké Mart buy~~ ✅
2. **PC box storage UI** — urgent: today the PC soft-locks the player (§7)
3. **Party menu: Item + field moves** — give/take held items; Fly / Rock Smash / Waterfall / Soft-Boiled hooks; tie HMs to badges + known move (§16, §15.5)
4. **TM / HM teaching + evolution stones from the bag** (§8)
5. **Champion fight + Hall of Fame + credits** (§2, §5, §18)
6. **Later rival encounters** (§5)
7. **Shop sell flow** (§7)
8. **Gym puzzles / dungeon mechanics** — warp pads, strength switches, holes, currents (§15)

### Milestone 3 — Audio ⚠️
1. ~~Audio manager, per-map BGM, battle music, SFX~~ ✅
2. **Region BGM coverage** — tracks for each town / route / dungeon / gym / League (§10)
3. **Fanfares** — item-get, badge, heal, evolution-complete (§10)
4. **Pokémon cries** (§10, §19.2)

### Milestone 4 — Polish & Completeness
1. **Step counter** → Repel, field poison, friendship, VS Seeker, Safari steps (§15.1)
2. **Fishing** (§1)
3. **Town Map UI → Fly** (§16, §15.5)
4. **Summary / Trainer Card / Options / save-prompt parity** — OT, held item, met data, Battle Scene (§16, §17)
5. **White-out sequence** + healing animation (§11, §7)
6. **Pokédex flavour text** (§9)
7. **Door / stair / warp-pad transitions** (§15.2)
8. **Overworld weather → battle**, trainer items, doubles (§19.3)
9. **Following Pokémon dialogue** (§12)

### Milestone 5 — End-game & side systems
1. **Safari Zone mode** — fee, Safari Balls, step limit, Bait/Rock battle (§2, §19.1)
2. **Pokémon Tower ghosts + Silph Scope** (§15.5, §19.1)
3. **Game Corner** — coins, slots, prize exchange (§18)
4. **NPC in-game trades + trade evolution** (§17, §18)
5. **Day Care / eggs / egg moves** (§17)
6. **Move tutors / relearner / deleter / Name Rater** (§17)
7. **Roaming beasts, Sevii Islands, Mystery Gift islands** (§18)

### Milestone 6 — Replayability & Extended Modes
1. **Exp Share toggle** — pass the on/off switch for `'key-item'` / `'toggle'` modes (§13); see `docs/ideas/exp-share.md`
2. **Difficulty system** — see `docs/ideas/challenge-mode.md`
3. **Randomizer — item balls / trainer teams / gifts / seed entry** — see `docs/ideas/randomizer.md`
4. **Archipelago support** — see `docs/ideas/archipelago-support.md`
5. **Link trading UI over `src/multiplayer/`** (§18)

---

## Summary Table

| System | Current | Still Missing |
|--------|---------|---------------|
| Movement | ✅ Walk, run, bike, surf, ledges, ice, spin tiles | Fishing, Waterfall, currents, forced-walk tiles (§15) |
| Overworld interactions | ✅ See §15 "Already covered" | Step counter (Repel, poison, friendship, VS Seeker), door/stair/warp-pad warps, field-move menu, Rock Smash, holes |
| Maps | ✅ 224 Kanto maps: towns, routes, interiors, dungeons, gyms, Victory Road, E4, legendaries | Champion trainer, Hall of Fame script, Safari mechanics, Sevii Islands |
| NPCs | ✅ Dialogue, wander, trainer sight, dynamic spawn, badge gates | Rematches, portraits, double-spot trainers, trainer items |
| Trainer battles | ✅ Full flow + gym leaders + E4 + tutorial mode | Champion, doubles, later rivals |
| Dialogue | ✅ Linear + yes/no + conditions + triggers + gating | Portraits, `choice` script command |
| Story / Progression | ✅ Title, starter, first rival, Pokédex delivery, badges | Naming screen, Champion / HoF / credits, post-game |
| Poké Centers | ✅ Shared interior + heal | Heal-location bind, heal animation |
| Poké Marts | ✅ Buy flow | Sell |
| PC boxes | ⚠️ Withdraw / deposit menu, box saved; item PC done | Box grid UI, move / release, MAILBOX, PCs in Pokémon Centers |
| Items (overworld) | ✅ Pickup, bag, key items, Rare Candy / vitamins / PP Up | Repel, rods, Fly, give/take held items, TM teach, stones, sell |
| Menus | ⚠️ Start menu, party, summary, trainer card, options exist | Party Item/field moves, summary OT name/memo, card badges, Battle Scene option, save prompt, Town Map |
| Pokémon systems | ✅ Personality, nature, shiny, TID/SID, friendship (level-up), evolution rules | OT name / met location, Day Care/eggs, trades, tutors/relearner, Unown forms, Shedinja, stone/trade evolutions |
| Pokédex | ✅ Seen/caught, National 386, mon detail, learnset, area map | Flavour text, habitats |
| Audio | ✅ Manager + per-map BGM + SFX | Most region tracks, fanfares, cries |
| Visual polish | ✅ Title, intro, grass rustle, battle flash, exclamation, follower | White-out text, reaction sprites, shadows, door animation |
| Scriptable events | ✅ 16 command modules | `choice`, `trade`, `choose_party_mon`, coins, eggs, nickname, fanfare |
| Save / Load | ✅ Full | Save confirmation prompt |
| Battle engine | ✅ All Gen 3 moves / abilities / held items / mechanics (battle-pr) | Safari, ghost, multi-enemy, Frontier rules, cries, move animations, FRLG AI scripts |
| Battle wiring | ⚠️ Singles, trainer class, badges, time of day | Doubles, weather, trainer items, Exp Share switch, Shedinja, Dive/fishing flags |
| Social / post-game | ❌ | Trades, Game Corner, Hall of Fame, roamers, Mystery Gift, Battle Tower |
| Game modes | ✅ Vanilla / Nuzlocke / random encounters / random learnsets / entrance randomizer / max IVs / infinite TMs | Difficulty, trainer/item/gift randomizer, seed entry, Archipelago |
