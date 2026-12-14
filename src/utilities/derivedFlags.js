/**
 * Read-only flags worked out from the game state rather than stored in `gameFlags`. `if_flag` and `only_if` read
 * them like stored flags (docs/scriptables.md "Derived flags"):
 *
 * | Key | Value |
 * |---|---|
 * | `player_gender` | `'male'` / `'female'`, from the game definition's `playerSprites` |
 * | `quests_enabled` | the game definition's `quests` switch (docs/gameDef.md) |
 * | `quest:<id>` | the quest's status: `none`, `available`, `active`, `done` or `failed` (docs/Quests.md) |
 * | `quest:<id>:stage` | the stage it is on, from 0; -1 before it starts; the stage count once done |
 *
 * The store is only read when a flag is, so importing this from tiles.js doesn't need the store to be ready.
 */
import store from '../store/index.js';
import { playerGender, questsEnabled } from '../data/gameDef.js';

const DERIVED_FLAGS = {
  player_gender:  () => playerGender(store.state.game.playerSprite),
  quests_enabled: () => questsEnabled(),
};

const QUEST_FLAG = /^quest:([^:]+)(:stage)?$/;

function readQuestFlag(id, stage) {
  if (!stage) return store.getters['quests/status'](id);
  const entry = store.state.quests.byId[id];
  return store.getters['quests/status'](id) === 'none' || !entry ? -1 : entry.stage;
}

/** Whether `key` names a derived flag. */
export function isDerivedFlag(key) {
  return typeof key === 'string' && (key in DERIVED_FLAGS || QUEST_FLAG.test(key));
}

/** A derived flag's value (undefined when `key` isn't one). */
export function readDerivedFlag(key) {
  if (DERIVED_FLAGS[key]) return DERIVED_FLAGS[key]();
  const m = typeof key === 'string' ? key.match(QUEST_FLAG) : null;
  return m ? readQuestFlag(m[1], !!m[2]) : undefined;
}

/** A flag's value: derived, else stored in `gameFlags`. */
export function readFlag(key) {
  return isDerivedFlag(key) ? readDerivedFlag(key) : store.state.game.gameFlags[key];
}
