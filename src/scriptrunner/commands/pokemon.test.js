jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: {
    state: {
      party: { list: [] },
      game:  { gameFlags: {}, trainerId: 0x12345, secretId: 0x0042 },
    },
    commit: jest.fn(),
  },
}));

jest.mock('@Data/gameDef.js', () => {
  const def = { starterMon: [1, 4, 7] };
  return { getGameDef: jest.fn(() => def), __def: def };
});

// A tiny world dex: Bulbasaur (1), Pikachu (25); Mew (151) resolves but is not in this world.
jest.mock('@Data/dex.js', () => {
  const byName = { bulbasaur: 1, pikachu: 25, mew: 151 };
  const inWorld = new Set([1, 25]);
  const dex = {
    resolve:  jest.fn(x => (typeof x === 'number' ? x : byName[String(x).toLowerCase()] ?? null)),
    has:      jest.fn(id => inWorld.has(id)),
    getEntry: jest.fn(id => ({ nat_dex_id: id })),
  };
  return { getDex: jest.fn(() => dex) };
});

import Phaser from 'phaser';
import pokemonCmds, { scriptFilter } from './pokemon.js';
import store from '../../store/index.js';
import { __def as gameDef } from '@Data/gameDef.js';
import { giftOt } from '../../utilities/tid.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeScene({ key = 'Route1' } = {}) {
  return { game: { events: new Phaser.Events.EventEmitter() }, sys: { settings: { key } } };
}

function makeRunner({ scene = makeScene(), owner = null, debug = false } = {}) {
  return {
    _scene:  scene,
    _owner:  owner,
    _step:   jest.fn(),
    _branch: jest.fn(),
    _debug:  jest.fn(() => debug),
  };
}

function setParty(n) {
  store.state.party.list = Array.from({ length: n }, (_, i) => ({ pid: 100 + i }));
}

/** The payload of the only party/ADD_POKEMON commit. */
function addedMon() {
  const calls = store.commit.mock.calls.filter(([type]) => type === 'party/ADD_POKEMON');
  expect(calls).toHaveLength(1);
  return calls[0][1];
}

/** Make the mocked party/ADD_POKEMON push a Pokémon, as the real mutation does when the party has room. */
function addForReal() {
  store.commit.mockImplementation((type, p) => {
    if (type === 'party/ADD_POKEMON' && store.state.party.list.length < 6) {
      store.state.party.list.push({ pid: 900, species: p.natDexId });
    }
  });
}

/** The species committed as caught to the Pokédex. */
function caught() {
  return store.commit.mock.calls.filter(([type]) => type === 'pokedex/CATCH').map(([, id]) => id);
}

