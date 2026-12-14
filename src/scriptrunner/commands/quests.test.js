// Quest and money script commands (commands/quests.js), on a small real store, plus the quest derived flags.
jest.mock('@Data/gameDef.js', () => {
  const def = { badgeFlags: ['has_boulderbadge'], quests: true };
  return {
    getGameDef: jest.fn(() => def),
    questsEnabled: jest.fn(() => def.quests !== false),
    playerGender: jest.fn(() => 'male'),
    __def: def,
  };
});
jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: require('../../testing/questStore.js').makeQuestStore({ money: 1000 }),
}));

import store from '../../store/index.js';
import { __def as gameDef } from '@Data/gameDef.js';
import { registerQuests } from '../../quests/registry.js';
import questCmds, { rewardCommands } from './quests.js';
import { readFlag } from '../../utilities/derivedFlags.js';
import { checkOnlyIf } from '../../utilities/tiles.js';

registerQuests([
  {
    id: 'parcel', category: 'story',
    stages: [{ text: 'Take it', onEnter: [{ cmd: 'text', text: 'Off you go' }] }],
    onComplete: [{ type: 'class', propertytype: 'cmd-text', value: { text: 'Thanks!' } }],
    rewards: { money: 100, items: [{ id: 'poke_ball', qty: 5 }], flags: { has_pokedex: true } },
  },
  {
    id: 'errand',
    stages: [
      { text: 'one', objectives: [{ kind: 'money', amount: 500 }] },
      { text: 'two', onEnter: [{ cmd: 'set_flag', key: 'x', value: true }] },
      { text: 'three' },
    ],
  },
  {
    id: 'rematch_rick', category: 'rematch',
    stages: [{ text: 'Battle RICK again', objectives: [{ kind: 'defeat_trainer', trainer: 'rick', rematch: 1 }] }],
  },
]);

function makeRunner() {
  return { _step: jest.fn(), _branch: jest.fn(), _debug: () => false };
}

/** Run a command; returns what it queued (the _branch argument), or null when it just went on. */
function run(cmd, fields) {
  const runner = makeRunner();
  questCmds[cmd](runner, { cmd, ...fields });
  if (runner._branch.mock.calls.length) return runner._branch.mock.calls[0][0];
  expect(runner._step).toHaveBeenCalledTimes(1);
  return null;
}

const entry = (id) => store.state.quests.byId[id];

