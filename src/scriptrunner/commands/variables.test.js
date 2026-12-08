jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { state: {}, commit: jest.fn() },
}));
jest.mock('../../utilities/rng.js', () => ({ rng: jest.fn(() => 0) }));

import store from '../../store/index.js';
import { rng } from '../../utilities/rng.js';
import variables from './variables.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeScene(overrides = {}) {
  return {
    mapVars:    {},
    sys:        { settings: { key: 'PalletTown' } },
    config:     {},
    characters: new Map(),
    gridEngine: null,
    ...overrides,
  };
}

function makeRunner(scene = makeScene(), { debug = false, queue = [] } = {}) {
  return {
    _scene: scene,
    _queue: queue,
    _step: jest.fn(),
    _branch: jest.fn(),
    _debug: () => debug,
    _resolveAnchor: jest.fn(() => null),
  };
}

const THEN = [{ cmd: 'text', text: 'pass' }];
const ELSE = [{ cmd: 'text', text: 'fail' }];

/** Run a branching command and report which branch it took. */
function branchOf(handler, fields, runner = makeRunner()) {
  variables[handler](runner, { cmd: handler, then: THEN, else: ELSE, ...fields });
  const taken = runner._branch.mock.calls[0][0];
  return taken === THEN ? 'then' : taken === ELSE ? 'else' : taken;
}

beforeEach(() => {
  store.commit.mockClear();
  rng.mockReset().mockReturnValue(0);
});

// ─── random_var ───────────────────────────────────────────────────────────────

