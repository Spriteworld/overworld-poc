# grid-engine: stale blocker survives removeCharacter after mid-step cancellation

**Library:** [grid-engine](https://github.com/Annoraaq/grid-engine) (Phaser plugin)

> **Status (2026-12-07):** still worked around in our code (grid-engine 2.48.2). The workaround below now lives in
> `src/utilities/safeSetPosition.js` (`waitTileAligned` + `purgeGEBlockerCache`), which `warp_npc` and other
> teleports call. See also [warp-zombie-blocker-fix.md](./warp-zombie-blocker-fix.md).

## Summary

After cancelling an animated `moveTo` mid-step and teleporting the character
elsewhere via `setPosition`, grid-engine leaves a **zombie entry** on the
tile the character was stepping *off*. `getCharactersAt(fromTile)` keeps
returning the character's id, and `isBlocked(fromTile)` keeps returning
`true`, even though `getPosition` correctly reports the character at the
new tile.

The zombie entry also survives `removeCharacter` and a subsequent
`addCharacter` at a different position. `hasCharacter` returns `false`
in between, but `getCharactersAt(fromTile)` still returns the id — so
the character registry and the spatial blocker index are not fully
synchronised on removal.

## Minimal repro

```ts
// Character A is walking from (33,35) to (34,35) via moveTo.
ge.moveTo('A', { x: 10, y: 35 });           // grid-aligned path, many steps

// Some time later, mid-step between (33,35) and (34,35):
ge.stopMovement('A');
ge.setPosition('A', { x: 100, y: 100 }, 'ground');

// Actual:
ge.getPosition('A');               // { x: 100, y: 100 }      ← correct
ge.hasCharacter('A');              // true                    ← correct
ge.getCharactersAt({x:33,y:35});   // ['A']                   ← zombie
ge.isBlocked({x:33,y:35}, 'ground'); // true                  ← zombie

// Trying to flush via remove + re-add does NOT clear it:
ge.removeCharacter('A');
ge.hasCharacter('A');              // false
ge.getCharactersAt({x:33,y:35});   // ['A']                   ← still zombie
ge.addCharacter({ id: 'A', startPosition: {x:100,y:100}, ... });
ge.getCharactersAt({x:33,y:35});   // ['A']                   ← still zombie
ge.getPosition('A');               // { x: 100, y: 100 }      ← correct
```

## Expected

`getCharactersAt(tile)` and `isBlocked(tile)` should reflect the
character's *current* position at all times. At minimum,
`removeCharacter(id)` should fully purge `id` from the blocker index —
the docs state "removes a character from the plugin" with no
qualification.

## Actual

A player who tries to walk onto the abandoned from-tile is blocked by
an invisible NPC that isn't registered there according to the public
position API. The block is permanent for the session until a new map
is loaded.

## Environment

- grid-engine version: 2.48.2 (`package.json`; bundle `node_modules/grid-engine/dist/GridEngine.esm.min.js`)
- Phaser version: 3.90.0
- Collision setup: standard `collides: true` with a single `'ground'` char layer.
- The blocker is reproducible whenever `stopMovement` is called between
  `positionChangeStarted` and `positionChangeFinished` for a step.

## Suspected cause

grid-engine appears to maintain a per-tile spatial index separate from
the character registry, populated during step transitions. Cancelling
a step mid-animation seems to leave the "entering tile" reservation in
that index, and neither `setPosition`, `removeCharacter`, nor
`addCharacter` walk the index to remove a given charId.

Additionally, `update(time, delta)` does **not** sweep stale entries —
we tried calling it explicitly between the remove and add with no effect.

## Workaround (applied in our project)

Defer any teleport until the in-flight step finishes. In our
`warp_npc` script command:

```js
if (ge.isMoving(npcId)) {
  const onDone = () => {
    posSub.unsubscribe(); stopSub.unsubscribe();
    ge.setPosition(npcId, dest, layer);
  };
  const posSub  = ge.positionChangeFinished().subscribe(e => e.charId === npcId && onDone());
  const stopSub = ge.movementStopped().subscribe(e => e.charId === npcId && onDone());
  ge.stopMovement(npcId);   // lets the current step complete normally
  return;
}
ge.setPosition(npcId, dest, layer);
```

Landing on a tile boundary before `setPosition` runs is enough — with
the character tile-aligned, grid-engine's index has no "in-between"
state to leak.

## Proposed fix

On `removeCharacter(id)`:

1. Iterate every tile the character has reserved in the spatial index.
2. Delete `id` from each entry.
3. Delete any empty entries.

Equivalently, wrap the index access so it cross-checks
`hasCharacter(id)` before returning the id from `getCharactersAt` /
`isBlocked`.

A second small improvement would be to make `setPosition` flush any
pending from-tile reservation for that charId (since the semantics are
"teleport, cancel movement"), so the workaround wouldn't be needed for
scripted teleports.
