# Battle Animations

> **Status (2026-12-07):** not implemented; this page is still a plan. It was written for the old battle engine
> (`Scene2.js`, `ApplyActions.js`, `BattlePokemonSprite.js`), which battle-pr has replaced. In battle-pr
> (`../battle-pr`) the placeholder is the same idea: `src/scenes/battle/eventSteps.js` turns `move:use` into a
> `moveUse` step (the attacker's `lunge`) and `move:hit` into a `hit` step (flash and shake), both drawn by
> `src/scenes/battle/BattleFieldView.js` and run in `src/scenes/BattleScene.js`. The `move:use` event carries
> `moveType`, so a per-move / per-type animation registry would hook in there (battle-pr
> [Scene.md](../../../battle-pr/docs/Scene.md), [Events.md](../../../battle-pr/docs/Events.md)).

Gen 3 Pokémon battles had per-move sprite animations that played between the move announcement and the damage/HP update. Spriteworld has a placeholder implementation (`playAttackAnimation` in `Scene2.js`) that does a generic lunge + flash for every damaging move. This doc covers how to replace it with a proper layered animation system.

---

## Current State

`Scene2.playAttackAnimation(attackerMon, defenderMon, callback)` (Scene2.js ~307):
1. Attacker sprite lunges 120 px toward target (120 ms, easeIn)
2. Defender sprite blinks alpha 0→1 three times (60 ms each)
3. Attacker returns to origin (150 ms, easeOut)
4. Calls `callback`

Called from `ApplyActions.js` line ~1055:
```js
if (info && info.accuracy !== 0 && (info.damage ?? 0) > 0) {
  this.logger.flush(() => this.playAttackAnimation(activeMon, target, resolveAttack));
} else {
  resolveAttack();
}
```

Status moves and misses skip the animation entirely and call `resolveAttack` directly.

The `info` object returned by `Pokemon.attack()` that reaches this call site:
```js
{
  move,              // Move instance — .name, .type, .category, .power
  damage,            // number
  critical,          // 1 (normal) or 2 (crit)
  typeEffectiveness, // 0 | 0.25 | 0.5 | 1 | 2 | 4
  accuracy,          // 0 = miss, 1 = hit
  effect,            // { message, ... } for secondary effects
}
```

Sprites available on `Scene2`:
- `this._playerSprite` — `BattlePokemonSprite` at ~(190, 358), back-facing
- `this._enemySprite` — `BattlePokemonSprite` at ~(610, 174), front-facing

---

## Goal

Replace the single generic animation with a three-tier fallback system:

```
1. Move-specific  →  hand-authored animation for a named move
2. Type-based     →  elemental particle/tween template per type
3. Category-based →  physical / special / status default
```

Animations are asynchronous, receive a `callback`, and **must** call it when complete. The rest of the battle loop (`resolveAttack`) does not run until the animation finishes.

---

## Architecture

### Animation Signature

Every animation is a plain function:

```js
/**
 * @param {Scene2}              scene
 * @param {BattlePokemonSprite} attacker
 * @param {BattlePokemonSprite} defender
 * @param {object}              info     — the full info object from Pokemon.attack()
 * @param {Function}            callback — call when the animation is done
 */
function myAnimation(scene, attacker, defender, info, callback) { … }
```

Animations may read `info.critical`, `info.typeEffectiveness`, and `info.move` to add reaction effects (extra flash on crit, screen tint on super effective, etc.).

---

### AnimationRegistry

New file: `battle/src/objects/battlescene/animations/index.js`

```js
const registry = new Map();   // move name (lowercase) → animFn

export function registerAnimation(moveName, fn) {
  registry.set(moveName.toLowerCase(), fn);
}

export function resolveAnimation(move) {
  return (
    registry.get(move.name.toLowerCase()) ??
    TYPE_ANIMATIONS[move.type]            ??
    CATEGORY_ANIMATIONS[move.category]    ??
    defaultAnimation
  );
}
```

`TYPE_ANIMATIONS` and `CATEGORY_ANIMATIONS` are plain objects keyed by the `TYPES.*` and `MOVE_CATEGORIES.*` constants from `@spriteworld/pokemon-data`.

---

### Integration Point

`ApplyActions.js` line ~1055 — replace:

```js
// before
this.logger.flush(() => this.playAttackAnimation(activeMon, target, resolveAttack));
```

```js
// after
import { resolveAnimation } from '../animations/index.js';
// …
this.logger.flush(() => {
  const isPlayer   = activeMon === this.config.player.team.getActivePokemon();
  const atkSprite  = isPlayer ? this.scene._playerSprite : this.scene._enemySprite;
  const defSprite  = isPlayer ? this.scene._enemySprite  : this.scene._playerSprite;
  const anim       = resolveAnimation(info.move);
  anim(this.scene, atkSprite, defSprite, info, resolveAttack);
});
```

`Scene2.playAttackAnimation` stays as the `defaultAnimation` export so nothing breaks before new animations are registered.

Status moves and misses keep calling `resolveAttack()` directly (unchanged).

---

## Fallback Tiers

### Tier 3 — Category Defaults

**Physical** (`battle/src/objects/battlescene/animations/fallbacks.js`):
- Attacker lunges (same as current placeholder, but optionally stronger on high power)
- On contact, brief white flash at defender position
- Attacker returns

**Special**:
- Attacker stays in place
- A projectile sprite (small glowing orb, colored by type) launches from attacker to defender
- Defender flashes on impact, small burst at impact point

**Status**:
- Attacker stays in place
- Rings/sparkles radiate from attacker outward to defender
- Defender tinted briefly with status color (poison = purple, paralysis = yellow, etc.)

---

### Tier 2 — Type Animations

Each type gets a particle/tween template. Representative set:

| Type | Effect |
|------|--------|
| `FIRE` | Orange/red particle emitter bursts from attacker toward defender; brief screen tint #ff4400 |
| `WATER` | Blue wave of particles; slight screen ripple |
| `ELECTRIC` | Yellow jagged line drawn between the two sprites (Graphics), rapid flicker |
| `GRASS` | Green leaf particles arc toward defender |
| `ICE` | White crystalline particles; screen briefly flashes cold blue |
| `PSYCHIC` | Pink/purple concentric rings expand from attacker; defender distorts (scale tween) |
| `ROCK` | Brown debris particles travel from attacker, screen shake on impact |
| `GROUND` | Rumble (screen shake), dust particles rise from bottom |
| `GHOST` | Darkness overlay flickers; purple wisp floats to defender |
| `DRAGON` | Blue/purple energy spirals toward target |
| `DARK` | Dark shadow moves across the screen, brief darkness overlay |
| `STEEL` | Silver flash on attacker, metal clank timing |
| `POISON` | Purple cloud expands toward defender |
| `FIGHTING` | Quick multiple lunge (3-hit impression), screen shake |
| `BUG` | Green scatter of small particles |
| `FLYING` | Wind lines sweep across arena |
| `NORMAL` | Current placeholder (lunge + flash) |

These live in `battle/src/objects/battlescene/animations/types/` — one file per type, exporting the `animFn`.

---

### Tier 1 — Move-Specific Animations

Named moves registered via `registerAnimation`. Priority targets for Gen 3 authenticity:

**Fire**
- `Flamethrower` — sustained flame stream from attacker, orange particle cone
- `Fire Blast` — five-pointed star of fire expands outward from attacker
- `Ember` — two-three small fireballs arc toward defender

**Electric**
- `Thunderbolt` — bright yellow zigzag bolt drawn attacker → defender, thunder sound cue
- `Thunder` — bolt drops from above the defender, brief white flash on the whole scene
- `Thunder Wave` — rings of yellow radiate from attacker and wrap around defender

**Water**
- `Surf` — wave sweeps across the whole arena floor (double-width wave Graphics)
- `Hydro Pump` — high-pressure blue beam from attacker

**Psychic**
- `Psychic` — defender outline pulses pink/purple 3× while rings press inward; brain-crush timing
- `Psybeam` — rainbow-colored beam travels from attacker

**Ice**
- `Ice Beam` — pale blue beam with crystallization effect on defender sprite (overlay graphic)
- `Blizzard` — snowflake particles fill the screen

**Grass**
- `Solar Beam` — charge phase (attacker glows brighter over 1 s), then beam fires
- `Razor Leaf` — multiple leaf sprites spin toward defender in spread pattern

**Normal**
- `Hyper Beam` — orange beam with recoil pause phase (attacker locked in place afterward)
- `Swift` — yellow star sprites orbit then converge on defender

**Fighting**
- `Close Combat` — multiple rapid lunge frames in quick succession

**Ghost/Dark**
- `Shadow Ball` — dark orb with faint shimmer grows, then launches
- `Crunch` — attacker rushes, brief darkness overlay, defender shakes

This is not exhaustive — iconic moves for gym leaders and Elite Four should be authored first.

---

## Reaction Layer

On top of the base animation, every animation should add reaction effects based on `info`:

### Critical Hit
```js
if (info.critical === 2) {
  // After defender flash: brighter/longer flash, screen briefly tints white
  scene.cameras.main.flash(100, 255, 255, 255, true);
}
```

### Type Effectiveness
```js
if (info.typeEffectiveness >= 2) {
  // After impact: extra screen shake
  scene.cameras.main.shake(120, 0.012);
}
if (info.typeEffectiveness <= 0.5) {
  // Reduced impact: smaller flash, shorter duration
}
```

These can be applied as a composable wrapper called at the end of any animation's impact frame:

```js
export function applyReactions(scene, info, callback) {
  const chain = [];
  if (info.typeEffectiveness >= 2) chain.push(cb => scene.cameras.main.shake(120, 0.012, false, null, cb));
  if (info.critical === 2)         chain.push(cb => scene.cameras.main.flash(100, 255, 255, 255, false, null, cb));
  runChain(chain, callback);
}
```

---

## Status Condition Animations

Currently no animation plays when a status condition is inflicted (burn, freeze, paralysis, etc.). These are triggered by `info.effect` and handled post-attack in `ApplyActions`. Hook into the log flush before the status message:

```js
// after attack animation resolves, before logger flushes status message
if (statusInflicted) {
  playStatusInflictAnimation(scene, defenderSprite, status, () => {
    logger.flush(resolveAttack);
  });
}
```

Per-status animations:

| Status | Visual |
|--------|--------|
| Burn | Orange flame sprite on defender; persists as small loop until cured |
| Freeze | Ice crystal graphic overlays defender sprite |
| Paralysis | Yellow jagged lines flash across defender |
| Poison | Purple haze briefly surrounds defender |
| Sleep | ZZZ text floats upward from defender |
| Confusion | Swirly stars orbit defender's head |

The persistent status indicators (burn flame, freeze overlay) should live on `BattlePokemonSprite` as a layered child object, set/cleared when `BattlePokemonSprite.setStatus(status)` is called.

---

## Two-Turn Moves

Moves like Solar Beam (charge + fire) and Fly/Dig/Dive (charge + invisible + strike) need a split animation:

**Charge turn** — triggers during `ApplyActions` charge-turn path (when `info.charging === true`)  
**Strike turn** — triggers normally

The animation registry can use a `chargeAnimation` / `strikeAnimation` pair:

```js
registerAnimation('solar beam', {
  charge: (scene, atk, def, info, cb) => { /* atk glows */ cb(); },
  strike: (scene, atk, def, info, cb) => { /* beam fires */ cb(); },
});
```

`resolveAnimation(move)` returns the `strike` function by default; `ApplyActions` calls `.charge` during the charge turn.

For Fly/Dig/Dive the charge animation also needs to hide the attacker sprite — `BattlePokemonSprite.setVisible(false)` during the charge phase.

---

## Sprite Resource Strategy

Animations can use:

1. **Phaser `Graphics`** — drawn at runtime (zigzag bolts, rings, beams). Zero extra assets.
2. **Phaser `Particles`** — `scene.add.particles(x, y, key, config)` using a small shared atlas (white circle, soft glow, leaf shape, star, snowflake — 6–8 tiny sprites).
3. **`scene.cameras.main.flash/shake`** — screen-level reactions, zero cost.
4. **Tweens on existing sprites** — scale, alpha, tint, position. All composable.

The particle atlas (`battle-fx.png`) would be a single 128×128 sheet with ~8 base shapes used across all type animations. No per-move sprite sheets are needed for the fallback tier.

Move-specific animations that need unique shapes (Fire Blast star, Surf wave) can use `Graphics` drawn at runtime.

---

## File Layout

```
battle/src/objects/battlescene/animations/
  index.js              AnimationRegistry, resolveAnimation(), applyReactions()
  fallbacks.js          category defaults: physical / special / status
  types/
    fire.js
    water.js
    electric.js
    grass.js
    ice.js
    psychic.js
    rock.js
    ground.js
    ghost.js
    dragon.js
    dark.js
    steel.js
    poison.js
    fighting.js
    bug.js
    flying.js
    normal.js
  moves/
    fire.js             Flamethrower, Fire Blast, Ember
    electric.js         Thunderbolt, Thunder, Thunder Wave
    water.js            Surf, Hydro Pump
    psychic.js          Psychic, Psybeam
    ice.js              Ice Beam, Blizzard
    grass.js            Solar Beam, Razor Leaf
    normal.js           Hyper Beam, Swift
    fighting.js         Close Combat
    shadow.js           Shadow Ball, Crunch
```

---

## Changes to Existing Files

> These are old-engine paths. In battle-pr the equivalents are `src/scenes/battle/eventSteps.js` (step mapping),
> `src/scenes/BattleScene.js` (step runner) and `src/scenes/battle/BattleFieldView.js` (sprite animations); a new
> `animations/` folder would sit under `src/scenes/battle/`.

| File | Change |
|------|--------|
| `battle/src/scenes/misc/battle/ApplyActions.js` | Replace `this.scene.playAttackAnimation` call with `resolveAnimation(info.move)(…)` |
| `battle/src/scenes/misc/battle/Scene2.js` | `playAttackAnimation` stays; re-exported as `defaultAnimation` from `animations/fallbacks.js` |
| `battle/src/objects/battlescene/BattlePokemonSprite.js` | Add `setStatus(status)` / `clearStatus()` for persistent status overlays |
| `battle/src/objects/battlescene/animations/index.js` | New — registry + resolveAnimation + applyReactions |
| `battle/src/objects/battlescene/animations/fallbacks.js` | New — 3 category defaults |
| `battle/src/objects/battlescene/animations/types/*.js` | New — 16 type templates |
| `battle/src/objects/battlescene/animations/moves/*.js` | New — per-move authored animations |

---

## Implementation Order

**Phase 1 — Scaffolding**
- `animations/index.js` with the registry and fallback chain
- Wire `ApplyActions.js` to use `resolveAnimation`
- `fallbacks.js` with the three category defaults (physical = current lunge, special = orb projectile, status = radiate rings)
- Verify nothing regresses for all existing tests

**Phase 2 — Type Templates**
- Particle atlas (`battle-fx.png`)
- All 16 type animation files using the atlas + Graphics
- `applyReactions` wrapper for crit and effectiveness

**Phase 3 — Iconic Move Animations**
- Thunderbolt, Flamethrower, Psychic, Surf, Ice Beam, Solar Beam (most visible in Gym battles)
- Two-turn move split (charge/strike registration)

**Phase 4 — Status Animations**
- Status inflict animations
- Persistent status overlays on `BattlePokemonSprite`

**Phase 5 — Polish**
- Remaining move-specific registrations
- Timing tuning to feel Gen 3-authentic
- HP bar drain timing synchronized with animation end
