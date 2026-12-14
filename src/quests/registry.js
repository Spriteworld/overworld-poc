/**
 * The loaded worlds' quests (`registerWorld({ quests })`, worlds/<id>/quests.js; docs/Quests.md). Pure: no store,
 * no Phaser. A quest is plain data; the store module (src/store/modules/quests.js) keeps the player's progress.
 */

/** The categories a quest can have, in the order the log's letters are listed. `story` quests are never optional. */
export const QUEST_CATEGORIES = ['story', 'side', 'rematch', 'trade'];

const QUESTS = new Map();

/**
 * Add a world's quests. A later quest with the same id replaces the earlier one.
 * @param {object[]} list
 */
export function registerQuests(list) {
  for (const quest of list ?? []) {
    if (!quest?.id) { console.warn('[quests] a quest without an id was skipped', quest); continue; }
    if (!Array.isArray(quest.stages) || !quest.stages.length) {
      console.warn(`[quests] "${quest.id}" has no stages and was skipped`);
      continue;
    }
    for (const problem of autoStageProblems(quest)) console.warn(`[quests] "${quest.id}": ${problem}`);
    QUESTS.set(quest.id, quest);
  }
}

/**
 * What an `auto` stage can't do. The progress plugin (store/plugins/quests.js) moves auto stages on from the store,
 * where there's no script to run commands in: an auto stage's `onEnter` is skipped, as are the `onComplete`
 * commands and Pokémon rewards of a quest whose last stage is auto.
 * @returns {string[]} one message per problem
 */
export function autoStageProblems(quest) {
  const out = [];
  const stages = quest?.stages ?? [];
  stages.forEach((stage, i) => {
    if (i > 0 && stages[i - 1]?.auto && stage.onEnter?.length) out.push(`stage ${i} follows an auto stage, so its onEnter won't run`);
  });
  if (stages.at(-1)?.auto) {
    if (quest.onComplete?.length) out.push('its last stage is auto, so its onComplete won\'t run');
    if (quest.rewards?.pokemon?.length) out.push('its last stage is auto, so its Pokémon rewards won\'t be given');
  }
  return out;
}

/** The quest with this id, or null. */
export function getQuest(id) {
  return QUESTS.get(id) ?? null;
}

/** Every registered quest, in registration order. */
export function allQuests() {
  return [...QUESTS.values()];
}

/** A quest's category, `side` when it has none. */
export function questCategory(quest) {
  return QUEST_CATEGORIES.includes(quest?.category) ? quest.category : 'side';
}

/**
 * Whether a quest runs at all. With the game definition's quests switched off (`quests: false`) only story quests
 * run, silently, because the story's own scripts drive them; every other quest stays unstarted.
 * @param {object}  quest
 * @param {boolean} enabled - `questsEnabled()` for the active game definition
 */
export function questRuns(quest, enabled) {
  return !!quest && (enabled || questCategory(quest) === 'story');
}

/** The stage a quest is on (null past the last one). */
export function questStage(quest, index) {
  return quest?.stages?.[index] ?? null;
}

/** Who a stage ends with: the stage's own `receiver`, else the quest's. */
export function stageReceiver(quest, index) {
  return questStage(quest, index)?.receiver ?? quest?.receiver ?? null;
}
