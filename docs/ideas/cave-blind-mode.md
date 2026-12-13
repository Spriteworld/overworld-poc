# Cave "Blind" Mode / Flash Requirement

Status: **exploratory idea**, not committed to.

> **Status (2026-12-07):** implemented, in a different shape — this page is the original plan.
> `src/objects/Darkness.js` draws the dark with a post-FX shader (`SHADER_KEYS.DARKNESS`, `worlds/_base/shaders/`). It
> turns on for maps whose `can_see` map flag is `false` (`GameMap.js`), or inside `darkness` effect zones
> (`src/objects/interactables/effectzone.js`), not from a per-scene `dark` flag. Torches from the Light plugin add
> light circles. With `has_flash` set (`src/data/gameFlags.js`, `worlds/kanto/flags.js`), pressing F emits
> `use-flash` and the radius grows from 2.5 to 7 tiles. Scripts can use `darkness_enable` / `darkness_disable` /
> `darkness_set_radius` ([scriptables.md](../scriptables.md#darkness_enable)). Kanto scenes are now in
> `worlds/kanto/scenes/`.

Rough thought: Gen 3 caves (Rock Tunnel especially, but also Granite Cave B2F, Mt. Pyre, Victory Road sections) have a darkness effect — you see a small radius around the player, everything outside is black. HM05 Flash widens the radius. Mechanically this is the same "clarity bubble" I described for fog in `docs/ideas/weather.md` §9 — but the identity is different: this is a **gameplay gate** attached to specific scenes, not ambient flavour. It should share the rendering infra and diverge only where the gameplay layer demands it.

`gameFlags.js:28` had `has_flash` commented out (it is now `has_flash: false`), and `worlds/kanto/scenes/*.js` already carries an `inside: true` convention per indoor scene. Both hooks are in place; this is mostly about the overlay and the item gate.

---

## 1. Relationship to fog bubble (weather §9)

The rendering is identical in shape:

- Full-screen `Graphics` overlay, `scrollFactor: 0`.
- Inverted `BitmapMask` from a radial gradient centered on the player's **screen position**.
- Gradient follows the player through camera scroll/lerp the same way (see weather §9.3).

Differences:

| | Fog | Cave blind |
|---|---|---|
| Overlay colour | grey ~`0xaaaaaa`, alpha ~0.4 | near-black `0x000000`, alpha ~0.9–1.0 |
| Default bubble radius | 100–120 px (~3–4 tiles) | 48–80 px (~1.5–2.5 tiles, unlit) |
| Widened state | n/a | Flash → 160–200 px (~5–6 tiles) |
| Lifetime | map-scoped, ambient | scene-scoped, gameplay-gated |
| Interaction with `inside` | skips when `inside===true` | **only** runs when `inside===true` |
| Drift layer | cloud texture (C in §9.1) | none — caves are still |

A shared `RadialVignette` helper would be nice — both fog and cave-blind consume it with different colour/alpha/radius. First pass, inline both; factor out once we're sure the contract is stable.

---

## 2. Configuration

Two tiers, like other map settings:

**Per-scene constructor flag**, matching `inside: true` (see `worlds/kanto/scenes/KantoHeroHouseF1.js:9`):

```js
class RockTunnelB1 extends GameMap {
  constructor() {
    super({
      mapName:  'rock_tunnel_b1',
      inside:   true,
      darkness: { unlit: 2.0, lit: 5.5 }, // tile radii
    });
  }
}
```

or the short form `darkness: true` for "use defaults".

**Tiled `map-settings` property** as the alternative / override (`GameMap.loadMap:256`), letting us author darkness data-driven without a scene-class edit:

```json
"map-settings": { "darkness": { "unlit": 2.0, "lit": 5.5 } }
```

Precedent is already there for `bgm`. Adding `darkness` alongside is the same shape.

---

## 3. Flash state & progression

- Uncomment `has_flash: false` in `gameFlags.js:28`. Gate the widened radius on `store.state.game.gameFlags.has_flash`.
- Flash application: cheapest v1 is *ambient* — if the flag is true, the bubble is automatically wider. No per-cave toggle, no item use step. This is how FRLG actually felt (Flash learned once, always active in caves that need it).
- Later, if we model the menu item pocket and HM usage properly, Flash could be a one-time per-cave "use" that sets `currentSceneFlash=true`. Probably not worth the extra UX for a POC.

---

## 4. UX — entering a dark cave

- On `create()` / warp-in, if `darkness` is set and `has_flash === false`, fire a textbox: *"It's too dark to see anything… You'll have to feel your way around."* This is the Gen 3 entry line; it sells the gate. One-shot per session per scene (stash in `mapVars` so it doesn't nag).
- With Flash: skip the textbox, just show the wider bubble. Optional flourish: a brief alpha tween from "unlit" radius to "lit" radius when the scene loads (a second of "your Pokémon used Flash!" feel), though that implies Flash is "cast" per-cave.
- Exits / warps should remain reachable from inside the bubble — i.e., the map designer puts the cave entrance tile within 2 tiles of spawn. Not an engine concern, but worth calling out for map authoring.

---

## 5. Sub-zone darkness

Some caves have lit rooms amidst the dark (Rock Tunnel's large chambers, Mt. Moon's floors with lamps). Two reasonable levels of support:

- **v1 — whole-scene darkness.** Simplest; matches how `inside: true` already works. Cover the common case; leave sub-zone darkness for a split-into-smaller-scenes approach (each chamber a separate `GameMap`).
- **v2 — region-authored lit areas.** A `lit` object layer in the Tiled map defining rectangles; when the player's tile falls inside one, the bubble widens to effectively disable darkness. Implementation is a Phaser `Geom.Rectangle.ContainsPoint` check each step (cheap). Same object-layer pattern we already use for `interactions`, `layerTransitions`, etc.

I'd ship v1 and only do v2 when a specific map needs it.

---

## 6. NPC / trainer interactions

The darkness overlay isn't just cosmetic — it should affect perception:

- **NPCs outside the bubble**: set alpha to 0 (or leave visible but covered by the overlay — try both, pick what feels right). The bubble mask keeps them invisible automatically if the overlay is opaque enough.
- **Trainer sight through darkness**: cap `seen-radius` at the bubble radius when the scene is dark and the trainer is inside the bubble. Outside it, the trainer shouldn't "see" the player because the player is out of *their* bubble too — Gen 3 behaviour.
- **Line-of-sight ambush**: a trainer just outside the bubble's edge stepping suddenly into view is the intended "uh oh" moment. Don't neuter it.

Risk: if trainer-sight already walks tiles in a direction until it hits a collision, capping against the bubble needs a single `distanceToPlayer < bubbleRadius` guard in `Character.canSeeCharacter()`. Trivial.

---

## 7. Encounter / wild tie-ins

- Gen 3 Rock Tunnel encounter rate was genuinely higher than surrounding maps — fighting blind in a higher-encounter zone was *the* gameplay point. That's a per-map encounter table thing, not a darkness-engine thing. Mention only because the two features ship together thematically.
- Zubat. The player will curse Zubat. Feature, not bug.

---

## 8. Collisions with the rest of the system

- **`inside === true`**: darkness *requires* this. TimeOverlay already skips indoor, so no time tint stacks under the darkness. Good.
- **Weather**: also skips indoor, so no conflict.
- **Battle transition**: the three-flash white entering a battle will read fine against black darkness — more dramatic, if anything.
- **Reflections**: cave maps don't typically have water-surface tiles. If one does (e.g., an underground lake), reflections live beneath the overlay. The dark mask would just dim them, which is visually correct.
- **Debug overlays** (`debug.tests.rectOutlines`, `debug.tests.playerBlockers`): those use high `setDepth(9999…)` and will render over the darkness overlay. That's what we want — debug stays visible.
- **Save / load mid-cave**: darkness is a property of the scene, re-derived on `create()`. No save-game impact. Good.

---

## 9. Risks / tradeoffs

- **Unplayable-without-Flash risk.** If the unlit radius is too small, new players without Flash will rage-quit. Two tiles is the historical Gen 3 number; don't go smaller. Make sure exits are reachable by feel (collision is still active — players can bonk walls and follow them).
- **Motion sickness / eye strain.** Heavy black overlay at 0.95+ alpha has been flagged in accessibility work elsewhere. Consider a *settings* toggle to reduce maximum darkness alpha for accessibility.
- **Mask perf in caves with many NPCs.** The overlay's `BitmapMask` runs once per frame globally; unrelated to NPC count. Fine.
- **Flash gate vs. POC scope.** The full item → menu → "use HM" UX is a real feature. I'd wire the bubble to the flag directly (ambient widening) in v1 and leave the "cast" UX for whenever the HM menu gets built.

---

## 10. Scope

- Rendering reuse: ~zero new code if `RadialVignette` exists from fog work; otherwise ~a day, same as fog §9.2.
- Config plumbing (`inside` parallel, `map-settings` parse): trivial.
- Entry textbox + trainer-sight cap: half a day.
- v2 sub-zone lit regions: another day, only if a map needs it.

If fog ships first, cave blind mode is a short follow-up. If neither has shipped, build the shared vignette helper once and apply to both.
