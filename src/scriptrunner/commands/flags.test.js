jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { state: { game: { gameFlags: {}, playerSprite: 'red' } }, commit: jest.fn() },
}));
jest.mock('../../data/gameDef.js', () => ({
  playerGender: jest.fn(sprite => (sprite === 'leaf' ? 'female' : 'male')),
  questsEnabled: jest.fn(() => true),
}));

import { EventEmitter } from 'node:events';
import store from '../../store/index.js';
import flags from './flags.js';
import { readFlag } from '../../utilities/derivedFlags.js';
import { ITEM_GET_EVENT } from '../../utilities/itemGet.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeRunner({ debug = false } = {}) {
  return { _scene: {}, _step: jest.fn(), _branch: jest.fn(), _debug: () => debug };
}

const THEN = [{ cmd: 'text', text: 'pass' }];
const ELSE = [{ cmd: 'text', text: 'fail' }];

/** Run if_flag and return which branch it took: 'then' | 'else'. */
function ifFlag(fields) {
  const runner = makeRunner();
  flags.if_flag(runner, { cmd: 'if_flag', then: THEN, else: ELSE, ...fields });
  return runner._branch.mock.calls[0][0] === THEN ? 'then' : 'else';
}

beforeEach(() => {
  store.commit.mockClear();
  store.state.game.gameFlags = {};
  store.state.game.playerSprite = 'red';
});

// ─── readFlag ─────────────────────────────────────────────────────────────────

describe('readFlag', () => {
  test('reads stored game flags', () => {
    store.state.game.gameFlags = { got_pokedex: true, badges: 3 };
    expect(readFlag('got_pokedex')).toBe(true);
    expect(readFlag('badges')).toBe(3);
    expect(readFlag('unset')).toBeUndefined();
  });

  test('derives player_gender from the player sprite', () => {
    expect(readFlag('player_gender')).toBe('male');
    store.state.game.playerSprite = 'leaf';
    expect(readFlag('player_gender')).toBe('female');
  });

  test('a stored flag cannot shadow a derived one', () => {
    store.state.game.gameFlags = { player_gender: 'female' };
    expect(readFlag('player_gender')).toBe('male');
  });
});

// ─── set_flag ─────────────────────────────────────────────────────────────────

