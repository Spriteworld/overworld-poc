# Fishing — Implementation TODO

Status: **proposal**. Player-facing fishing sprites (`red_fish.png` / `leaf_fish.png`) are assumed to exist or will be produced alongside this work; bobber + splash FX are new assets. The encounter-table schema already has `old-rod` / `good-rod` / `super-rod` slots, so the data shape is a solved problem.

> **Status (2026-12-07):** not implemented. The Old / Good / Super Rod items exist (data `src/items/OldRod.js` etc.,
> listed in `worlds/kanto/items.js`), but there is no FISHING state and no rod use. Surf is built, and its water check
> is `GameMap.isWaterTile(x, y)` (the map's `water` tile layer, not a `water: true` tile property). Paths below were
> updated for the `worlds/` layout.

Most of the flow mirrors Surf (see `docs/todo/surf.md`): key-item entry point, water-tile check, texture swap on the Player, dedicated state. The genuinely new pieces are the cast → nibble → hook minigame loop and wiring a rod-tier into the existing encounter plugin's weighted picker.

---

## 1. Goals

- Player with any rod (Old / Good / Super) can press the key item while facing water and cast.
- A short nibble RNG runs; if the player confirms within a short window after "Oh! A bite!", a wild encounter starts using the appropriate `{tier}-rod` table.
- If no bite, or the player confirms too late / too early, fishing ends cleanly and player returns to IDLE.
- Works standing on land facing water AND while on Surf facing an adjacent (non-player) water tile.

Non-goals for v1:
- No reel-in timing minigame beyond a single confirm window (Gen 4-style "!" press).
- No rod-breaking, no pulling up items (Great Ball, etc.).
- No NPC fisherman who hands you the rod — rod acquisition just flips a key-item entry in the bag for now.

---

## 2. Data model

### Key items

`src/store/modules/bag.js:2` — extend `KEY_ITEMS`:

```js
const KEY_ITEMS = new Set(['Bicycle', 'Old Rod', 'Good Rod', 'Super Rod']);
```

A player can hold multiple rods simultaneously (canon: each is a distinct item). The rod that determines the encounter table is **the best one the player currently owns** — resolved at cast time, not stored.

### Store state

No persistent fishing state is needed. Fishing is a transient action, not a mode like Surf. No new Vuex fields.

### Game flag

None. Possessing the key item is the gate.

---

## 3. Player state: `FISHING`

Fishing is a sequenced state, not a free-movement state like BIKE/SURF. It passes through phases internally and exits to IDLE when done.

### Phases (in-state)

```
CAST  →  WAIT  →  (NIBBLE → HOOK)  →  REEL  →  IDLE
                       └─ (miss / timeout) ─┘
```

- **CAST**: play the cast animation (facing direction), spawn a bobber sprite on the facing water tile, lock input.
- **WAIT**: block input. A timer counts down a random 1–4s interval; at the end of it, a nibble RNG runs. On success → NIBBLE; on failure → REEL (no catch).
- **NIBBLE**: show "Oh! A bite!" in the textbox and a `!` above the bobber. Player has ~1s window to press A. Press in window → HOOK; miss or late → REEL.
- **HOOK**: emit `battle-start` with a wild battle built from the `{tier}-rod` table. Phaser hands off to the battle scene; on battle end, phase resets to IDLE.
- **REEL**: play the reel animation, despawn the bobber, print "Not even a nibble…" / "It got away!" as appropriate, then `setState(IDLE)`.

This is implementable as a single state with a `_fishingPhase` field and an `onUpdate` that advances phases, or as a mini state-of-states. Single-field phase is simpler — recommend that.

### State constant

`src/objects/characters/Character.js:61–70` — add to `stateDef`:

```js
FISHING: 'fishing',
```

### Enter/exit callbacks on `Character`

```js
fishingOnEnter() {
  const fishTexture = this.config.texture + '_fish';
  if (this.config.scene.textures.exists(fishTexture)) {
    this._preFishingTexture = this.texture.key;
    this.setTexture(fishTexture);
    this.gridengine.setWalkingAnimationMapping(this.config.id, this.characterFramesFishDef());
  }
  this.look(this.getFacingDirection());
}
fishingOnExit() {
  if (this._preFishingTexture) {
    this.setTexture(this._preFishingTexture);
    this.gridengine.setWalkingAnimationMapping(this.config.id, this.characterFramesDef());
    this._preFishingTexture = null;
  }
  this.look(this.getFacingDirection());
}
```

The preserve-and-restore pattern matters here because fishing can be entered from either IDLE (walking sprite) or SURF (surf sprite). A fixed "revert to walking" assumption would strand the player looking wrong after dismounting an interrupted fish.

`characterFramesFishDef()` mirrors the surf/bike frame-mapping helpers. Four facing frames (one per direction) is enough for v1 — no animated cast cycle. If `red_fish.png` follows the same 4×4 layout as `red.png`, a single "standing with rod" frame per direction is fine.

### Registration on `Player`

`src/objects/characters/Player.js` — add alongside BIKE/SURF:

```js
.addState(this.stateDef.FISHING, {
  onEnter:  this.fishingOnEnter,
  onUpdate: this.fishingOnUpdate,
  onExit:   this.fishingOnExit,
})
```

### Per-tick update (`Player.fishingOnUpdate`)

```js
fishingOnUpdate(time, delta) {
  // Input hard-locked except the single confirm-for-hook.
  if (this.config.scene.registry.get('player_input') === false) return;
  const im = getInputManager();
  const phase = this._fishingPhase;

  switch (phase) {
    case 'CAST':
      this._fishingCastTimer -= delta;
      if (this._fishingCastTimer <= 0) this._enterWaitPhase();
      return;

    case 'WAIT':
      this._fishingWaitTimer -= delta;
      if (this._fishingWaitTimer <= 0) this._rollNibble();
      // Early-confirm → miss ("Not even a nibble…"), exit to REEL.
      if (im?.isPressed(Action.CONFIRM)) this._enterReelPhase('early');
      return;

    case 'NIBBLE':
      this._fishingNibbleTimer -= delta;
      if (im?.isPressed(Action.CONFIRM)) { this._enterHookPhase(); return; }
      if (this._fishingNibbleTimer <= 0) this._enterReelPhase('escape');
      return;

    case 'HOOK':    // battle-start fired; wait for post-battle reset
    case 'REEL':    // reel animation + textbox progression
      return;
  }
}
```

Phase-entry helpers (`_enterWaitPhase`, `_rollNibble`, etc.) all live on Player and are straightforward timer / RNG / event-emit plumbing; no architectural interest.

### Scene-load restoration

Fishing is transient — **never restore it**. If the player saved mid-fish (shouldn't be possible, the textbox blocks the menu, but defensive regardless), they load back in IDLE.

---

## 4. Water detection (shared with Surf)

Fishing needs the same `isWaterTile(x, y)` helper that Surf needs. If Surf ships first, this is free. If fishing ships first, implement it now and Surf gets it for free.

```js
// src/objects/GameMap.js
isWaterTile(x, y) {
  const map = this.config.tilemap;
  for (const layer of map.layers) {
    const t = map.getTileAt(x, y, true, layer.name);
    if (t?.properties?.water) return true;
  }
  return false;
}
```

Tiled-side work:

1. Add `water: true` custom property to water tiles in the tilesets with water (now in `worlds/_base/tileset/` and `worlds/kanto/tilesets/`). Surf instead uses the map's `water` tile layer; fishing can reuse that.
2. The surf proposal's `ge_collide` toggling is only relevant to walking onto water — fishing doesn't need it. Fishing always stands still on land (or on a surf tile) and targets the tile *in front*.

---

## 5. Cast trigger: key-item flow

Give the three rod classes in @spriteworld/data an `onUse(field)` (its `docs/items.md`, "Using a key item"):
`useKeyItem` (`src/utilities/keyItemUse.js`) already runs it and shows Oak's line when it returns false. The
rods need two things the field context doesn't have yet, added in `fieldFor`: whether the map has a fishing table,
and a `fish(tier)` move that starts the cast. The code below is the original sketch of that move.

```js
this.game.events.on('use-key-item', (itemName) => {
  if (itemName === 'Bicycle') { /* existing */ return; }
  if (itemName === 'Old Rod' || itemName === 'Good Rod' || itemName === 'Super Rod') {
    const player = /* …existing lookup… */;
    const mapScene = /* active GameMap */;
    const facing = player.getPosInFacingDirection();

    if (!mapScene.isWaterTile(facing.x, facing.y)) {
      EventBus.emit('textbox-changedata', { text: "Can't fish here." });
      return;
    }
    // Bobber sprite is added by the FISHING state, not here.
    player._pendingRodTier = rodTierFromItem(itemName); // 'old' | 'good' | 'super'
    player._pendingBobberPos = facing;
    player.stateMachine.setState(player.stateDef.FISHING);
  }
});
```

Three separate key-item entries (vs. a single "Fishing Rod" with a tier property) is the simpler model because it matches how the bag already renders items and how script commands grant them (`give_item "Old Rod"` already works with no extra plumbing).

**Disambiguating which rod to use** when the player owns multiple: the bag menu lets the user pick. If they pick Old Rod, `_pendingRodTier = 'old'` even if they also own Super Rod. This matches canon Gen 3 behavior.

---

## 6. Nibble RNG

Per-rod bite rate (Gen 3 reference — tune during playtest):

| Rod | Bite probability per cast |
|-----|---------------------------|
| Old Rod | ~25% |
| Good Rod | ~50% |
| Super Rod | ~75% |

```js
const BITE_RATE = { old: 0.25, good: 0.5, super: 0.75 };

_rollNibble() {
  if (rng() < BITE_RATE[this._pendingRodTier]) this._enterNibblePhase();
  else this._enterReelPhase('no-bite');
}
```

`rng()` from `src/utilities/rng.js` — shares the global Gen 3 LCG with wild encounters. Consistent with how encounter.js already rolls.

---

## 7. Encounter tables

No new schema — `src/tileset/objecttypes.json:1722–1727` already defines `old-rod` / `good-rod` / `super-rod` keys on the `encounterTable` class.

**Entry wiring:**

1. The Tiled water tiles (or better, a dedicated fishing encounter zone drawn over the water) hold the usual `table-id` property. For fishing, convention: set `table-id: "water"` on the water zone, and the rod tier picks the sub-key at encounter-build time.
2. Populate `encounter-table.old-rod` / `good-rod` / `super-rod` in map-settings for each map that has fishable water:

```json
{
  "old-rod":   [{ "species": "Magikarp", "rarity": 100, "level-range-min": 5, "level-range-max": 10 }],
  "good-rod":  [
    { "species": "Magikarp", "rarity": 60, "level-range-min": 10, "level-range-max": 20 },
    { "species": "Goldeen",  "rarity": 20, "level-range-min": 10, "level-range-max": 20 },
    { "species": "Poliwag",  "rarity": 20, "level-range-min": 10, "level-range-max": 20 }
  ],
  "super-rod": [ /* higher-tier */ ]
}
```

**Encounter plugin integration** — `src/objects/interactables/encounter.js`:

The plugin's `_buildWildBattle(tableId, …)` at `src/objects/interactables/encounter.js:325–421` is the logic we need. Refactor it so it also accepts a **sub-key override** (or change the signature to `_buildWildBattle(tableKey, …)` where the key is the full `'old-rod'` string rather than a zone id). Then:

- Export a helper from the encounter module: `buildFishingBattle(scene, rodTier)` that resolves the current map's encounter table, picks the `{tier}-rod` list, runs `pickWeighted`, and returns the same battle config shape `_buildWildBattle` produces today.
- Player's `_enterHookPhase()` calls it and emits `battle-start`:

```js
_enterHookPhase() {
  this._fishingPhase = 'HOOK';
  const battleConfig = buildFishingBattle(this.config.scene, this._pendingRodTier);
  if (!battleConfig) { this._enterReelPhase('empty-table'); return; }
  this.config.scene.game.events.emit('battle-start', battleConfig);
}
```

The encounter plugin itself stays out of the fishing loop — fishing is Player-driven, not tile-step-driven. Only the encounter-table lookup + wild-mon construction is reused.

---

## 8. Bobber & FX

New sprite assets (small, can be placeholder rectangles first):

- `bobber.png` — 8×8, single frame. Dropped on the facing water tile at CAST, removed at REEL/HOOK.
- Optional: `splash.png` — short spritesheet for the nibble visual.
- `!` icon: the existing `emotion-exclaim` spritesheet (used by trainer sight events) should already be in Preload. Reuse it on NIBBLE.

All of these are owned by Player during FISHING — created in `_enterCastPhase`, destroyed in `fishingOnExit`. No need for a plugin.

---

## 9. Interruptions

| Situation | Handling |
|-----------|----------|
| Map transition / warp mid-fish | Shouldn't be possible — warps are triggered by movement, which FISHING blocks. If it happens anyway (scripted warp), `fishingOnExit` cleans up the bobber via the normal destroy path. |
| Battle ends (fished-up mon defeated / ran / caught) | Player is still in FISHING state when battle scene returns. Listener on the same `battle-end` event the overworld already uses calls `stateMachine.setState(IDLE)`. |
| Player is on Surf when casting | Same flow. `fishingOnExit` restores the surf texture thanks to `_preFishingTexture`; player resumes in SURF on return. |
| Confirm held down from menu close | Use `isPressed` (edge-triggered) not `isDown` (level-triggered) for the NIBBLE hook check — otherwise holding A to close the bag instantly "hooks" and misses. |

---

## 10. Files to touch (checklist)

1. ~~`src/store/modules/bag.js` — add the three rods to `KEY_ITEMS`.~~ Done: the rods are in `worlds/kanto/items.js`.
2. `src/objects/characters/Character.js` — add `FISHING` to `stateDef`, add `fishingOnEnter` / `fishingOnExit` / `characterFramesFishDef`.
3. `src/objects/characters/Player.js` — register FISHING state, implement `fishingOnUpdate` and phase helpers (`_enterWaitPhase`, `_rollNibble`, `_enterNibblePhase`, `_enterHookPhase`, `_enterReelPhase`).
4. `src/objects/GameMap.js` — `isWaterTile(x, y)` helper (shared with Surf; exists).
5. `src/objects/interactables/encounter.js` — export `buildFishingBattle(scene, rodTier)`; factor shared pieces out of `_buildWildBattle`.
6. @spriteworld/data `OldRod.js` / `GoodRod.js` / `SuperRod.js` — an `onUse`; `src/utilities/keyItemUse.js` — a `fish(tier)` move in `fieldFor`.
7. Tilesets with water (`worlds/_base/tileset/`, `worlds/kanto/tilesets/`) — add `water: true` to water tiles, or reuse the `water` layer.
8. Map JSONs with reachable water — add `old-rod` / `good-rod` / `super-rod` entries to their `encounter-table` in map-settings.
9. Assets — `red_fish.png`, `leaf_fish.png` (per-direction frames; 4×1 minimum), `bobber.png`. Register in `worlds/_base/characters/sprites/index.js` and preload.
10. `worlds/kanto/gameDef.js` — optionally define default fishing tables per route if we don't want to hand-edit each map JSON.

---

## 11. Test plan

1. Fresh save, no rod → bag has no rod entry; no way to trigger fishing. Pass.
2. `give_item "Old Rod"`, face grass → use rod from bag → "Can't fish here." Pass.
3. Face water, use Old Rod → sprite swaps to `red_fish`, bobber appears on facing tile, wait phase begins.
4. Press A during WAIT → "Not even a nibble…", returns to IDLE, sprite restored.
5. Wait out a no-bite cast → same "Not even a nibble…" message, clean exit.
6. Wait out a bite cast (may need to seed RNG for determinism) → "Oh! A bite!" appears, press A in window → wild encounter from `old-rod` table starts.
7. Press A too late → "It got away!", returns to IDLE.
8. Own Old + Super, pick Old from bag → `old-rod` pool used, not super. Verify by populating disjoint tables.
9. Cast from Surf state facing an adjacent water tile → works; on exit, player resumes in SURF with correct texture.
10. Save & reload at any fishing phase → load returns to IDLE (fishing is not persisted).
11. Fish up a Magikarp, run from the battle → return to overworld in IDLE, bobber gone, rod item still in bag.

---

## 12. Open questions

- **Rod tier per-map caps.** Should Route 1 allow Super Rod at all, or should maps declare which rods work? Simplest v1: any rod works anywhere that has water; empty encounter table = "Not even a nibble…" message. Punt harder gating to v2.
- **Encounter zone vs tile property.** The surf proposal keys water encounters off an encounter zone drawn over water with `table-id: "surf"`. Fishing could do the same — but `water: true` on the tile is also required for the facing-tile check. Do we need *both*, or can we derive the encounter zone from the water tiles implicitly? Recommend keeping both: tile property for movement/interaction checks, zone for encounter table attachment (matches existing encounter plugin shape).
- **Nibble windows and feel.** 1s to press A is a guess. Gen 3 is ~2s. Tune after the bobber sprite lands.
- **Fishing from a boat / on top of Lapras.** Skip for v1. Only land-facing-water and surf-facing-water are supported.
- **Chain fishing / shiny charm.** Out of scope for v1; not in the current RNG either.
