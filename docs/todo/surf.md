# Surf — Implementation TODO

Status: **implemented** — see the `SURF` state in `src/objects/characters/Player.js`, the HM03 item's `onUse` (@spriteworld/data `HM03Surf.js`, run by `src/utilities/keyItemUse.js`), and the implicit surf table in `src/objects/interactables/encounter.js`. This doc is kept as the original design record. Remaining water mechanics (Waterfall, Dive, currents, fishing) are tracked in `docs/gen3-requirements.md` §15.

Most of the plumbing mirrors the existing Bicycle flow — same state-machine shape, same texture-swap hook, same key-item entry point. The only genuinely new work is water-tile detection, the mount/dismount boundary, and surf-only encounter tables.

---

## 1. Goals

- Player with `has_surf` can step onto water when facing a water tile with a Water-type party member present.
- On mount, the overworld sprite swaps to the `_surf` variant and the player moves across water at a fixed speed.
- Moving from water back onto land auto-dismounts.
- Water tiles can have their own encounter zones (Magikarp, Tentacool, etc.).

Non-goals for v1:
- No waterfall / whirlpool / diving.
- No party-member animation riding with the player.
- No HM move menu UI — acquiring HM03 just flips the `has_surf` flag via `cmd-set_flag`.

---

## 2. Data model

### Flag

`src/data/gameFlags.js:34` already has `// has_surf: false,` commented out. Uncomment it. No other flag plumbing needed — `has_cut` / `has_bike` already use this pattern.

### Store state

Add alongside `onBike` on the `game` Vuex module:

| Field | Where | Shape |
|-------|-------|-------|
| `onSurf` | `src/store/modules/game.js:11` | `boolean`, default `false` |
| `SET_ON_SURF` mutation | `src/store/modules/game.js:60` (near `SET_ON_BIKE`) | `(state, v) => state.onSurf = v` |
| `LOAD` branch | `src/store/modules/game.js:97` (near the `onBike` line) | `if (saved.onSurf != null) state.onSurf = saved.onSurf;` |
| `RESET` branch | `src/store/modules/game.js:118` | `state.onSurf = false;` |
| `sw_game` save blob | `src/store/index.js:15–33` | add `onSurf: state.game.onSurf,` |

---

## 3. Player state: `SURF`

The Bicycle state is the model. Everything below is a near-duplicate with a different speed and texture suffix.

### State constant

`src/objects/characters/Character.js:61–70` — add one line:

```js
this.stateDef = {
  IDLE: 'idle',
  MOVE: 'move',
  BIKE: 'bike',
  SURF: 'surf',   // NEW
  LOOK: 'look',
  ...
};
```

### Enter/exit callbacks on `Character`

Mirror `bikeOnEnter` / `bikeOnExit` at `src/objects/characters/Character.js:317–333`:

```js
surfOnEnter() {
  this._baseMovementState = this.stateDef.SURF;
  const surfTexture = this.config.texture + '_surf';
  if (this.config.scene.textures.exists(surfTexture)) {
    this.setTexture(surfTexture);
  }
  this.gridengine.setWalkingAnimationMapping(this.config.id, this.characterFramesSurfDef());
  this.look(this.getFacingDirection());
}
surfOnExit() {
  this._baseMovementState = this.stateDef.IDLE;
  this.setTexture(this.config.texture);
  this.gridengine.setWalkingAnimationMapping(this.config.id, this.characterFramesDef());
  this.look(this.getFacingDirection());
}
```

`characterFramesSurfDef()` can start as `return this.characterFramesDef();` — the `_surf` sheets follow the same 16-frame layout as walk. Tune later if we want water-specific animation cycling.

### Registration on `Player`

`src/objects/characters/Player.js:26–30` adds the BIKE state; add a SURF block alongside:

```js
.addState(this.stateDef.SURF, {
  onEnter:  this.surfOnEnter,
  onUpdate: this.surfOnUpdate,
  onExit:   this.surfOnExit,
})
```

### Per-tick update

Copy `bikeOnUpdate()` at `src/objects/characters/Player.js:174–194`, swap the speed (Gen 3 surf ~ 4, vs. bike 20), and add a **dismount check** after movement:

