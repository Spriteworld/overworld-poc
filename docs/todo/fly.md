# HM Fly — Design Proposal

Status: **proposal**, not yet implemented.

> **Status (2026-12-07):** still not implemented (`has_fly` is commented out in `src/data/gameFlags.js`). The HM02 Fly
> item exists (`worlds/kanto/items.js`). Paths below were updated: `KantoWorld` is `worlds/kanto/scenes/KantoWorld.js`,
> the Kanto master is `worlds/kanto/master/maps/kanto.json`, object types are in `worlds/_base/tileset/objecttypes.json`.
> `TeamScreen` now uses battle-pr's shared `PartyScreen` with `FIELD_PARTY_MENU` (SWITCH / SUMMARY / CANCEL); a
> "Use Move" entry would be a new menu entry passed to it (battle-pr [SharedPartyUI.md](../../../battle-pr/docs/SharedPartyUI.md)).

This doc describes how Fly could be layered onto the existing HM / pause-menu / warp systems. The core idea: selecting Fly from a party Pokémon's move list opens a **TownMap** scene that shows the Kanto world with selectable markers on every **visited outdoor** town. Confirm on a marker warps the player there with a short flight transition.

No new save-format changes needed beyond one game flag (`has_fly`) and reuse of the existing `visited_*` flags.

---

## 1. Overview

**Goals**
- Reuse `src/data/gameFlags.js` `visited_*` flags as the source of truth for fly-reachable towns — no new registry unless the per-town spawn tile overrides need somewhere to live.
- Reuse Tiled `warpLocation` anchors already authored in each town for the landing tile.
- Reuse the existing pause-menu scene transitions (`PauseMenu._transitionTo`, `TeamScreen` → detail, etc.) — Fly is entered from the team screen, not the bag.
- Fly cannot be used indoors, from certain scripted states, or when no destination is visited other than the current one.

**Non-goals**
- No per-Pokémon riding sprites in v1 (the flight is a transition animation, not a ridable mount).
- No "fly to any explored tile" — destinations are town-granular.
- No in-flight encounters / puzzles.

---

## 2. Preconditions

1. **The HM itself.** Uncomment `has_fly: false` in `src/data/gameFlags.js:30` and register `"HM Fly"` in `src/store/modules/bag.js` `KEY_ITEMS` (line 2), same way `Bicycle` is. Acquisition is a `give_item` script command — nothing new at the scripteditor level.
2. **At least one Pokémon knows Fly.** The teach flow already exists via `teach_move` (`src/scriptrunner/commands/pokemon.js:74–83`); no change there. Which species can learn Fly is a data question handled by FRLG learnsets.
3. **Player is outdoors.** Gate entry on `!scene.config?.inside` so Fly is unavailable in caves, gyms, Pokécenters, etc. Same predicate `GameMap.js:623` already uses to skip `SET_LAST_OUTDOOR_LOCATION`.
4. **Not inside a script runner / disabled input state.** Gate on `registry.get('player_input') === true` and `!scene._activeScriptRunner`.

---

## 3. Move-selection entry point

Today `src/objects/menus/TeamScreen.js` opens a Switch / Details / Cancel submenu on confirm. The existing plan for HM field moves is to let the player drill into a Pokémon's moves and pick one to use outside of battle. The relevant surface for Fly:

- `TeamScreen` → pick a Pokémon → submenu now includes a new entry **"Use Move"** (gated on the lead knowing at least one field-usable move), sibling to Switch / Details / Cancel.
- Selecting "Use Move" transitions to a new screen `TeamUseMove` that lists the Pokémon's four moves and marks the field-usable ones as selectable (greyed otherwise — same MonDetail.js move-list styling).
- Selecting `Fly`:
  - Validate preconditions (section 2). On failure show a toast (`toast` in OverworldUI already wired) and return to the team submenu — no state change.
  - On success, close the pause menu and emit a new event **`use-field-move`** with payload `{ move: 'Fly', pid: <party pid> }`. OverworldUI listens the same way it listens for `use-key-item` (`src/scenes/misc/OverworldUI.js:290–303`). For Fly specifically, the handler launches `TownMap` (section 4).

This keeps the branch point uniform — every future field move (Cut-as-move, Dig, Teleport, Softboiled, etc.) arrives through `use-field-move` with its own handler. The existing interactable-driven HMs (Cut, Strength) are **unaffected**; they keep their current in-world interact flow. Fly is the first HM that's a pure menu action.

---

## 4. TownMap scene

