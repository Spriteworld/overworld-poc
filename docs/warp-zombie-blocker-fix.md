# Fix: NPC warp leaves a zombie blocker on the from-tile

## Symptom

After a script ran `move_npc` followed immediately by `warp_npc` (e.g. test
map's Oak walking to `npcAnchor2` then warping to `npcAnchor3`), the player
could not walk onto the tile the NPC was warped *off* of.

```
ge.getPosition('npc_Oak')              // { x: 38, y: 35 }   ← correct
ge.getCharactersAt({x:34,y:35},'ground') // ['npc_Oak']        ← zombie
ge.isBlocked({x:34,y:35},'ground')       // true               ← zombie
```

The block survived `setPosition`, our existing `purgeGEBlockerCache`, and any
follow-up movement. It went away when the player re-entered the map.

This is a distinct race from the one filed in
[`grid-engine-ticket.md`](./grid-engine-ticket.md) (`stopMovement` mid-step
also leaks). That ticket's workaround handled the mid-step case; this fix
handles the natural-completion case.

## Root cause

Grid-engine's `GridCharacter.stopMoving()` (called when a `moveTo` path ends
naturally) emits its events in this order:

```js
stopMoving() {
  ...
  this.movementStopped$.next(direction);          // 1. fires FIRST
  this.currentMovementReverted = false;
  this.fire(this.positionChangeFinished$, e, r);  // 2. fires SECOND
}
```

`CharBlockCache` subscribes to `positionChangeFinished` (event 2) — that's
what mutates the per-tile blocker index. So when `stopMoving` runs:

- After event 1: cache **has not yet been updated** for the final step.
- After event 2: cache is consistent.

`move_npc` (in `src/scriptrunner/commands/movement.js`) listens on **both**
events as a settle signal:

```js
const moveSub = ge.positionChangeFinished().subscribe(({charId, enterTile}) => {
  if (enterTile.x === target.x && enterTile.y === target.y) settle();
});
const stopSub = ge.movementStopped().subscribe(({charId}) => {
  if (charId === npcCharId) settle();
});
```

When the path completes naturally, **`stopSub` fires first** (because
`movementStopped$` emits before `positionChangeFinished$` inside `stopMoving`).
`settle()` synchronously calls `runner._step()` → `warp_npc` →
`safeSetPosition` → `ge.setPosition` + `purgeGEBlockerCache`. All of that
runs **before** event 2 fires.

Then event 2 finally fires. The cache subscriber runs:

```js
deleteTilePositions(exit, char);  // exit was (33,35) — no-op
addTilePositions(enter, char);    // enter was (34,35) — RE-ADDS the zombie
```

Result: cache claims Oak is at the from-tile (34,35) even though
`getPosition` says (38,35). Permanent block.

## How we proved it

Instrumented `safeSetPosition` with logs around `setPosition`/`purge` plus a
late subscription to `positionChangeFinished` and a poll on
`getCharactersAt(fromTile)`. The trace showed:

```
[ssp] after setPos  charsAt(34,35)=[]                           ← clean
[ssp] after purge   charsAt(34,35)=[]                           ← clean
[ssp] LATE positionChangeFinished t=0 exit=(33,35) enter=(34,35) ← zombie source
[ssp] poll t=17     charsAt(34,35)=["npc_Oak"]                  ← zombie present
```

The "LATE" event firing at t≈0 *after* the synchronous purge is the trailing
`positionChangeFinished` from `stopMoving`, queued behind our settle handler.

## The fix

`src/utilities/safeSetPosition.js` — yield one microtask before applying
`setPosition`, so any in-flight grid-engine emit chain completes its cache
mutations first:

```js
// Yield once so any synchronous grid-engine emit chain in flight finishes
// its cache mutations before we apply setPosition. stopMoving fires
// movementStopped$ before positionChangeFinished$, and ScriptRunner-style
// settle handlers can hop straight from movementStopped into a chained
// setPosition. Without the yield, the trailing positionChangeFinished
// re-adds the character to its from-tile *after* purgeGEBlockerCache ran,
// leaving a permanent zombie blocker on the abandoned tile.
await Promise.resolve();
if (!scene?.gridEngine?.hasCharacter?.(charId)) return;

ge.setPosition(charId, dest, layer);
purgeGEBlockerCache(ge, charId, dest);
```

### Why a microtask is enough

The settle handler that calls `safeSetPosition` runs inside
`movementStopped$.next()`. `safeSetPosition` is `async`, so the first `await`
returns a pending promise immediately and unwinds back through:

1. settle handler
2. `movementStopped$` subscriber chain
3. back into `stopMoving`, which then fires `positionChangeFinished` —
   cache subscriber runs, cache is now consistent (Oak at 34,35)
4. update loop returns
5. microtask queue drains → `safeSetPosition` resumes
6. `ge.setPosition` runs against a settled cache; its own
   `tilePositionSet`/`positionChangeFinished` emissions correctly delete
   from (34,35) and add at (38,35)
7. `purgeGEBlockerCache` sweeps as a backstop — finds nothing

### Why not fix `move_npc` instead?

We could ignore `movementStopped` and only settle on `positionChangeFinished`,
which would dodge the race. But:

- `safeSetPosition` is the central utility for "teleport without leaking
  blocker state" — `warp_npc`, `walk_npc`, `DebugScreen`, `RoomSync`,
  follower-NPC repositioning all funnel through it. Fixing it once covers
  every consumer.
- `movementStopped` is still useful as the settle signal when the move ends
  *without* reaching the target (path blocked, `CLOSEST_REACHABLE` strategy,
  external `stopMovement`). Removing it would require a separate fallback.

The microtask yield is preventative at the source and applies uniformly.

## Verification

- `chars34: []` / `blocked34: false` immediately after the test map's
  `move_npc` → `warp_npc` sequence on Oak (was: `["npc_Oak"]` / `true`).
- Player can `moveTo(34, 35)` and arrives there (was: stuck at the adjacent
  tile because pathfinding treated 34,35 as blocked).
- All 16 jest tests in `safeSetPosition|warp|MovableSprite|spawn` still pass.