describe('set_flag', () => {
  test.each([
    [true,      true],
    [false,     false],
    [1,         true],
    ['yes',     true],
    [0,         false],
    [undefined, false],
  ])('stores value %p as %p and continues', (value, stored) => {
    const runner = makeRunner();
    flags.set_flag(runner, { cmd: 'set_flag', key: 'met_oak', value });
    expect(store.commit).toHaveBeenCalledWith('game/PATCH_FLAGS', { met_oak: stored });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  /** A runner whose game has the item-get box listening; returns what it was asked to show. */
  const listening = () => {
    const runner = makeRunner();
    runner._scene.game = { events: new EventEmitter() };
    const shown = [];
    runner._scene.game.events.on(ITEM_GET_EVENT, payload => shown.push(payload));
    return { runner, shown };
  };

  test('getting the Pokédex plays the key-item fanfare and box, and goes on once it has gone', () => {
    const { runner, shown } = listening();
    flags.set_flag(runner, { cmd: 'set_flag', key: 'has_pokedex', value: true });
    expect(store.commit).toHaveBeenCalledWith('game/PATCH_FLAGS', { has_pokedex: true });
    expect(shown.map(({ id, name }) => ({ id, name }))).toEqual([{ id: undefined, name: 'Pokédex' }]);
    expect(runner._step).not.toHaveBeenCalled();
    shown[0].done();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['already has it', { has_pokedex: true }, true],
    ['loses it', {}, false],
  ])('no fanfare when the player %s', (_label, gameFlags, value) => {
    store.state.game.gameFlags = gameFlags;
    const { runner, shown } = listening();
    flags.set_flag(runner, { cmd: 'set_flag', key: 'has_pokedex', value });
    expect(shown).toEqual([]);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('an ordinary flag has no fanfare', () => {
    const { runner, shown } = listening();
    flags.set_flag(runner, { cmd: 'set_flag', key: 'met_oak', value: true });
    expect(shown).toEqual([]);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── if_flag ──────────────────────────────────────────────────────────────────

describe('if_flag', () => {
  describe('default (truthiness) check', () => {
    test('passes for a true flag and fails for an unset or false one', () => {
      store.state.game.gameFlags = { a: true, b: false };
      expect(ifFlag({ key: 'a' })).toBe('then');
      expect(ifFlag({ key: 'b' })).toBe('else');
      expect(ifFlag({ key: 'missing' })).toBe('else');
    });
  });

  describe('eq / neq', () => {
    test('compares against an explicit value', () => {
      store.state.game.gameFlags = { starter: 'bulbasaur' };
      expect(ifFlag({ key: 'starter', value: 'bulbasaur' })).toBe('then');
      expect(ifFlag({ key: 'starter', value: 'charmander' })).toBe('else');
      expect(ifFlag({ key: 'starter', value: 'charmander', comparison: 'neq' })).toBe('then');
      expect(ifFlag({ key: 'starter', value: 'bulbasaur', comparison: 'neq' })).toBe('else');
    });

    test('coerces "true"/"false" strings from Tiled into booleans', () => {
      store.state.game.gameFlags = { a: true, b: false };
      expect(ifFlag({ key: 'a', value: 'true' })).toBe('then');
      expect(ifFlag({ key: 'b', value: 'false' })).toBe('then');
      expect(ifFlag({ key: 'a', value: 'false' })).toBe('else');
    });

    test('neq false is true for an unset flag', () => {
      expect(ifFlag({ key: 'never_set', value: true, comparison: 'neq' })).toBe('then');
    });

    test('uses loose equality so numeric strings match numbers', () => {
      store.state.game.gameFlags = { badges: 2 };
      expect(ifFlag({ key: 'badges', value: '2' })).toBe('then');
    });

    test('an array value uses its first entry', () => {
      store.state.game.gameFlags = { x: 'b' };
      expect(ifFlag({ key: 'x', value: ['b', 'c'] })).toBe('then');
      expect(ifFlag({ key: 'x', value: ['c', 'b'] })).toBe('else');
    });

    test('works with derived flags', () => {
      store.state.game.playerSprite = 'leaf';
      expect(ifFlag({ key: 'player_gender', value: 'female' })).toBe('then');
    });
  });

  describe('numeric lt / lte / gte / gt', () => {
    test('compare the flag as a number', () => {
      store.state.game.gameFlags = { badges: 3 };
      expect(ifFlag({ key: 'badges', comparison: 'gte', value: '3' })).toBe('then');
      expect(ifFlag({ key: 'badges', comparison: 'gt',  value: '3' })).toBe('else');
      expect(ifFlag({ key: 'badges', comparison: 'lt',  value: 8 })).toBe('then');
      expect(ifFlag({ key: 'badges', comparison: 'lte', value: 2 })).toBe('else');
    });

    test('an unset flag counts as 0', () => {
      expect(ifFlag({ key: 'never_set', comparison: 'lt', value: 1 })).toBe('then');
    });
  });

  describe('in / nin', () => {
    test('in passes when the flag matches any listed value', () => {
      store.state.game.gameFlags = { starter: 'squirtle' };
      expect(ifFlag({ key: 'starter', comparison: 'in', value: ['bulbasaur', 'squirtle'] })).toBe('then');
      expect(ifFlag({ key: 'starter', comparison: 'in', value: ['bulbasaur', 'charmander'] })).toBe('else');
    });

    test('nin passes only when the flag matches none of the values', () => {
      store.state.game.gameFlags = { starter: 'squirtle' };
      expect(ifFlag({ key: 'starter', comparison: 'nin', value: ['bulbasaur', 'charmander'] })).toBe('then');
      expect(ifFlag({ key: 'starter', comparison: 'nin', value: ['squirtle'] })).toBe('else');
    });

    test('accepts a single value and coerces boolean strings', () => {
      store.state.game.gameFlags = { a: true };
      expect(ifFlag({ key: 'a', comparison: 'in', value: 'true' })).toBe('then');
      expect(ifFlag({ key: 'a', comparison: 'nin', value: 'true' })).toBe('else');
    });

    test('with no values, in fails and nin passes', () => {
      expect(ifFlag({ key: 'a', comparison: 'in' })).toBe('else');
      expect(ifFlag({ key: 'a', comparison: 'nin' })).toBe('then');
    });
  });

  test('missing branches run as empty', () => {
    const runner = makeRunner();
    flags.if_flag(runner, { cmd: 'if_flag', key: 'x' });
    expect(runner._branch).toHaveBeenCalledWith([]);
  });

  test('logs the decision in debug mode', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    store.state.game.gameFlags = { a: true };
    flags.if_flag(makeRunner({ debug: true }), { cmd: 'if_flag', key: 'a' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('if_flag — key: "a" (=true) eq [] → pass'));
    log.mockRestore();
  });
});
