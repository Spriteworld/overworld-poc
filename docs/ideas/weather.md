# Overworld Weather

Status: **exploratory idea**, not committed to.

> **Status (2026-12-07):** the overworld part is implemented — see [docs/Weather.md](../Weather.md); this page is
> the original plan. Weather is a `weather_type` in `map-settings` (plus per-zone `effect_zone` objects), drawn by
> post-FX shader controllers in `src/objects/` (`RainFx.js`, `SnowFx.js`, `FogFx.js`, `SandstormFx.js`,
> `SunlightFx.js`, `weatherFx.js`), not by an overlay scene. The overworld weather is **not** passed to battles:
> `src/battle/toBattleConfig.js` sets only `field.timeOfDay`. Battles now run on battle-pr, whose own weather view is
> `battle-pr/src/scenes/battle/WeatherView.js`; the `WeatherDisplay` paths below were in the old battle engine.

Rough thought: the battle scene already has a simple, graphics-based weather system (`../battle/src/objects/ui/WeatherDisplay.js`) covering the four Gen 3 weathers — rain, hail, sandstorm, sun. The overworld has nothing. A small, scene-scoped weather overlay modelled on `TimeOverlay` would let us reuse that pattern, attach a default weather per-map via the existing `map-settings` Tiled property, and hand the current weather to the battle payload that already ships a `field.weather` slot (`docs/Events.md:58`). The interesting questions aren't mechanical — they're what catalogue of weathers is worth doing, and how far we take gameplay tie-ins before this stops being a POC flourish.

---

## 1. What exists today we can build on

- **Battle `WeatherDisplay`** (`../battle/src/objects/ui/WeatherDisplay.js:9-93`) — `Phaser.GameObjects.Graphics` redrawn each tick at ~30 fps. Per-weather `{ count, overlayColor, overlayAlpha, init, tick, draw }` config, no `ParticleEmitter` dependency. Sun uses animated rays instead of particles.
- **`TimeOverlay` scene** (`src/scenes/misc/TimeOverlay.js`) — existing overlay scene sitting above every map. Full-screen tint based on system hour; skipped when `inside === true`. Exactly the template a `WeatherOverlay` scene wants.
- **`map-settings` Tiled property** parsed in `GameMap.loadMap` (`src/objects/GameMap.js:256-260`) — currently surfaces `bgm`. Natural home for a `weather` key.
- **`battle-start` payload** already carries `field: { weather, terrain }` (`docs/Events.md:58`) — the overworld → battle hand-off is pre-wired, we just need to populate it.
- **AnimatedTiles plugin** already loaded (`src/objects/GameMap.js:217`). Can drive simple looping shadows — cloud shadows, leaf drift — without a particle system.

---

## 2. Weather catalogue (beyond the battle four)

Gen 3 pulls from a specific set. I'd target the ones with strong visual identity and minimal gameplay entanglement first, and leave the Gen 4/5 weather types as optional flavour.

**Tier 1 — Gen 3 canonical, visual only:**
- **Overcast / cloudy** — a slightly desaturated tint, no particles. Near-free; makes the world feel less monotone. Serves as a "pre-rain" state if we ever do weather transitions.
- **Fog** — a low-opacity white/grey layer, optionally with a soft radial falloff around the player (clearer near the character, hazier at screen edges). RSE had this on a few routes. Gameplay-adjacent hook: reduced draw distance for NPCs.
- **Ash fall** — Route 113 / Mt. Chimney. Downward-drifting grey particles, desaturated world tint. A Hoenn signature that nothing else in the game references; adds a lot of atmosphere for little code.
- **Snow** (passive) — softer than hail, slower fall, no gameplay effect. Distinct from battle hail: overworld snow is ambience, not a damage ticker.

**Tier 2 — Gen 4+ flavour, cheap to add:**
- **Thunderstorm** — rain + an occasional full-screen flash + delayed low rumble (if we ever get sound). Visually cheap, feels huge.
- **Blizzard** — heavier snow, a horizontal wind component, stronger overlay tint. Encounter-table hook for Ice-type areas later.
- **Cherry blossom / leaf fall** — Ilex Forest / Fortree vibes. A handful of drifting sprites with a sine-wave x offset. Seasonal instead of per-map.
- **Mist** — subtler than fog, lower band only, animated scroll. Good for grass routes at morning.

**Tier 3 — event-driven, rare:**
- **Shooting star / meteor shower** — night-only, triggered by game time + specific maps. Could gate a shiny-rate bump or a legendary spawn the way classic games did.
- **Wind gusts** — no particles, just animated "swoosh" lines across screen every N seconds. Good flavour near coasts and caves.

