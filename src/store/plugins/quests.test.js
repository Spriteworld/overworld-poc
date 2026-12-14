// The quest progress plugin: auto stages move on as the state changes, store rewards on completion, and the
// quest-updated announcements.
jest.mock('@Data/gameDef.js', () => {
  const def = { badgeFlags: [], quests: true };
  return { getGameDef: jest.fn(() => def), questsEnabled: jest.fn(() => def.quests !== false), __def: def };
});

import { registerQuests } from '@/quests/registry.js';
import { EventBus } from '@Utilities/EventBus.js';
import questsPlugin, { advanceAutoStages, grantStoreRewards } from './quests.js';
import { makeQuestStore } from '../../testing/questStore.js';

const money = (amount) => ({ kind: 'money', amount });
const flag  = (f) => ({ kind: 'flag', flag: f });

registerQuests([
  { id: 'auto_two', stages: [
    { text: 'save up', auto: true, objectives: [money(500)] },
    { text: 'get the badge', auto: true, objectives: [flag('has_badge')] },
  ], rewards: { money: 100, items: [{ item: 'potion', qty: 2 }], flags: { rewarded: true } } },
  { id: 'scripted', stages: [{ text: 'talk', objectives: [money(500)] }] },
  { id: 'already_met', stages: [{ text: 'met', auto: true, objectives: [flag('start_flag')] }, { text: 'next' }] },
]);

const make = (opts) => makeQuestStore({ ...opts, plugins: [questsPlugin] });
const statusOf = (s, id) => s.state.quests.byId[id]?.status;

test('an auto stage moves on once its objectives are met, and the last completes the quest with its rewards', () => {
  const s = make({ money: 0 });
  s.commit('quests/START', { id: 'auto_two' });
  expect(s.state.quests.byId.auto_two.stage).toBe(0);

  s.commit('game/ADD_MONEY', 600);
  expect(s.state.quests.byId.auto_two.stage).toBe(1);

  s.commit('game/PATCH_FLAGS', { has_badge: true });
  expect(statusOf(s, 'auto_two')).toBe('done');
  expect(s.state.game.money).toBe(700);
  expect(s.state.bag.picked).toEqual([{ name: 'potion', qty: 2 }]);
  expect(s.state.game.gameFlags.rewarded).toBe(true);
});

test('a stage without auto waits for its script even when ready', () => {
  const s = make({ money: 1000 });
  s.commit('quests/START', { id: 'scripted' });
  s.commit('game/ADD_MONEY', 1);
  expect(s.state.quests.byId.scripted).toMatchObject({ status: 'active', stage: 0 });
  expect(s.getters['quests/stage']('scripted').ready).toBe(true);
});

test('a quest starting on a stage already met moves on at once', () => {
  const s = make({ flags: { start_flag: true } });
  s.commit('quests/START', { id: 'already_met' });
  expect(s.state.quests.byId.already_met.stage).toBe(1);
});

test('stages move on as far as they are met in one go', () => {
  const s = makeQuestStore({ money: 600, flags: { has_badge: true } });
  s.commit('quests/START', { id: 'auto_two' });
  expect(advanceAutoStages(s)).toBe(2);
  expect(statusOf(s, 'auto_two')).toBe('done');
});

test('quest changes are announced as quest-updated', () => {
  const seen = [];
  const on = (e) => seen.push(e);
  EventBus.on('quest-updated', on);
  try {
    const s = make({ money: 0 });
    s.commit('quests/START', { id: 'auto_two' });
    s.commit('game/ADD_MONEY', 600);
    s.commit('quests/FAIL', { id: 'auto_two' });
    s.commit('quests/START', { id: 'not_a_quest' });
  } finally {
    EventBus.off('quest-updated', on);
  }
  expect(seen).toEqual([
    { id: 'auto_two', kind: 'start' },
    { id: 'auto_two', kind: 'advance' },
    { id: 'auto_two', kind: 'fail' },
  ]);
});

test('grantStoreRewards with no rewards changes nothing', () => {
  const s = makeQuestStore({ money: 5 });
  grantStoreRewards(s, undefined);
  expect(s.state.game.money).toBe(5);
  expect(s.state.bag.picked).toBeUndefined();
});
