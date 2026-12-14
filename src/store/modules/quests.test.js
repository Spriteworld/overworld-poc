// quests store module: the player's place in each quest, the tracker, rematch state and saving.
jest.mock('@Data/gameDef.js', () => {
  const def = { badgeFlags: ['has_boulderbadge', 'has_cascadebadge'], quests: true };
  return { getGameDef: jest.fn(() => def), questsEnabled: jest.fn(() => def.quests !== false), __def: def };
});

import { registerQuests } from '@/quests/registry.js';
import { __def as gameDef } from '@Data/gameDef.js';
import quests, { TRACKER_SIZE, badgeCount, cooldownOver } from './quests.js';
import { makeQuestStore } from '../../testing/questStore.js';

const stage = (objectives = []) => ({ text: 'stage', objectives });

registerQuests([
  { id: 'story', category: 'story', stages: [stage(), stage()] },
  { id: 'side', stages: [stage([{ kind: 'money', amount: 500 }]), stage()] },
  { id: 'gated', requires: { kind: 'flag', flag: 'has_boulderbadge' }, stages: [stage()] },
  { id: 'again', repeatable: { cooldown: { battles: 2 } }, stages: [stage()] },
  { id: 'badge_again', repeatable: { cooldown: { badge: true } }, stages: [stage()] },
  { id: 'secret', hidden: true, stages: [stage()] },
  { id: 'q1', stages: [stage()] }, { id: 'q2', stages: [stage()] }, { id: 'q3', stages: [stage()] },
]);

let store;
beforeEach(() => {
  gameDef.quests = true;
  store = makeQuestStore();
});

const status = (id) => store.getters['quests/status'](id);
const start  = (id) => store.commit('quests/START', { id });
const done   = (id, stages = 1) => store.commit('quests/COMPLETE', { id, stages, badges: badgeCount(store.state) });

describe('status', () => {
  test('a quest is available until started, then active, then done', () => {
    expect(status('side')).toBe('available');
    start('side');
    expect(status('side')).toBe('active');
    done('side', 2);
    expect(status('side')).toBe('done');
    expect(store.state.quests.byId.side).toMatchObject({ status: 'done', stage: 2, times: 1 });
  });

  test('an unmet requirement or unknown quest is none', () => {
    expect(status('gated')).toBe('none');
    store.commit('game/PATCH_FLAGS', { has_boulderbadge: true });
    expect(status('gated')).toBe('available');
    expect(status('nope')).toBe('none');
  });

  test('failed stays failed', () => {
    start('side');
    store.commit('quests/FAIL', { id: 'side' });
    expect(status('side')).toBe('failed');
  });

  test('with quests off, only story quests have a status', () => {
    start('side');
    gameDef.quests = false;
    expect(status('side')).toBe('none');
    expect(status('story')).toBe('available');
  });
});

describe('repeatable quests', () => {
  test('come back after the battle cooldown', () => {
    start('again');
    done('again');
    expect(status('again')).toBe('done');
    store.commit('quests/BATTLE_WON');
    expect(status('again')).toBe('done');
    store.commit('quests/BATTLE_WON');
    expect(status('again')).toBe('available');
    start('again');
    expect(store.state.quests.byId.again).toMatchObject({ status: 'active', stage: 0, times: 1 });
    done('again');
    expect(store.state.quests.byId.again.times).toBe(2);
  });

  test('come back after a new badge', () => {
    start('badge_again');
    done('badge_again');
    expect(status('badge_again')).toBe('done');
    store.commit('game/PATCH_FLAGS', { has_boulderbadge: true });
    expect(status('badge_again')).toBe('available');
  });

  test('cooldownOver with no cooldown is at once', () => {
    expect(cooldownOver({ repeatable: {} }, { cooldown: { battles: 0, badges: 0 } }, { battlesWon: 0 }, {})).toBe(true);
  });
});