beforeEach(() => {
  store.commit('quests/RESET');
  store.state.game.money = 1000;
  store.state.game.gameFlags = {};
  gameDef.quests = true;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => console.warn.mockRestore());

describe('quest_start', () => {
  test('starts the quest and queues stage 0 onEnter', () => {
    expect(run('quest_start', { quest: 'parcel' })).toEqual([{ cmd: 'text', text: 'Off you go' }]);
    expect(entry('parcel')).toMatchObject({ status: 'active', stage: 0 });
  });

  test('leaves an active or done quest alone', () => {
    run('quest_start', { quest: 'errand' });
    store.commit('quests/ADVANCE', { id: 'errand' });
    expect(run('quest_start', { quest: 'errand' })).toBeNull();
    expect(entry('errand').stage).toBe(1);
  });

  test('an unknown quest warns and goes on', () => {
    expect(run('quest_start', { quest: 'nope' })).toBeNull();
    expect(console.warn).toHaveBeenCalled();
  });

  test('with quests off a side quest does not start, a story quest does', () => {
    gameDef.quests = false;
    expect(run('quest_start', { quest: 'errand' })).toBeNull();
    expect(entry('errand')).toBeUndefined();
    run('quest_start', { quest: 'parcel' });
    expect(entry('parcel').status).toBe('active');
  });
});

describe('quest_advance', () => {
  test('moves on a stage at a time, queueing onEnter, and completes past the last', () => {
    run('quest_start', { quest: 'errand' });
    expect(run('quest_advance', { quest: 'errand' })).toEqual([{ cmd: 'set_flag', key: 'x', value: true }]);
    expect(run('quest_advance', { quest: 'errand' })).toBeNull();
    expect(entry('errand').stage).toBe(2);
    expect(run('quest_advance', { quest: 'errand' })).toBeNull();
    expect(entry('errand')).toMatchObject({ status: 'done', stage: 3, times: 1 });
  });

  test('goes to a given stage', () => {
    run('quest_start', { quest: 'errand' });
    run('quest_advance', { quest: 'errand', stage: 2 });
    expect(entry('errand').stage).toBe(2);
  });

  test('does nothing to a quest that is not active', () => {
    expect(run('quest_advance', { quest: 'errand' })).toBeNull();
    expect(entry('errand')).toBeUndefined();
  });
});

describe('quest_complete', () => {
  test('completes and queues onComplete (normalized) then the rewards', () => {
    run('quest_start', { quest: 'parcel' });
    expect(run('quest_complete', { quest: 'parcel' })).toEqual([
      { cmd: 'text', text: 'Thanks!' },
      { cmd: 'give_money', amount: 100 },
      { cmd: 'give_item', item: 'poke_ball', qty: 5 },
      { cmd: 'set_flag', key: 'has_pokedex', value: true },
    ]);
    expect(entry('parcel').status).toBe('done');
  });

  test('a quest never started is started and completed; a done one is left alone', () => {
    run('quest_complete', { quest: 'errand' });
    expect(entry('errand')).toMatchObject({ status: 'done', times: 1 });
    expect(run('quest_complete', { quest: 'errand' })).toBeNull();
    expect(entry('errand').times).toBe(1);
  });
});

test('quest_fail fails an active quest', () => {
  run('quest_start', { quest: 'errand' });
  run('quest_fail', { quest: 'errand' });
  expect(entry('errand').status).toBe('failed');
});

describe('if_quest', () => {
  const THEN = [{ cmd: 'text', text: 'yes' }];
  const ELSE = [{ cmd: 'text', text: 'no' }];
  const branch = (fields) => (run('if_quest', { then: THEN, else: ELSE, ...fields }) === THEN ? 'then' : 'else');

  test('no test given means active', () => {
    expect(branch({ quest: 'errand' })).toBe('else');
    run('quest_start', { quest: 'errand' });
    expect(branch({ quest: 'errand' })).toBe('then');
  });

  test('status: one or a list (array or comma-separated)', () => {
    expect(branch({ quest: 'errand', status: 'available' })).toBe('then');
    expect(branch({ quest: 'errand', status: ['active', 'done'] })).toBe('else');
    expect(branch({ quest: 'errand', status: 'none, available' })).toBe('then');
    expect(branch({ quest: 'nope', status: 'none' })).toBe('then');
  });

  test('stage, with a comparison; -1 before it starts', () => {
    expect(branch({ quest: 'errand', stage: -1 })).toBe('then');
    run('quest_start', { quest: 'errand' });
    run('quest_advance', { quest: 'errand' });
    expect(branch({ quest: 'errand', stage: 1 })).toBe('then');
    expect(branch({ quest: 'errand', stage: 1, comparison: 'gt' })).toBe('else');
    expect(branch({ quest: 'errand', stage: 0, comparison: 'gte' })).toBe('then');
    expect(branch({ quest: 'errand', stage: 1, comparison: 'neq' })).toBe('else');
  });

  test('ready: the current stage\'s objectives are met', () => {
    store.state.game.money = 400; // stage 0 wants $500
    run('quest_start', { quest: 'errand' });
    expect(branch({ quest: 'errand', ready: true })).toBe('else');
    expect(branch({ quest: 'errand', ready: 'false' })).toBe('then');
    store.commit('game/ADD_MONEY', 200);
    expect(branch({ quest: 'errand', ready: true })).toBe('then');
    expect(branch({ quest: 'parcel', ready: true })).toBe('else'); // not active
  });
});

describe('money', () => {
  test('give_money / take_money; take never goes below 0', () => {
    run('give_money', { amount: 250 });
    expect(store.state.game.money).toBe(1250);
    run('take_money', { amount: 2000 });
    expect(store.state.game.money).toBe(0);
    run('give_money', { amount: -5 });
    expect(store.state.game.money).toBe(0);
  });

  test('if_money: gte by default, any compare-op', () => {
    const THEN = [{ cmd: 'text', text: 'rich' }];
    const go = (fields) => run('if_money', { then: THEN, else: [], ...fields }) === THEN;
    expect(go({ amount: 1000 })).toBe(true);
    expect(go({ amount: 1001 })).toBe(false);
    expect(go({ amount: 1000, comparison: 'eq' })).toBe(true);
    expect(go({ amount: 1000, comparison: 'neq' })).toBe(false);
    expect(go({ amount: 1000, comparison: 'lt' })).toBe(false);
  });
});

test('rewardCommands: money, items, flags, Pokémon; nothing for none', () => {
  expect(rewardCommands()).toEqual([]);
  expect(rewardCommands({ pokemon: [{ species: 'eevee', level: 25 }], items: [{ item: 'potion' }] })).toEqual([
    { cmd: 'give_item', item: 'potion', qty: 1 },
    { cmd: 'give_pokemon', species: 'eevee', level: 25 },
  ]);
});

describe('derived flags', () => {
  test('quest:<id> is the status and quest:<id>:stage the stage', () => {
    expect(readFlag('quest:errand')).toBe('available');
    expect(readFlag('quest:errand:stage')).toBe(-1);
    run('quest_start', { quest: 'errand' });
    run('quest_advance', { quest: 'errand' });
    expect(readFlag('quest:errand')).toBe('active');
    expect(readFlag('quest:errand:stage')).toBe(1);
    expect(readFlag('quest:nope')).toBe('none');
  });

  test('quests_enabled follows the game definition', () => {
    expect(readFlag('quests_enabled')).toBe(true);
    gameDef.quests = false;
    expect(readFlag('quests_enabled')).toBe(false);
  });

  test('only_if compares derived flags by value', () => {
    const flags = store.state.game.gameFlags;
    run('quest_start', { quest: 'errand' });
    expect(checkOnlyIf({ type: 'flag', key: 'quest:errand', value: 'active' }, flags)).toBe(true);
    expect(checkOnlyIf({ type: 'flag', key: 'quest:errand', value: 'done' }, flags)).toBe(false);
    expect(checkOnlyIf({ type: 'flag', key: 'quest:errand', comparison: 'in', value: ['active', 'done'] }, flags)).toBe(true);
    expect(checkOnlyIf({ type: 'flag', key: 'quest:errand', comparison: 'neq', value: 'done' }, flags)).toBe(true);
    expect(checkOnlyIf({ type: 'flag', key: 'quest:errand:stage', comparison: 'gte', value: 0 }, flags)).toBe(true);
    expect(checkOnlyIf({ type: 'flag', key: 'quests_enabled', value: 'true' }, flags)).toBe(true);
    // A map variable of the same name still wins.
    expect(checkOnlyIf({ type: 'flag', key: 'quest:errand', value: 'true' }, flags, null, { 'quest:errand': true })).toBe(true);
  });
});

describe('rematches', () => {
  test('rearm_trainer arms the trainer and tells the map', () => {
    const runner = { ...makeRunner(), _scene: { game: { events: { emit: jest.fn() } } } };
    questCmds.rearm_trainer(runner, { cmd: 'rearm_trainer', trainer: 'rick' });
    expect(store.state.quests.trainers.rick).toEqual({ armed: true, wins: 0 });
    expect(runner._scene.game.events.emit).toHaveBeenCalledWith('trainer-rearmed', 'rick');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('starting a rematch quest arms the trainer its stage wants a rematch with', () => {
    run('quest_start', { quest: 'rematch_rick' });
    expect(store.state.quests.trainers.rick.armed).toBe(true);
    store.commit('quests/TRAINER_WON', 'rick');
    expect(store.getters['quests/stage']('rematch_rick').ready).toBe(true);
  });
});
