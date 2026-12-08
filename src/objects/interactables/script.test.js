import Script from './script.js';
import ScriptRunner from '../../utilities/ScriptRunner.js';
import store from '../../store/index.js';

jest.mock('../../utilities/ScriptRunner.js', () => {
  const run = jest.fn();
  const Ctor = jest.fn(() => ({ run }));
  Ctor._run = run;
  return { __esModule: true, default: Ctor };
});

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;
const SCRIPT = [{ cmd: 'text', text: 'Snorlax woke up!' }];

function flute(name, x, y, w = 1, h = 1, extra = {}) {
  return {
    name, type: 'trigger', x: x * TS, y: y * TS, width: w * TS, height: h * TS,
    props: { script: SCRIPT, trigger: 'item', item: 'poke_flute', ...extra },
  };
}

function makeScene(objs, playerPos = { x: 0, y: 0 }) {
  const interactTile = jest.fn();
  return {
    game: { config: { debug: { console: {} }, tilemap: {} } },
    config: {},
    mapVars: {},
    findInteractions: jest.fn(type => (type === 'trigger' ? objs : [])),
    getPropertyFromTile: (obj, name) => obj.props?.[name],
    interactTile,
    gridEngine: {
      hasCharacter: id => id === 'player',
      getPosition: () => playerPos,
    },
    time: { delayedCall: (_ms, fn) => fn() },
  };
}

beforeEach(() => {
  ScriptRunner.mockClear();
  ScriptRunner._run.mockClear();
});

// ─── trigger: "item" ──────────────────────────────────────────────────────────

describe('Script item trigger', () => {
  test('runs the script when the player stands inside the rect', () => {
    const scene = makeScene([flute('East', 10, 5, 2, 3)], { x: 11, y: 7 });
    const s = new Script(scene);
    s.init();

    expect(s.useItem('poke_flute')).toBe(true);
    expect(ScriptRunner).toHaveBeenCalledWith(scene, SCRIPT);
    expect(ScriptRunner._run).toHaveBeenCalled();
  });

  test('does nothing outside the rect', () => {
    const scene = makeScene([flute('East', 10, 5, 2, 3)], { x: 12, y: 7 });
    const s = new Script(scene);
    s.init();

    expect(s.useItem('poke_flute')).toBe(false);
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('does nothing for a different item', () => {
    const scene = makeScene([flute('West', 3, 3)], { x: 3, y: 3 });
    const s = new Script(scene);
    s.init();

    expect(s.useItem('bicycle')).toBe(false);
  });

  test('honours only_if (Snorlax already moved)', () => {
    const onlyIf = { key: 'test_snorlax_moved', value: [{ type: 'string', value: 'false' }] };
    const scene = makeScene([flute('West', 3, 3, 1, 1, { only_if: onlyIf })], { x: 3, y: 3 });
    const s = new Script(scene);
    s.init();

    store.commit('game/PATCH_FLAGS', { test_snorlax_moved: true });
    expect(s.useItem('poke_flute')).toBe(false);
    store.commit('game/PATCH_FLAGS', { test_snorlax_moved: false });
    expect(s.useItem('poke_flute')).toBe(true);
  });

  test('item triggers stay out of the Z-press registry', () => {
    const scene = makeScene([flute('West', 3, 3), { ...flute('Talk', 4, 4), props: { script: SCRIPT } }]);
    new Script(scene).init();

    expect(scene.interactTile).toHaveBeenCalledTimes(1);
    expect(scene.interactTile.mock.calls[0][1].name).toBe('Talk');
  });
});