let warnSpy;
beforeEach(() => {
  jest.clearAllMocks();
  store.commit.mockImplementation(() => {});
  setParty(1);
  store.state.game.gameFlags = {};
  gameDef.starterMon = [1, 4, 7];
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warnSpy.mockRestore());

// ─── give_pokemon ─────────────────────────────────────────────────────────────

describe('give_pokemon', () => {
  test('adds the species by name with defaults and continues', () => {
    const runner = makeRunner();

    pokemonCmds.give_pokemon(runner, { species: 'Pikachu' });

    expect(addedMon()).toEqual({
      natDexId: 25, level: 5, nickname: null, shiny: false, ot: giftOt('Route1'),
    });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('accepts a national dex number, as a number or a numeric string', () => {
    pokemonCmds.give_pokemon(makeRunner(), { species: 1 });
    expect(addedMon().natDexId).toBe(1);

    store.commit.mockClear();
    pokemonCmds.give_pokemon(makeRunner(), { species: '25' });
    expect(addedMon().natDexId).toBe(25);
  });

  test('passes level, nickname and shiny through', () => {
    pokemonCmds.give_pokemon(makeRunner(), { species: 'bulbasaur', level: 12, nickname: 'Bulby', shiny: true });
    expect(addedMon()).toMatchObject({ natDexId: 1, level: 12, nickname: 'Bulby', shiny: true });
  });

  test.each([
    ['an unknown name', 'Agumon'],
    ['a species missing from this world', 'Mew'],
    ['no species', undefined],
  ])('warns and continues for %s', (_label, species) => {
    const runner = makeRunner();

    pokemonCmds.give_pokemon(runner, { species });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Unknown species'));
    expect(store.commit).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  describe('Pokédex', () => {
    test('marks the gift caught', () => {
      addForReal();
      pokemonCmds.give_pokemon(makeRunner(), { species: 'pikachu', nickname: 'Sparky' });
      expect(caught()).toEqual([25]);
    });

    test('marks nothing when the party is full and nothing was added', () => {
      addForReal();
      setParty(6);
      pokemonCmds.give_pokemon(makeRunner(), { species: 'pikachu' });
      expect(caught()).toEqual([]);
    });
  });

  describe('original trainer', () => {
    test('explicit tid/sid win', () => {
      pokemonCmds.give_pokemon(makeRunner({ owner: 'Bill' }), { species: 'pikachu', tid: 7, sid: 8 });
      expect(addedMon().ot).toEqual({ tid: 7, sid: 8 });
    });

    test('a partial override keeps the gifter-derived half', () => {
      pokemonCmds.give_pokemon(makeRunner(), { species: 'pikachu', from: 'Bill', tid: 7 });
      expect(addedMon().ot).toEqual({ tid: 7, sid: giftOt('Bill').sid });
    });

    test('from names the gifter before the script owner', () => {
      pokemonCmds.give_pokemon(makeRunner({ owner: 'Oak' }), { species: 'pikachu', from: 'Bill' });
      expect(addedMon().ot).toEqual(giftOt('Bill'));
    });

    test('a blank from falls back to the NPC running the script', () => {
      pokemonCmds.give_pokemon(makeRunner({ owner: 'Oak' }), { species: 'pikachu', from: '' });
      expect(addedMon().ot).toEqual(giftOt('Oak'));
    });

    test('without from or owner, the map key is the gifter', () => {
      pokemonCmds.give_pokemon(makeRunner({ scene: makeScene({ key: 'CeladonCity' }) }), { species: 'pikachu' });
      expect(addedMon().ot).toEqual(giftOt('CeladonCity'));
    });

    test('with nothing at all, the gifter is "gift"', () => {
      const scene = makeScene();
      delete scene.sys;
      pokemonCmds.give_pokemon(makeRunner({ scene }), { species: 'pikachu' });
      expect(addedMon().ot).toEqual(giftOt('gift'));
    });

    test('the same gifter always gives the same OT', () => {
      pokemonCmds.give_pokemon(makeRunner({ owner: 'Bill' }), { species: 'pikachu' });
      pokemonCmds.give_pokemon(makeRunner({ owner: 'bill' }), { species: 'bulbasaur' });
      const [a, b] = store.commit.mock.calls.map(c => c[1].ot);
      expect(a).toEqual(b);
    });
  });

  describe('follower', () => {
    test('a first Pokémon spawns the follower when the follower flag is on', () => {
      setParty(0);
      store.state.game.gameFlags.follower_pokemon = true;
      const runner = makeRunner();
      const onChange = jest.fn();
      runner._scene.game.events.on('follower-pokemon-change', onChange);

      pokemonCmds.give_pokemon(runner, { species: 'pikachu' });

      expect(onChange).toHaveBeenCalledWith(true);
    });

    test('no follower event when the party already had a Pokémon', () => {
      setParty(1);
      store.state.game.gameFlags.follower_pokemon = true;
      const runner = makeRunner();
      const onChange = jest.fn();
      runner._scene.game.events.on('follower-pokemon-change', onChange);

      pokemonCmds.give_pokemon(runner, { species: 'pikachu' });

      expect(onChange).not.toHaveBeenCalled();
    });

    test('no follower event when the flag is off', () => {
      setParty(0);
      const runner = makeRunner();
      const onChange = jest.fn();
      runner._scene.game.events.on('follower-pokemon-change', onChange);

      pokemonCmds.give_pokemon(runner, { species: 'pikachu' });

      expect(onChange).not.toHaveBeenCalled();
    });
  });
});

// ─── give_starter ─────────────────────────────────────────────────────────────

describe('give_starter', () => {
  test('gives the first starter by default, with the player as OT', () => {
    const runner = makeRunner();

    pokemonCmds.give_starter(runner, {});

    expect(addedMon()).toEqual({ natDexId: 1, level: 5, ot: { tid: 0x2345, sid: 0x0042 } });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('marks the starter caught', () => {
    addForReal();
    pokemonCmds.give_starter(makeRunner(), { index: 2 });
    expect(caught()).toEqual([4]);
  });

  test('index is 1-based and level is passed through', () => {
    pokemonCmds.give_starter(makeRunner(), { index: 3, level: 10 });
    expect(addedMon()).toMatchObject({ natDexId: 7, level: 10 });
  });

  test.each([
    ['index past the list', { index: 4 }, 'no starter at index 4'],
    ['index 0',             { index: 0 }, 'no starter at index 0'],
  ])('warns and continues for %s', (_label, cmd, msg) => {
    const runner = makeRunner();

    pokemonCmds.give_starter(runner, cmd);

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(msg));
    expect(store.commit).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['missing', undefined],
    ['empty', []],
    ['not an array', 'bulbasaur'],
  ])('warns and continues when starterMon is %s', (_label, starterMon) => {
    gameDef.starterMon = starterMon;
    const runner = makeRunner();

    pokemonCmds.give_starter(runner, {});

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('no starterMon defined'));
    expect(store.commit).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a first starter spawns the follower when the flag is on', () => {
    setParty(0);
    store.state.game.gameFlags.follower_pokemon = true;
    const runner = makeRunner();
    const onChange = jest.fn();
    runner._scene.game.events.on('follower-pokemon-change', onChange);

    pokemonCmds.give_starter(runner, {});

    expect(onChange).toHaveBeenCalledWith(true);
  });
});

// ─── Nickname offer ───────────────────────────────────────────────────────────

describe('nickname offer after give_pokemon / give_starter', () => {
  /** ADD_POKEMON really adds (pid 500) unless the party is full; the overworld listens for the offer. */
  function setup() {
    store.commit.mockImplementation((type) => {
      if (type === 'party/ADD_POKEMON' && store.state.party.list.length < 6) store.state.party.list.push({ pid: 500 });
    });
    const runner = makeRunner();
    const asked = jest.fn();
    runner._scene.game.events.on('overworld-nickname', asked);
    return { runner, asked, events: runner._scene.game.events };
  }
  afterEach(() => store.commit.mockReset());

  test.each([
    ['give_pokemon', { species: 'pikachu' }],
    ['give_starter', { index: 1 }],
  ])('%s asks to nickname the new Pokémon and waits for the answer', (name, cmd) => {
    const { runner, asked, events } = setup();
    pokemonCmds[name](runner, cmd);
    expect(asked).toHaveBeenCalledWith({ pid: 500 });
    expect(runner._step).not.toHaveBeenCalled();
    events.emit('overworld-nickname-complete');
    events.emit('overworld-nickname-complete');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['a gift already named', 'give_pokemon', { species: 'pikachu', nickname: 'Sparky' }],
    ['ask_nickname: false', 'give_starter', { index: 1, ask_nickname: false }],
  ])('no offer for %s', (_label, name, cmd) => {
    const { runner, asked } = setup();
    pokemonCmds[name](runner, cmd);
    expect(asked).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('no offer when the party was full and nothing was added', () => {
    const { runner, asked } = setup();
    setParty(6);
    pokemonCmds.give_pokemon(runner, { species: 'pikachu' });
    expect(asked).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('no offer without an overworld UI listening', () => {
    store.commit.mockImplementation(() => store.state.party.list.push({ pid: 500 }));
    const runner = makeRunner();
    pokemonCmds.give_starter(runner, {});
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── move_to_box / heal_party ─────────────────────────────────────────────────

describe('move_to_box', () => {
  test('moves the given slot to the box and continues', () => {
    const runner = makeRunner();
    pokemonCmds.move_to_box(runner, { slot: 2 });
    expect(store.commit).toHaveBeenCalledWith('party/MOVE_TO_BOX', { slot: 2 });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('slot defaults to 0', () => {
    pokemonCmds.move_to_box(makeRunner(), {});
    expect(store.commit).toHaveBeenCalledWith('party/MOVE_TO_BOX', { slot: 0 });
  });
});

describe('heal_party', () => {
  test('restores the whole party and continues', () => {
    const runner = makeRunner();
    pokemonCmds.heal_party(runner, {});
    expect(store.commit).toHaveBeenCalledWith('party/RESTORE_ALL');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── if_party_count ───────────────────────────────────────────────────────────

describe('if_party_count', () => {
  const THEN = [{ cmd: 'then' }];
  const ELSE = [{ cmd: 'else' }];

  /** Run the command against a party of `size`; returns the branch taken. */
  function branchFor(size, cmd) {
    setParty(size);
    const runner = makeRunner();
    pokemonCmds.if_party_count(runner, { then: THEN, else: ELSE, ...cmd });
    expect(runner._branch).toHaveBeenCalledTimes(1);
    expect(runner._step).not.toHaveBeenCalled();
    return runner._branch.mock.calls[0][0] === THEN ? 'then' : 'else';
  }

  test.each([
    // size, comparison, count, expected
    [1, undefined, undefined, 'then'], // defaults: eq 1
    [2, undefined, undefined, 'else'],
    [3, 'eq',  3, 'then'],
    [3, 'lt',  3, 'else'],
    [2, 'lt',  3, 'then'],
    [3, 'lte', 3, 'then'],
    [4, 'lte', 3, 'else'],
    [3, 'gte', 3, 'then'],
    [2, 'gte', 3, 'else'],
    [4, 'gt',  3, 'then'],
    [3, 'gt',  3, 'else'],
    [0, 'eq',  0, 'then'],
    [3, 'neq', 3, 'else'],
    [2, 'neq', 3, 'then'],
  ])('party of %p, comparison %p, count %p → %s', (size, comparison, count, expected) => {
    expect(branchFor(size, { comparison, count })).toBe(expected);
  });

  test('an unknown comparison fails', () => {
    expect(branchFor(1, { comparison: 'ne', count: 2 })).toBe('else');
  });

  test('the old op field is not read', () => {
    expect(branchFor(2, { op: 'gte', count: 1 })).toBe('else'); // still the default, eq 1
  });

  test('Object.prototype names are unknown comparisons, not functions', () => {
    expect(branchFor(1, { comparison: 'toString', count: 1 })).toBe('else');
    expect(branchFor(1, { comparison: 'constructor', count: 1 })).toBe('else');
  });

  test('missing branches default to empty lists', () => {
    setParty(1);
    const runner = makeRunner();
    pokemonCmds.if_party_count(runner, { count: 1 });
    expect(runner._branch).toHaveBeenCalledWith([]);

    const runner2 = makeRunner();
    pokemonCmds.if_party_count(runner2, { count: 5 });
    expect(runner2._branch).toHaveBeenCalledWith([]);
  });

  test('logs the comparison in debug mode', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    setParty(2);
    pokemonCmds.if_party_count(makeRunner({ debug: true }), { comparison: 'gte', count: 2 });
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('pass'));
    logSpy.mockRestore();
  });
});

// ─── teach_move ───────────────────────────────────────────────────────────────

describe('teach_move', () => {
  test('asks the overworld to teach the move and continues when it completes', () => {
    setParty(3);
    const runner = makeRunner();
    const onTeach = jest.fn();
    runner._scene.game.events.on('overworld-teach-move', onTeach);

    pokemonCmds.teach_move(runner, { slot: 2, move: 'Surf', pp: 99 });

    expect(onTeach).toHaveBeenCalledWith({ pid: 102, move: 'Surf' });
    expect(runner._step).not.toHaveBeenCalled();

    runner._scene.game.events.emit('overworld-teach-move-complete');
    runner._scene.game.events.emit('overworld-teach-move-complete');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('slot defaults to 0 and move to an empty string', () => {
    setParty(1);
    const runner = makeRunner();
    const onTeach = jest.fn();
    runner._scene.game.events.on('overworld-teach-move', onTeach);

    pokemonCmds.teach_move(runner, {});

    expect(onTeach).toHaveBeenCalledWith({ pid: 100, move: '' });
  });

  test('an empty slot skips straight on', () => {
    setParty(1);
    const runner = makeRunner();
    const onTeach = jest.fn();
    runner._scene.game.events.on('overworld-teach-move', onTeach);

    pokemonCmds.teach_move(runner, { slot: 4, move: 'Surf' });

    expect(onTeach).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── if_party_has / take_pokemon (quests) ─────────────────────────────────────

describe('scriptFilter', () => {
  test('drops blank members and turns species names, numbers and comma lists into dex ids', () => {
    expect(scriptFilter({ species: 'Pikachu', nature: '', minLevel: 10, nickname: null })).toEqual({ species: [25], minLevel: 10 });
    expect(scriptFilter({ species: 'bulbasaur, 25' }).species).toEqual([1, 25]);
    expect(scriptFilter({ species: 'Mew' }).species).toEqual([-1]);
    expect(scriptFilter(undefined)).toEqual({});
  });
});

describe('if_party_has', () => {
  const THEN = [{ cmd: 'text', text: 'What a PIKACHU!' }];
  const ELSE = [{ cmd: 'text', text: 'Come back with one.' }];
  const sceneWithVars = () => ({ ...makeScene(), mapVars: {} });

  beforeEach(() => {
    store.state.party.list = [{ pid: 1, species: 1, level: 5 }, { pid: 2, species: 25, level: 12 }];
  });

  test('a match runs then and stores the first matching slot in var', () => {
    const runner = makeRunner({ scene: sceneWithVars() });
    pokemonCmds.if_party_has(runner, { cmd: 'if_party_has', filter: { species: 'pikachu', minLevel: 10 }, var: 'shown', then: THEN, else: ELSE });
    expect(runner._branch).toHaveBeenCalledWith(THEN);
    expect(runner._scene.mapVars.shown).toBe(1);
    expect(store.commit).toHaveBeenCalledWith('game/SET_MAP_VAR', { map: 'Route1', key: 'shown', value: 1 });
  });

  test('no match runs else and stores -1', () => {
    const runner = makeRunner({ scene: sceneWithVars() });
    pokemonCmds.if_party_has(runner, { cmd: 'if_party_has', filter: { species: 'pikachu', minLevel: 20 }, var: 'shown', then: THEN, else: ELSE });
    expect(runner._branch).toHaveBeenCalledWith(ELSE);
    expect(runner._scene.mapVars.shown).toBe(-1);
  });

  test('no filter: any Pokémon', () => {
    const runner = makeRunner();
    pokemonCmds.if_party_has(runner, { cmd: 'if_party_has', then: THEN, else: ELSE });
    expect(runner._branch).toHaveBeenCalledWith(THEN);
  });
});

describe('take_pokemon', () => {
  const ELSE = [{ cmd: 'text', text: 'You need it.' }];

  test('takes the Pokémon in slot, or in the slot a map variable holds', () => {
    store.state.party.list = [{ pid: 1 }, { pid: 2 }, { pid: 3 }];
    const runner = makeRunner({ scene: { ...makeScene(), mapVars: { shown: 2 } } });
    pokemonCmds.take_pokemon(runner, { cmd: 'take_pokemon', slot: 0 });
    pokemonCmds.take_pokemon(runner, { cmd: 'take_pokemon', slot_var: 'shown', else: ELSE });
    expect(store.commit.mock.calls).toEqual([['party/REMOVE', { slot: 0 }], ['party/REMOVE', { slot: 2 }]]);
    expect(runner._step).toHaveBeenCalledTimes(2);
  });

  test('refuses an empty slot, -1, or the last Pokémon able to battle, and runs else', () => {
    store.state.party.list = [{ pid: 1 }, { pid: 2, hp: 0 }];
    const runner = makeRunner({ scene: { ...makeScene(), mapVars: { none: -1 } } });
    pokemonCmds.take_pokemon(runner, { cmd: 'take_pokemon', slot: 0, else: ELSE });
    pokemonCmds.take_pokemon(runner, { cmd: 'take_pokemon', slot: 5, else: ELSE });
    pokemonCmds.take_pokemon(runner, { cmd: 'take_pokemon', slot_var: 'none', else: ELSE });
    pokemonCmds.take_pokemon(runner, { cmd: 'take_pokemon', slot: 1, else: ELSE });
    expect(store.commit.mock.calls).toEqual([['party/REMOVE', { slot: 1 }]]);
    expect(runner._branch.mock.calls).toEqual([[ELSE], [ELSE], [ELSE]]);
  });
});
