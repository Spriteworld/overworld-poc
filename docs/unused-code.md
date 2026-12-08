# Unused Code

> **Status (2026-12-07):** re-checked against the code. The `bag` mutations `ADD_ITEM`, `ADD_POKEBALL` and
> `ADD_TM` are gone, and `pokedex/CATCH` is now committed by `src/battle/applyBattleResult.js`, so those entries
> were dropped. Everything below is still unused.

## Unused Imports

- `GENDERS` in `src/scenes/misc/OverworldUI.js:11` — imported from `@spriteworld/pokemon-data` but never referenced in the file.
- `TEXT_STYLE` (non-bold base style) in `src/objects/menus/BagTeamPickScreen.js:9` — imported from `src/objects/menus/layout.js` but never used; the file uses only `TEXT_STYLE_BOLD`, `TEXT_STYLE_BODY`, `TEXT_STYLE_HINT`, and `TEXT_STYLE_SM`.

## Unused Methods / Variables

- `canMoveUp()` in `src/objects/characters/MovableSprite.js:165` — never called in production code.
- `canMoveDown()` in `src/objects/characters/MovableSprite.js:173` — never called in production code.
- `canMoveLeft()` in `src/objects/characters/MovableSprite.js:181` — never called in production code.
- `canMoveRight()` in `src/objects/characters/MovableSprite.js:189` — never called in production code.
- `lookAt(charId)` in `src/objects/characters/MovableSprite.js:100` — never called in production code.
- `isInArea(topLeft, bottomRight)` in `src/objects/characters/MovableSprite.js:296` — not called in any production code (only exercised by tests).