A new Phaser scene `TownMap` is launched by OverworldUI on `use-field-move { move: 'Fly' }`. It draws a zoomed-out view of Kanto with cursor-selectable markers:

**Data source.** `KantoWorld._initLocationZones()` (`worlds/kanto/scenes/KantoWorld.js:58–79`) already parses the `maps` objectgroup from `kanto.json` (master: `worlds/kanto/master/maps/kanto.json`). Refactor that parser into a shared `src/data/kantoZones.js` helper that returns `{ name, rect, bgm }` per zone. TownMap uses it on create.

**Render.** Two realistic options — pick one in v1, keep the other in a comment:

- **(a) Mini-tilemap.** Load `kanto.json` as a Phaser tilemap, scale the camera so the whole region fits in ~640 × 480. Draw markers as sprites at the zone-rect centres. Highest fidelity, heaviest; reuses existing tilemap pipeline; may need a simplified tileset variant to avoid rendering NPC/interaction layers.
- **(b) Static image.** Pre-render a PNG of the Kanto overworld at the same resolution (one-time `kanto.world` export) and overlay markers from the zone data. Cheaper, no tileset coupling. Worse fidelity. Recommended for v1.

Either way, each visited outdoor zone (one whose `visited_*` flag is `true`) shows a **selectable marker**. Zones with the flag `false` are rendered dimmed and non-selectable. The player's current town gets a distinct "you are here" marker and is not selectable.

**Cursor.** Arrow keys cycle selection through markers in screen-position order (column-major, ties broken by row). The marker label (town name) is rendered below the map. Z confirms, X cancels.

**Cancel.** Re-opens the pause menu at the team screen so the player lands back where they started — same pattern PauseMenu screens already use when they `_transitionTo('team')`.

**Mapping marker → destination.** Each zone-name is mapped to a `{ sceneKey, warpLocationName }` pair. Author this as a plain JS registry:

```js
// src/data/flyDestinations.js
export const FLY_DESTINATIONS = {
  pallet:   { scene: 'KantoWorld', warp: 'PalletFlyPoint',   label: 'Pallet Town',    flag: 'visited_pallet'   },
  veridian: { scene: 'KantoWorld', warp: 'VeridianFlyPoint', label: 'Viridian City',  flag: 'visited_veridian' },
  pewter:   { scene: 'KantoWorld', warp: 'PewterFlyPoint',   label: 'Pewter City',    flag: 'visited_pewter'   },
  // …
};
```

The `warp` value is a `warpLocation` Tiled object placed on the KantoWorld interactions layer (one per town, manually authored to the tile we want the player to land on — typically just outside the Pokécenter). `warp.js::resolveWarpLocation` already returns `{ x, y, dir, charLayer }` for a named `warpLocation` (`src/objects/interactables/warp.js:114–128`), so the landing logic is already written.

**Why not reuse `healLocation`?** `healLocation` only tracks the *most recent* Pokécenter the player healed at. Fly needs a destination-per-town, not one-per-save. Keep them separate.

---

## 5. Flight transition

On confirm:

1. `TownMap` stops, OverworldUI runs a short fade-out (`transitionRect` tween — already used for battle transitions, `OverworldUI.js:141–165`).
2. Optional: spawn the flying Pokémon sprite silhouette over the map (the `pokemon-sprite` idle frames — any bird-shaped mon), zoom it toward the destination marker, swap to a screen-centred player-on-mount sprite. v2.
3. OverworldUI calls the existing scene transition pattern — `this.scene.stop(currentMap); this.scene.start(destination.scene, { playerLocation: ... })` — with `playerLocation` resolved from the warp anchor as if a real `warp_player` scriptable fired.
4. Fade-in, player lands facing the direction stored on the `warpLocation`.

v1 can ship without step 2 — just fade out, warp, fade in. The mount animation is a pure visual upgrade.

---

## 6. Failure cases and UX

| Case | Handling |
|------|----------|
| Player is indoors | Toast "Can't use Fly here!" and abort before opening TownMap. |
| Player's Pokémon doesn't know Fly | Move shown greyed on `TeamUseMove`; confirm is a no-op (or menu feedback sound). |
| Only the current town is visited | Open TownMap but the only marker is the "you are here"; X cancels back. Consider pre-empting with a toast "Nowhere to fly to yet" and not opening the scene at all. |
| Player cancels on TownMap | Return to team submenu, pause menu stays open. |
| An `_activeScriptRunner` is running | `use-field-move` is ignored — the `registry.player_input` gate already prevents entering the pause menu mid-script, so this usually can't happen, but the event handler should early-return defensively. |
| Fly pressed while on bike | Same as Surf: dismount automatically before triggering, or block and toast. Pick one when surf lands — match its behaviour. |
| Party wiped state | Can't open pause menu anyway, so no special case. |