I'd ship Tier 1 in the first pass; Tier 2 behind a flag; Tier 3 later if the scheduler (section 5) exists.

---

## 3. Overlay architecture — WeatherOverlay scene

One new scene paralleling `TimeOverlay`:

```
Preload → [map scene] + OverworldUI + TimeOverlay + WeatherOverlay
```

- Full-screen `Graphics` sitting above the map camera, below UI.
- **Screen-space**, not world-space — particles need to ignore the map camera's scroll so rain doesn't fall off-screen as the player walks. Set `scrollFactor: 0` on the graphics.
- Borrow the per-weather config shape from battle (`{ count, overlayColor, overlayAlpha, init, tick, draw }`). Either copy-paste the file or promote the catalogue into a tiny shared module. I'd just copy — the canvas sizes differ (`800×600` overworld vs `800×370` battle), particle counts probably want tuning per canvas, and battle weather has battle-only concerns (sun platform tinting, background-palette swaps) the overworld doesn't want.
- Skip when `inside === true`, same pattern TimeOverlay uses (`TimeOverlay.js:32`). Indoor maps don't get weather.

For the fog / radial-falloff case I'd use a separate pass: a render texture with a radial gradient mask centred on the player, drawn as an additional overlay. Only used for fog, not for the other weather types.

---

## 4. Per-map wiring

Extend `map-settings`:

```json
{ "bgm": "route101", "weather": { "type": "rain", "intensity": 0.6 } }
```

`GameMap.loadMap` already finds `map-settings` — add a parallel read for `weather`, store on `this.config.weather`, emit `weather-change` on `EventBus`. `WeatherOverlay` subscribes and swaps state. On battle entry, read the same state into the `field.weather` slot of the `battle-start` payload.

If the map defines no weather, default to `null` (= clear). If `inside`, force `null` regardless. Route 113 sets `ash`, Route 119 sets `rain`, etc. — matching Gen 3's fixed-per-route design is a fine v1.

---

## 5. Dynamic scheduler (optional, probably later)

Gen 3 had almost entirely static weather. Gen 4+ added per-route roll-on-entry. A lightweight scheduler could:

- On map entry, roll weather from the map's allowed set (stored as `weather: { default: "clear", roll: [ ["rain", 0.3], ["overcast", 0.2] ] }`).
- Cache the result in `store.state.game.weatherByMap` so re-entering the same map in the same session shows the same weather (prevents flip-flop on building exits).
- Optional session-wide cycle: advance on in-game day boundary if/when we get one.

I'd skip this until Tier 1 lands and feels right. Static-per-map is the interesting half of the feel for much less code.

---

## 6. Gameplay tie-ins (dangerous-territory list)

These are cheap to imagine and expensive to finish. Noted so we have a shared picture, not committed to.

- **Encounter-table modifiers** — rain boosts water/grass encounter rates; fog unlocks Ghost-type on certain routes; ash areas gate Spinda/Numel.
- **Battle transition consistency** — grass-tile encounter already populates `field.weather` in the payload; weather in the outside scene should persist into the match (battle engine already supports it).
- **Weather-gated flavour text** — signposts and NPCs that change dialogue under rain/ash.
- **Fishing rate** — rain improves fishing luck.
- **Sun + Flying mon move** — if/when we do HM Fly, sunny weather should feel different.

None of these are load-bearing — the feature is worth shipping as pure visual polish first.

---

## 7. Risks / tradeoffs

- **Particle cost.** Overworld canvas is 800×600 vs battle's 800×370; at the same density we'd need ~1.6× the particles. Should still be trivial on desktop; test on mobile. Graphics-based particles are cheaper than Phaser `ParticleEmitter` but redraw every frame.
- **Overlay stacking.** Weather overlay + TimeOverlay + time-of-day palette shifts + battle transition flash can stack badly (the world gets muddy under rain + night + blue transition). Worth a short design pass on which overlays multiply vs. which take over.
- **Camera follow.** Particles must be screen-space (`scrollFactor: 0`). Easy to get wrong — a rain sprite attached to world coords trails behind the player and looks broken. Test with camera smoothing (`debug.smoothCam`) on.
- **Save/load.** If we go dynamic (section 5), the active weather must persist in the save; otherwise the player enters a building, exits, and the weather changes — cheaper than warping.
- **Indoor transitions.** Exiting a building mid-weather shouldn't show a single frame of clear weather before rain snaps in. `WeatherOverlay` init should read the target map's `map-settings` synchronously.
- **Animated-tile overlap.** Water ripple animation, reflections (`docs/Architecture.md` Reflection section), and rain all target the same surface. Should still look fine — the reflection mask + rain particles are independent layers — but worth eyeballing once.

---

## 8. Rough scope estimate

