import { getQuest, questStage } from '@/quests/registry.js';
import { EventBus } from '@Utilities/EventBus.js';
import { badgeCount } from '../modules/quests.js';

/**
 * Quest progress (docs/Quests.md "Progress"). After every change to the state an objective can read (the bag, the
 * party, the Pokédex, flags, money), each active quest whose current stage is marked `auto: true` moves on once all
 * its objectives are met; past its last stage it completes. Stages without `auto` wait for their NPC's script
 * (`if_quest ready` then `quest_advance`).
 *
 * A quest completed here gets its money, items and flags rewards straight from the store. Commands (a stage's
 * `onEnter`, the quest's `onComplete`, Pokémon rewards) need a script to run in, so they belong to scripted stages:
 * the registry warns about an auto stage that has them (registry.js `registerQuests`).
 *
 * Every quest change is announced on the EventBus as `quest-updated` `{ id, kind: 'start'|'advance'|'complete'|
 * 'fail' }`, for the overworld's banner.
 */

/** The mutations that can make an objective met. quests/* is left out: its own changes are handled as they come. */
const WATCHED = /^(bag|party|pokedex)\/|^game\/(PATCH_FLAGS|ADD_MONEY)$/;

const ANNOUNCED = { 'quests/START': 'start', 'quests/ADVANCE': 'advance', 'quests/COMPLETE': 'complete', 'quests/FAIL': 'fail' };

/** Money, items and flags rewards, applied to the store (Pokémon rewards need a script: see above). */
export function grantStoreRewards(store, rewards = {}) {
  if (rewards.money) store.commit('game/ADD_MONEY', rewards.money);
  for (const it of rewards.items ?? []) store.commit('bag/PICKUP', { name: it.item ?? it.id, qty: it.qty ?? 1 });
  if (rewards.flags && Object.keys(rewards.flags).length) store.commit('game/PATCH_FLAGS', { ...rewards.flags });
}

/**
 * Move on every active quest whose current stage is `auto` and ready, as far as its stages allow.
 * @returns {number} how many stages moved on
 */
export function advanceAutoStages(store) {
  let moved = 0;
  // A stage moving on can make the next one ready (or a reward meet another quest's objective): repeat until still,
  // bounded so a malformed quest can't spin.
  for (let pass = 0; pass < 20; pass++) {
    let changed = false;
    for (const { quest } of store.getters['quests/active']) {
      const stage = store.getters['quests/stage'](quest.id);
      if (!stage?.ready || !questStage(quest, stage.index)?.auto) continue;
      if (stage.index + 1 < quest.stages.length) {
        store.commit('quests/ADVANCE', { id: quest.id });
      } else {
        store.commit('quests/COMPLETE', { id: quest.id, stages: quest.stages.length, badges: badgeCount(store.state) });
        grantStoreRewards(store, quest.rewards);
      }
      moved++;
      changed = true;
    }
    if (!changed) break;
  }
  return moved;
}

/** The Vuex plugin. */
export default function questsPlugin(store) {
  let running = false;
  store.subscribe((mutation) => {
    const kind = ANNOUNCED[mutation.type];
    if (kind) {
      const id = mutation.payload?.id;
      if (getQuest(id)) EventBus.emit('quest-updated', { id, kind });
    }
    if (running) return;
    // A quest starting or moving on can land on a stage that's already met.
    if (!WATCHED.test(mutation.type) && mutation.type !== 'quests/START' && mutation.type !== 'quests/ADVANCE') return;
    running = true;
    try { advanceAutoStages(store); } finally { running = false; }
  });
}