describe('mutations', () => {
  test('ADVANCE moves to the next or a given stage, only while active', () => {
    store.commit('quests/ADVANCE', { id: 'side' });
    expect(store.state.quests.byId.side).toBeUndefined();
    start('side');
    store.commit('quests/ADVANCE', { id: 'side' });
    expect(store.state.quests.byId.side.stage).toBe(1);
    store.commit('quests/ADVANCE', { id: 'side', stage: 0 });
    expect(store.state.quests.byId.side.stage).toBe(0);
  });

  test('COMPLETE and FAIL do nothing to a quest that is not active', () => {
    done('side');
    store.commit('quests/FAIL', { id: 'side' });
    expect(store.state.quests.byId.side).toBeUndefined();
  });

  test('TRACK pins up to three; finishing a quest unpins it', () => {
    ['q1', 'q2', 'q3', 'side'].forEach(id => { start(id); store.commit('quests/TRACK', id); });
    store.commit('quests/TRACK', 'q1');
    expect(store.state.quests.tracked).toEqual(['q1', 'q2', 'q3']);
    expect(TRACKER_SIZE).toBe(3);
    done('q2');
    expect(store.state.quests.tracked).toEqual(['q1', 'q3']);
    store.commit('quests/UNTRACK', 'q1');
    expect(store.state.quests.tracked).toEqual(['q3']);
  });

  test('ARM_TRAINER / TRAINER_WON keep rematch state', () => {
    store.commit('quests/ARM_TRAINER', 'rick');
    expect(store.state.quests.trainers.rick).toEqual({ armed: true, wins: 0 });
    store.commit('quests/TRAINER_WON', 'rick');
    store.commit('quests/ARM_TRAINER', 'rick');
    store.commit('quests/TRAINER_WON', 'rick');
    expect(store.state.quests.trainers.rick).toEqual({ armed: false, wins: 2 });
  });

  test('LOAD takes a saved blob; a bad one or a missing part is empty', () => {
    store.commit('quests/LOAD', { byId: { side: { status: 'done', stage: 2, times: 1 } }, tracked: ['a', 'b', 'c', 'd'], battlesWon: '4' });
    expect(store.state.quests).toMatchObject({ tracked: ['a', 'b', 'c'], battlesWon: 4, trainers: {}, seq: 0 });
    expect(status('side')).toBe('done');
    store.commit('quests/LOAD', null);
    expect(status('side')).toBe('done');
    store.commit('quests/RESET');
    expect(store.state.quests).toEqual(quests.state());
  });
});

describe('lists', () => {
  test('active (newest change first), completed and available; hidden quests are not offered', () => {
    start('q1'); start('q2'); start('q3');
    store.commit('quests/ADVANCE', { id: 'q1' });
    done('q2');
    expect(store.getters['quests/active'].map(r => r.quest.id)).toEqual(['q1', 'q3']);
    expect(store.getters['quests/completed'].map(r => r.quest.id)).toEqual(['q2']);
    const available = store.getters['quests/available'].map(q => q.id);
    expect(available).toEqual(expect.arrayContaining(['story', 'side']));
    expect(available).not.toContain('secret');
    expect(available).not.toContain('q1');
    expect(store.getters['quests/anyAccepted']).toBe(true);
  });

  test('a saved quest whose definition is gone is left out', () => {
    store.commit('quests/LOAD', { byId: { removed: { status: 'active', stage: 0, updatedAt: 1 } } });
    expect(store.getters['quests/active']).toEqual([]);
    expect(store.getters['quests/anyAccepted']).toBe(false);
  });

  test('trackerQuests: pinned first, topped up with the most recently changed, three at most', () => {
    ['q1', 'q2', 'q3', 'side'].forEach(start);
    store.commit('quests/TRACK', 'q1');
    expect(store.getters['quests/trackerQuests'].map(r => r.quest.id)).toEqual(['q1', 'side', 'q3']);
  });

  test('stage: the current objectives with progress, null when not active', () => {
    expect(store.getters['quests/stage']('side')).toBeNull();
    start('side');
    expect(store.getters['quests/stage']('side')).toMatchObject({ index: 0, ready: false });
    store.commit('game/ADD_MONEY', 600);
    expect(store.getters['quests/stage']('side').ready).toBe(true);
  });
});