describe('random_var', () => {
  test('picks a value with the seeded rng, stores it and persists it for the map', () => {
    rng.mockReturnValue(0.5);
    const runner = makeRunner();
    variables.random_var(runner, { cmd: 'random_var', key: 'prize', values: ['a', 'b', 'c'] });

    expect(runner._scene.mapVars.prize).toBe('b');
    expect(store.commit).toHaveBeenCalledWith('game/SET_MAP_VAR', { map: 'PalletTown', key: 'prize', value: 'b' });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('the highest rng value picks the last entry', () => {
    rng.mockReturnValue(0.999);
    const runner = makeRunner();
    variables.random_var(runner, { cmd: 'random_var', key: 'k', values: [1, 2, 3] });
    expect(runner._scene.mapVars.k).toBe(3);
  });

  test('accepts an object of values (Tiled class property)', () => {
    rng.mockReturnValue(0.7);
    const runner = makeRunner();
    variables.random_var(runner, { cmd: 'random_var', key: 'k', values: { first: 'x', second: 'y' } });
    expect(runner._scene.mapVars.k).toBe('y');
  });

  test('can read the candidate list from another map var', () => {
    const runner = makeRunner(makeScene({ mapVars: { pool: ['only'] } }));
    variables.random_var(runner, { cmd: 'random_var', key: 'k', values_var: 'pool', values: ['ignored'] });
    expect(runner._scene.mapVars.k).toBe('only');
  });

  test('stores undefined when there is nothing to pick from', () => {
    const runner = makeRunner();
    variables.random_var(runner, { cmd: 'random_var', key: 'k' });
    expect(runner._scene.mapVars).toHaveProperty('k', undefined);
    expect(runner._step).toHaveBeenCalled();
  });
});

// ─── set_var ──────────────────────────────────────────────────────────────────

describe('set_var', () => {
  test('stores the value on the scene and in the save, then continues', () => {
    const runner = makeRunner();
    variables.set_var(runner, { cmd: 'set_var', key: 'door', value: 'open' });
    expect(runner._scene.mapVars.door).toBe('open');
    expect(store.commit).toHaveBeenCalledWith('game/SET_MAP_VAR', { map: 'PalletTown', key: 'door', value: 'open' });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('logs in debug mode', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    variables.set_var(makeRunner(makeScene(), { debug: true }), { cmd: 'set_var', key: 'k', value: 1 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('set_var — key: "k", value: 1'));
    log.mockRestore();
  });
});

// ─── if_var ───────────────────────────────────────────────────────────────────

describe('if_var', () => {
  const withVars = (mapVars) => makeRunner(makeScene({ mapVars }));

  test('eq (default) compares loosely', () => {
    expect(branchOf('if_var', { key: 'n', value: '3' }, withVars({ n: 3 }))).toBe('then');
    expect(branchOf('if_var', { key: 'n', value: 4 },   withVars({ n: 3 }))).toBe('else');
  });

  test('neq inverts the comparison', () => {
    expect(branchOf('if_var', { key: 'n', value: 4, comparison: 'neq' }, withVars({ n: 3 }))).toBe('then');
    expect(branchOf('if_var', { key: 'n', value: 3, comparison: 'neq' }, withVars({ n: 3 }))).toBe('else');
  });

  test('"true"/"false" strings on either side are treated as booleans', () => {
    expect(branchOf('if_var', { key: 'b', value: true },    withVars({ b: 'true' }))).toBe('then');
    expect(branchOf('if_var', { key: 'b', value: 'false' }, withVars({ b: false }))).toBe('then');
    expect(branchOf('if_var', { key: 'b', value: 'true' },  withVars({ b: 'false' }))).toBe('else');
  });

  test('an unset variable matches a missing value (both null-ish)', () => {
    expect(branchOf('if_var', { key: 'unset' }, withVars({}))).toBe('then');
    expect(branchOf('if_var', { key: 'unset', value: 'x' }, withVars({}))).toBe('else');
  });

  test('in / nin test membership', () => {
    const vars = { colour: 'red' };
    expect(branchOf('if_var', { key: 'colour', comparison: 'in',  value: ['blue', 'red'] }, withVars(vars))).toBe('then');
    expect(branchOf('if_var', { key: 'colour', comparison: 'in',  value: ['blue'] },        withVars(vars))).toBe('else');
    expect(branchOf('if_var', { key: 'colour', comparison: 'nin', value: ['blue'] },        withVars(vars))).toBe('then');
    expect(branchOf('if_var', { key: 'colour', comparison: 'nin', value: 'red' },           withVars(vars))).toBe('else');
  });

  test('"var" compares against another map variable', () => {
    expect(branchOf('if_var', { key: 'a', comparison: 'var', value: 'b' }, withVars({ a: 5, b: 5 }))).toBe('then');
    expect(branchOf('if_var', { key: 'a', comparison: 'var', value: 'b' }, withVars({ a: 5, b: 6 }))).toBe('else');
  });

  test('missing branches run as empty', () => {
    expect(branchOf('if_var', { key: 'k', value: 1, then: undefined, else: undefined }, withVars({ k: 1 }))).toEqual([]);
  });

  test('numeric lt / lte / gte / gt compare as numbers', () => {
    const vars = { n: '5' };
    expect(branchOf('if_var', { key: 'n', comparison: 'lt',  value: '10' }, withVars(vars))).toBe('then');
    expect(branchOf('if_var', { key: 'n', comparison: 'lt',  value: 5 },    withVars(vars))).toBe('else');
    expect(branchOf('if_var', { key: 'n', comparison: 'lte', value: 5 },    withVars(vars))).toBe('then');
    expect(branchOf('if_var', { key: 'n', comparison: 'gte', value: '6' },  withVars(vars))).toBe('else');
    expect(branchOf('if_var', { key: 'n', comparison: 'gt',  value: 4 },    withVars(vars))).toBe('then');
  });

  test('numeric comparisons treat an unset variable as 0', () => {
    expect(branchOf('if_var', { key: 'count', comparison: 'lt', value: 3 }, withVars({}))).toBe('then');
  });

  test('numeric comparisons fail on non-numeric values', () => {
    expect(branchOf('if_var', { key: 'c', comparison: 'gt', value: 1 }, withVars({ c: 'red' }))).toBe('else');
  });
});

// ─── if_variant ───────────────────────────────────────────────────────────────

describe('if_variant', () => {
  const inVariant = (variant, queue = []) => makeRunner(makeScene({ config: { variant } }), { queue });

  test('takes "then" when the scene variant matches', () => {
    expect(branchOf('if_variant', { value: 'night' }, inVariant('night'))).toBe('then');
    expect(branchOf('if_variant', { value: 'night' }, inVariant('day'))).toBe('else');
  });

  test('accepts a list of variants', () => {
    expect(branchOf('if_variant', { value: ['dusk', 'night'] }, inVariant('night'))).toBe('then');
  });

  test('neq takes "then" when the variant is not listed', () => {
    expect(branchOf('if_variant', { value: 'night', comparison: 'neq' }, inVariant('day'))).toBe('then');
    expect(branchOf('if_variant', { value: 'night', comparison: 'neq' }, inVariant('night'))).toBe('else');
  });

  test('a scene without variant compares as null', () => {
    expect(branchOf('if_variant', { value: 'night' }, makeRunner())).toBe('else');
    expect(branchOf('if_variant', { value: null }, makeRunner())).toBe('then');
  });

  test('a match skips the directly following if_variant alternatives (else-if chain)', () => {
    const rest  = { cmd: 'text', text: 'after' };
    const queue = [{ cmd: 'if_variant', value: 'day' }, { cmd: 'if_variant', value: 'dusk' }, rest];
    const runner = inVariant('night', queue);
    variables.if_variant(runner, { cmd: 'if_variant', value: 'night', then: THEN });
    expect(runner._queue).toEqual([rest]);
    expect(runner._branch).toHaveBeenCalledWith(THEN);
  });

  test('a miss leaves the following alternatives in place', () => {
    const queue = [{ cmd: 'if_variant', value: 'day' }];
    const runner = inVariant('day', queue);
    variables.if_variant(runner, { cmd: 'if_variant', value: 'night' });
    expect(runner._queue).toHaveLength(1);
    expect(runner._branch).toHaveBeenCalledWith([]);
  });
});

// ─── if_facing ────────────────────────────────────────────────────────────────

describe('if_facing', () => {
  test('checks the player by default', () => {
    const scene = makeScene();
    scene.characters.set('player', { getFacingDirection: () => 'up' });
    expect(branchOf('if_facing', { direction: 'up' }, makeRunner(scene))).toBe('then');
    expect(branchOf('if_facing', { direction: 'down' }, makeRunner(scene))).toBe('else');
  });

  test('checks a named target', () => {
    const scene = makeScene();
    scene.characters.set('guard', { getFacingDirection: () => 'left' });
    expect(branchOf('if_facing', { target: 'guard', direction: 'left' }, makeRunner(scene))).toBe('then');
  });

  test('falls back to GridEngine when the character is not in the scene map', () => {
    const scene = makeScene({ gridEngine: { getFacingDirection: jest.fn(() => 'right') } });
    expect(branchOf('if_facing', { target: 'ghost', direction: 'right' }, makeRunner(scene))).toBe('then');
    expect(scene.gridEngine.getFacingDirection).toHaveBeenCalledWith('ghost');
  });

  test('fails when no facing direction can be found', () => {
    expect(branchOf('if_facing', { direction: 'up' }, makeRunner(makeScene({ characters: undefined })))).toBe('else');
  });
});

// ─── if_npc_at ────────────────────────────────────────────────────────────────

describe('if_npc_at', () => {
  function atScene(positions) {
    return makeScene({
      gridEngine: {
        hasCharacter: jest.fn(id => id in positions),
        getPosition:  jest.fn(id => positions[id] ?? null),
      },
    });
  }

  test('matches the character by exact id at the given tile', () => {
    const runner = makeRunner(atScene({ guard: { x: 4, y: 7 } }));
    expect(branchOf('if_npc_at', { name: 'guard', x: 4, y: 7 }, runner)).toBe('then');
  });

  test('does not guess an npc_ prefixed id', () => {
    const runner = makeRunner(atScene({ npc_guard: { x: 4, y: 7 } }));
    expect(branchOf('if_npc_at', { name: 'guard', x: 4, y: 7 }, runner)).toBe('else');
    expect(runner._scene.gridEngine.getPosition).not.toHaveBeenCalled();
  });

  test('takes "else" at a different tile', () => {
    expect(branchOf('if_npc_at', { name: 'guard', x: 4, y: 8 }, makeRunner(atScene({ guard: { x: 4, y: 7 } })))).toBe('else');
  });

  test('takes "else" when the character does not exist or there is no GridEngine', () => {
    expect(branchOf('if_npc_at', { name: 'nobody', x: 0, y: 0 }, makeRunner(atScene({})))).toBe('else');
    expect(branchOf('if_npc_at', { name: 'guard', x: 0, y: 0 }, makeRunner())).toBe('else');
  });

  test('resolves an anchor name to a tile', () => {
    const runner = makeRunner(atScene({ guard: { x: 2, y: 3 } }));
    runner._resolveAnchor.mockReturnValue({ x: 2, y: 3, facingDir: null });
    expect(branchOf('if_npc_at', { name: 'guard', anchor: 'Post', x: 9, y: 9 }, runner)).toBe('then');
    expect(runner._resolveAnchor).toHaveBeenCalledWith('Post');
  });

  test('falls back to x/y when the anchor is not found', () => {
    const runner = makeRunner(atScene({ guard: { x: 9, y: 9 } }));
    expect(branchOf('if_npc_at', { name: 'guard', anchor: 'Missing', x: 9, y: 9 }, runner)).toBe('then');
  });

  test('takes "else" when GridEngine reports no position', () => {
    const scene = atScene({ guard: null });
    expect(branchOf('if_npc_at', { name: 'guard', x: 0, y: 0 }, makeRunner(scene))).toBe('else');
  });
});

// ─── Debug logging ────────────────────────────────────────────────────────────

describe('debug logging', () => {
  test.each([
    ['random_var', { key: 'k', values: ['v'] }, 'random_var — key: "k"'],
    ['if_var',     { key: 'k', value: 1 },      'if_var — key: "k"'],
    ['if_variant', { value: 'night' },          'if_variant — scene variant'],
    ['if_facing',  { direction: 'up' },         'if_facing — target: "player"'],
  ])('%s logs its decision', (handler, fields, expected) => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    variables[handler](makeRunner(makeScene(), { debug: true }), { cmd: handler, ...fields });
    expect(log).toHaveBeenCalledWith(expect.stringContaining(expected));
    log.mockRestore();
  });

  test('if_npc_at logs its decision', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const scene = makeScene({ gridEngine: { hasCharacter: () => true, getPosition: () => ({ x: 1, y: 1 }) } });
    variables.if_npc_at(makeRunner(scene, { debug: true }), { cmd: 'if_npc_at', name: 'a', x: 1, y: 1 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('if_npc_at — name: "a"'));
    log.mockRestore();
  });
});
