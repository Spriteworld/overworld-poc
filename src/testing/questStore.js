// A small real Vuex store for quest tests: the quests module plus just enough of game, bag, party and pokedex for
// the objectives to read. Tests that use it mock '@Data/gameDef.js' (getGameDef / questsEnabled).
import { createStore } from 'vuex';
import quests from '../store/modules/quests.js';

const emptyBag = () => ({ items: [], medicine: [], pokeballs: [], tms: [], berries: [], keyItems: [] });

export function makeQuestStore({ flags = {}, money = 0, plugins = [] } = {}) {
  return createStore({
    plugins,
    modules: {
      quests,
      game: {
        namespaced: true,
        state: () => ({ gameFlags: { ...flags }, money, trainerId: 1, secretId: 2 }),
        mutations: {
          PATCH_FLAGS(state, patch) { Object.assign(state.gameFlags, patch); },
          ADD_MONEY(state, amount) { state.money = Math.max(0, state.money + amount); },
        },
      },
      bag: {
        namespaced: true,
        state: emptyBag,
        // What was picked up, as given: tests check rewards here (the real bag resolves names to item ids).
        mutations: { PICKUP(state, { name, qty }) { (state.picked ??= []).push({ name, qty }); } },
      },
      party:   { namespaced: true, state: () => ({ list: [], box: [] }) },
      pokedex: { namespaced: true, state: () => ({ entries: {} }) },
    },
  });
}