- **Tier 1 visual pass** (overcast, fog, ash, snow) + per-map config + battle hand-off: small-to-medium, mostly boilerplate modelled on `TimeOverlay` + `WeatherDisplay`.
- **Tier 2** (storm/blizzard/petals/mist): another chunk of the same shape.
- **Tier 3 + dynamic scheduler + encounter modifiers**: this is where it stops being "a weekend" and starts being "a feature".

Ship Tier 1. Decide on the rest from what it feels like in the hand.

---

## 9. Fog — a deeper look

§2 listed fog as a Tier 1 line item alongside overcast, ash, and snow. On closer look fog is the odd one out and deserves its own thought.

Rain, snow, ash — all additive: draw particles on top. **Fog is subtractive**: its job is to *obscure* the world. A flat alpha overlay reads as "tinted glass", not fog. Visual identity is entirely about breaking depth perception; if we don't model that, we don't have fog.

### 9.1 Four approaches, cheapest to fanciest

**A. Flat tint overlay.** Full-screen grey rectangle at ~0.4 alpha, `scrollFactor: 0`. Free — falls out of §3's architecture. Honest verdict: looks like coloured glass. Fine as a "mood" setting, not enough to carry a weather type.

**B. Clarity bubble.** (A) plus a radial cutout around the player:
- One full-screen grey `Graphics` (the fog).
- A radial gradient — transparent at centre, opaque at the edge, ~100–120 px radius for our 32 px tile / 800×600 canvas.
- Apply the gradient as an inverted `BitmapMask` on the fog.
- Position the gradient at the player's *screen* position, not world position.

This is the Sinnoh Route 209 look. Reads as genuinely foggy because "you can only see what's close" is the truth of the effect.

**C. Drifting cloud layer.** One or two tiled cloud textures scrolling slowly over the top of (A) or (B) at low alpha. Two layers at different speeds gives free parallax. Minimal code, adds life.

**D. Shader-based.** Worley/Perlin noise in a fragment shader with animated UV offset. Best-looking; requires a custom pipeline like the ones in `worlds/_base/shaders/`. Skip until it earns its place.

### 9.2 Recommendation

Ship **B + C**. Half-a-day of work, still fits Tier 1. A alone is not worth doing — if we can't commit to the bubble, drop fog from Tier 1 and come back to it.

### 9.3 Bubble gotchas

- The bubble must follow the **camera's view of the player**, not the player's world coordinates. Easiest: `scrollFactor: 0` on the gradient and update its screen position from `camera.worldView` each frame.
- `debug.smoothCam` (lerp) means the camera trails the player. The bubble should feel attached to the *player*, not the *camera*, or else it drifts visibly on fast movement. Derive bubble position from `player.x - camera.scrollX`, not from camera centre.
- Linear radial gradients fall off sharply and read as a "porthole". Use quadratic falloff or pre-render a hand-curved gradient PNG — small detail, carries the feel.
- When the camera hits a map edge and stops scrolling (player walks toward an edge), the player slides across the screen. Make sure the bubble still tracks — this is where the `player.x - camera.scrollX` formulation pays off.

### 9.4 Gameplay hooks specific to fog

- **Obscured NPCs**: in the NPC plugin's update, if pixel-distance-from-player > bubbleRadius, `setAlpha(0)`. Trainer sight through fog could be gated to the same radius.
- **Encounter-table swap**: the classic fog-unlocks-Ghost-type trick. Hooks into the same per-map weather that drives the overlay.
- **HM04 Flash analog**: if we ever model full Gen 3 items, a held item could widen the bubble. Flavour, not load-bearing.

### 9.5 Collisions with the rest of the system

- **TimeOverlay**: fog + night stacks toward "unreadable". Options: clamp the time-overlay alpha when fog is active, swap to a warmer fog tint at night, or accept it as a feature (eerie foggy dusk). Needs a design call, not a code call.
- **Battle transition**: the three-flash white transition will fight fog aggressively. Probably fine — the transition is short — but worth eyeballing.
- **Water reflections** (`Reflection` helper, `docs/Architecture.md`): reflection depth is `floor.depth + 0.5`, screen-space fog doesn't touch that math. Fog *does* dim reflections — which is correct; crisp reflections through fog would look wrong.
- **Indoor transitions**: skip on `inside === true`, same pattern as other weathers. A *sub-zone* indoor fog for a specific horror area is a separate one-off, not general weather.

### 9.6 Scope delta

Fog moves from "Tier 1 boilerplate" to "Tier 1, but its own half-day of care". If we ship Tier 1 without the bubble we'll never use fog on a real map — the flat overlay isn't convincing enough. Ship it with B + C, or hold fog and ship the others.