---

## 7. Authoring per-town landing tiles

One Tiled object on the KantoWorld interactions layer per town, type `warpLocation`, named `<Town>FlyPoint`, with `facing-direction` and `layer` properties. Example:

```
name: PalletFlyPoint
type: warpLocation
x:    2592
y:    9216
properties:
  facing-direction: down
  layer:            ground
```

Authored in `worlds/kanto/master/maps/kanto.json` (the master), propagated into per-town files by `worlds/_mapbuild/update_maps.py kanto`. Keep them visually at the tile the player expects — typically a few tiles south of the Pokécenter door.

The registry in section 4 references these by name, so the coordinates stay in Tiled and the JS code stays coordinate-free.

---

## 8. Incremental rollout

1. **Plumbing:** `has_fly` flag + `KEY_ITEMS` entry + `FLY_DESTINATIONS` registry + one `warpLocation` in Pallet as a test bed.
2. **TeamScreen "Use Move" branch:** opens a stub `TeamUseMove` that lists moves; Fly entry emits `use-field-move` and triggers a plain warp to Pallet's fly-point (no TownMap yet).
3. **TownMap v1 (static image):** cursor-selectable markers, dimmed-for-unvisited, cancel returns to team.
4. **Polish:** flight transition animation, per-Pokémon species silhouette, arrival sound effect.
5. **TownMap v2 (optional):** swap the static image for the mini-tilemap render if fidelity is worth the cost.

Each step ships something usable; stopping between any two steps leaves the game in a coherent state.

---

## 9. Open questions

- **Party-wide learn list.** Which species learn Fly in this build is a pokemon-data question — the TeamUseMove screen only needs to ask "does move.name === 'Fly' appear in this mon's moves"; it doesn't need learnset awareness itself.
- **Inside / outdoor distinction for KantoWorld-sub-scenes.** Some destinations are stand-alone scenes (e.g. `ViridianCity` when on its own map). Others are zones inside `KantoWorld`. The registry handles this naturally (`scene: 'ViridianCity'` vs `scene: 'KantoWorld'`) — but the map-enter flow needs to pick the right scene key per destination. Authoring question, not engine.
- **Visit detection for map-inside towns.** Today `visited_*` flags are set by map-enter scripts (or from Tiled — needs verification). If a player walks into a town but never enters the scripted area that sets the flag, Fly can't reach it. Either auto-set the flag from `GameMap.js`'s `SET_LAST_OUTDOOR_LOCATION` step (if `config.mapName` matches a registry entry), or author `map_enter` scripts per town that set the flag.
- **Saving fly points across game-mode resets.** `visited_*` lives in `gameFlags`, already persisted. No extra work.

---

## 10. File-touch summary

**Character package**
- `src/data/gameFlags.js:30` — uncomment `has_fly: false`.
- ~~`src/store/modules/bag.js:2` — add `'HM Fly'` to `KEY_ITEMS`.~~ Done: `Items.HM02Fly` is in `worlds/kanto/items.js`.
- `src/data/flyDestinations.js` (new) — `{ flag, scene, warp, label }` per town.
- `src/data/kantoZones.js` (new, extracted from `KantoWorld._initLocationZones`) — shared zone parser.
- `src/objects/menus/TeamScreen.js` — add "Use Move" submenu entry (a custom menu passed to battle-pr's `PartyScreen` in place of `FIELD_PARTY_MENU`).
- `src/objects/menus/TeamUseMove.js` (new) — move-list screen, emits `use-field-move`.
- `src/scenes/misc/TownMap.js` (new) — the map-picker scene.
- `src/scenes/misc/OverworldUI.js` — listen for `use-field-move`, branch on move name; Fly launches `TownMap`, handles the eventual warp-on-confirm.
- `worlds/kanto/master/maps/kanto.json` — add `*FlyPoint` `warpLocation` objects on the interactions layer for every registered town. Run `npm run maps` (`worlds/_mapbuild/update_maps.py`).
- `worlds/_base/tileset/objecttypes.json` — nothing new required (reuses existing `warpLocation` class).
- `docs/scriptables.md` — document `use-field-move` once implemented (and maybe a `give_hm` helper if we want scripts to hand out HMs more declaratively).

**Rebuild discipline:** no `@spriteworld/battle` or `@spriteworld/pokemon-data` changes expected for v1, so no sibling-package rebuilds.