```js
surfOnUpdate() {
  if (this.config.scene.registry.get('player_input') === false) return;
  const im = getInputManager();
  this.gridengine.setSpeed(this.config.id, 4);

  if (im?.isDown(Action.CONFIRM) && im.getDuration(Action.CONFIRM) < 80) {
    this.handleInteractables();
  } else if (im?.isDown(Action.LEFT))  this.handleMove(Direction.LEFT);
  else if (im?.isDown(Action.RIGHT)) this.handleMove(Direction.RIGHT);
  else if (im?.isDown(Action.UP))    this.handleMove(Direction.UP);
  else if (im?.isDown(Action.DOWN))  this.handleMove(Direction.DOWN);

  // Auto-dismount on land (see §5 for isWaterTile).
  if (!this._onWaterTile()) {
    this.stateMachine.setState(this.stateDef.IDLE);
    store.commit('game/SET_ON_SURF', false);
  }

  EventBus.emit('player-move-complete', this);
}
```

### Scene-load restoration

`src/objects/interactables/player.js` (the plugin) already restores BIKE on load. Find that block and add the mirror branch for `store.state.game.onSurf → SURF`. It's a two-line addition right next to the bike restore.

---

## 4. Water tiles

> As built (2026-12-07): water is the map's `water` tile layer, not a tile property — `GameMap.isWaterTile(x, y)` (`src/objects/GameMap.js`) is true where that layer has a tile.

Tileset tiles need a way to be identified as water. Two knobs on the Kanto tilesets (then `src/tileset/maps/kanto_common.json`, `kanto.json`, `kanto_inside.json`; tilesets are now in `worlds/_base/tileset/` and `worlds/kanto/tilesets/`):

1. **`water: true`** custom property on each water tile. This marks the tile as surfable and as dismount-boundary (absence = land).
2. **`ge_collide: false`** — let the player enter once in SURF state. Collision while on land is handled separately (see §5).

A helper on `GameMap`:

```js
// src/objects/GameMap.js — alongside isCharacterOnTile
isWaterTile(x, y) {
  const map = this.config.tilemap;
  for (const layer of map.layers) {
    const t = map.getTileAt(x, y, true, layer.name);
    if (t?.properties?.water) return true;
  }
  return false;
}
```

`Player` can then expose `_onWaterTile()` as a thin wrapper over the scene's `isWaterTile(gridEngine.getPosition(id).x, y)`.

### Land blocking while off-surf

Water should still block walking when the player is in IDLE/MOVE (today it doesn't — there's no water treatment). Two options:

- **A (easier):** Mark water tiles `ge_collide: true` by default, and clear the collision on entry into SURF (toggle via GridEngine's per-layer collision config). Reverts on exit.
- **B (cleaner):** Put water on its own `charLayer: 'water'`. `ground` characters collide with water's collision layer; `SURF` state temporarily re-parents the player's `charLayer` to `water`.

Recommend **A** for v1 — simpler, doesn't require rewriting existing maps. Revisit if we need characters on land and water simultaneously (NPC fishermen, sailors).

---

## 5. Mount trigger

Gen 3 surf mounts when the player presses A while facing a water tile and a party member knows Surf (or the HM flag is on). Reuse the existing `use-key-item` flow for the HM, plus an interact check on the facing tile.

### Path: key-item-style

`src/scenes/misc/OverworldUI.js:290–303` handles `use-key-item` for the Bicycle. Extend the handler with a `Surf` branch:

```js
this.game.events.on('use-key-item', (itemName) => {
  if (itemName === 'Bicycle')   { /* existing */ return; }
  if (itemName === 'Surf (HM03)') {
    if (!store.state.game.gameFlags.has_surf) { /* "Can't use yet" toast */ return; }
    const player = /* …existing lookup… */;
    const facing = player.getPosInFacingDirection();
    if (!mapScene.isWaterTile(facing.x, facing.y)) return;
    // Optional: check that at least one party member has Surf in its moveset.
    player.stateMachine.setState(player.stateDef.SURF);
    store.commit('game/SET_ON_SURF', true);
    // Step onto the water tile so the player is standing on water.
    player.handleMove(player.getFacingDirection());
  }
});
```

Register `Surf (HM03)` as a key item so the bag row can `use` it — the key-item set lives in `src/store/modules/bag.js` (the `KEY_ITEMS` export referenced at `src/scenes/misc/OverworldUI.js:7`).

### Optional path: auto-prompt on interact

If the player walks up to water and presses Z (without opening the bag), we could show `"Would you like to use Surf?"` yes/no. That's a thin wrapper around the above; defer to v2.

---

## 6. Water encounters

The encounter plugin already supports named encounter tables keyed per zone (`src/objects/interactables/encounter.js`, zone `tableId` from the `table-id` Tiled property). No new plumbing required:

1. In Tiled, draw the encounter rect over the water.
2. Set `table-id: "surf"` (or per-route variants).
3. Add a `surf` key to the map's `encounter-table` class property with the usual `[{ species, rarity, level-range-min, level-range-max }, …]` shape.

**Gating by surf-state:** either

- Check `store.state.game.onSurf` inside the encounter plugin before rolling a zone whose table key is `surf`, or
- Put a `surf-only: true` flag on the zone and skip when the player isn't in SURF.

The first is simpler — recommended.

---

## 7. Dismount boundaries

Three cases:

| Case | Handling |
|------|----------|
| Walk from water onto a land tile | `surfOnUpdate` check in §3 auto-transitions to IDLE and clears `onSurf`. |
| Walk into a warp tile from water (e.g. cave entrance on an island) | Warp plugin runs; on arrival, `player.js` restores from `onSurf`. Setting `onSurf = false` in the warp properties (`dismount-on-warp: true`) would let map authors opt out of persistent surf across warps. v1 can just always persist. |
| Open the bag while surfing, use Surf again | No-op or dismount — decide during implementation. Simplest: dismount iff currently on water AND next tile in facing direction is water. |

---

## 8. Files to touch (checklist)

New or modified in this order:

1. `src/data/gameFlags.js` — uncomment `has_surf`.
2. `src/store/modules/game.js` — add `onSurf`, `SET_ON_SURF`, extend `LOAD` / `RESET`.
3. `src/store/index.js` — include `onSurf` in the `sw_game` save blob.
4. `src/objects/characters/Character.js` — add `SURF` to `stateDef`, add `surfOnEnter` / `surfOnExit` / `characterFramesSurfDef`.
5. `src/objects/characters/Player.js` — register SURF state, add `surfOnUpdate` and `_onWaterTile` helper.
6. `src/objects/interactables/player.js` — restore `SURF` from `store.state.game.onSurf` on scene load (near the bike restore).
7. `src/objects/GameMap.js` — `isWaterTile(x, y)` helper.
8. `src/tileset/maps/*.json` — add `water: true` to water tiles (and reconcile `ge_collide` per §4 option A).
9. `src/store/modules/bag.js` — add `"Surf (HM03)"` to `KEY_ITEMS`.
10. `src/scenes/misc/OverworldUI.js` — extend `use-key-item` handler.
11. Map JSONs that have reachable water — draw a test encounter zone with `table-id: "surf"` and define the `surf` table in map-settings.

---

## 9. Test plan

1. Fresh save, walk to a water tile without `has_surf` → player can't enter (land collision holds).
2. `set_flag has_surf true` in debug, use the HM key item facing water → player mounts, sprite swaps to `red_surf`, moves onto the tile.
3. Move around on water → speed feels right, animation cycles.
4. Move off onto land → auto-dismount, sprite returns to `red`.
5. Encounter roll on a `table-id: "surf"` tile while surfing → surf-only species pool fires.
6. Encounter roll while in IDLE on the same tile should never happen (player can't walk there unmounted).
7. Save & reload → `onSurf` restores; if saved on a water tile, player loads already in SURF state.
8. Warp to another map while surfing → v1 persists `onSurf`; confirm the other map doesn't softlock on a land tile (for v1, just surf in non-island maps for the test).

---

## 10. Open questions

- **Party-member requirement.** Gen 3 gates Surf behind a Water-type party member. We can skip for v1 (flag alone suffices) and layer the check in later.
- **Jumping off a ledge onto water.** Ledge jump lands player on the next tile; if that tile is water and `has_surf` is set, do we auto-mount? Probably yes, but v1 can require a manual use.
- **NPCs on water.** Sailors, fishermen. Need a dedicated `charLayer: 'water'` at that point — this is the trigger to move from §4 option A to option B.
- **Surfing Pokémon sprite.** Gen 3 has an actual mon sprite under the player. Out of scope for v1; can live as a sibling sprite added in `surfOnEnter` later.
