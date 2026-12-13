jest.mock('@Utilities', () => ({
  assertNotReservedId: jest.requireActual('../../utilities/reservedIds.js').assertNotReservedId,
}));
jest.mock('@Objects', () => {
  const mockFlock = jest.fn().mockImplementation(function (scene, name, pokeId, x, y, direction, grid) {
    Object.assign(this, { scene, name, pokeId, x, y, direction, grid });
    this.active  = true;
    this.update  = jest.fn();
    this.destroy = jest.fn();
  });
  return {
    Flock: mockFlock,
    Direction: { UP: 'UP', DOWN: 'DOWN', LEFT: 'LEFT', RIGHT: 'RIGHT' },
  };
});
jest.mock('@Data/dex.js', () => ({
  getDex: jest.fn(() => ({
    pokedex: {
      16: { nat_dex_id: 16, species: 'Pidgey' },
      41: { nat_dex_id: 41, species: 'Zubat' },
      151: { nat_dex_id: 151, species: 'Mew' },
    },
  })),
}));

import spawn from './spawn.js';
import { Flock } from '@Objects';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeSubject() {
  const subs = new Set();
  return {
    subscribe(fn) { subs.add(fn); return { unsubscribe: () => subs.delete(fn) }; },
    next(v) { [...subs].forEach(fn => fn(v)); },
    get size() { return subs.size; },
  };
}

/** Minimal event emitter with on/once/off/emit — used for scene.load and scene.events. */
function makeEmitter() {
  const handlers = new Map();
  const add = (evt, fn, once) => {
    if (!handlers.has(evt)) handlers.set(evt, []);
    handlers.get(evt).push({ fn, once });
  };
  return {
    on:   jest.fn((evt, fn) => add(evt, fn, false)),
    once: jest.fn((evt, fn) => add(evt, fn, true)),
    off:  jest.fn((evt, fn) => {
      const list = handlers.get(evt);
      if (list) handlers.set(evt, list.filter(h => h.fn !== fn));
    }),
    emit(evt, ...args) {
      const list = [...(handlers.get(evt) ?? [])];
      handlers.set(evt, list.filter(h => !h.once));
      list.forEach(h => h.fn(...args));
    },
    count: evt => (handlers.get(evt) ?? []).length,
  };
}

function makeScene(extra = {}) {
  return {
    characters: new Map(),
    mapPlugins: {
      npc:     { addToScene: jest.fn() },
      pokemon: { addToScene: jest.fn() },
    },
    textures: { exists: jest.fn(() => true) },
    load:     makeEmitter(),
    events:   makeEmitter(),
    time:     { now: 1234 },
    ...extra,
  };
}

function makeRunner(scene, anchors = {}) {
  return {
    _scene:         scene,
    _step:          jest.fn(),
    _resolveAnchor: jest.fn(name => anchors[name] ?? null),
  };
}

let warnSpy;
beforeEach(() => {
  jest.clearAllMocks();
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
  jest.useRealTimers();
});

// ─── spawn_npc ────────────────────────────────────────────────────────────────

describe('spawn_npc', () => {
  test('steps without spawning when the npc plugin is missing', () => {
    const scene  = makeScene({ mapPlugins: {} });
    const runner = makeRunner(scene);
    spawn.spawn_npc(runner, { name: 'bob' });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('throws for reserved ids (player / playerMon)', () => {
    const runner = makeRunner(makeScene());
    expect(() => spawn.spawn_npc(runner, { name: 'player' })).toThrow(/reserved/);
    expect(runner._scene.mapPlugins.npc.addToScene).not.toHaveBeenCalled();
  });

  test('skips with a warning when a character with that exact id already exists', () => {
    const warn   = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const scene  = makeScene();
    scene.characters.set('bob', { config: { id: 'bob' } });
    const runner = makeRunner(scene);
    spawn.spawn_npc(runner, { name: 'bob', texture: 'npc01' });
    expect(scene.mapPlugins.npc.addToScene).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('already exists'));
    expect(runner._step).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('spawns at x/y with default facing and steps when the texture is loaded', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);
    spawn.spawn_npc(runner, { name: 'bob', texture: 'npc01', x: 3, y: 4 });
    expect(scene.mapPlugins.npc.addToScene).toHaveBeenCalledWith('bob', 'npc01', { x: 3, y: 4 }, { id: 'bob', 'facing-direction': 'down' });
    expect(scene.textures.exists).toHaveBeenCalledWith('npc01');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('defaults to 0,0, empty texture, and steps immediately', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);
    spawn.spawn_npc(runner, { name: 'bob', facing: 'left' });
    expect(scene.mapPlugins.npc.addToScene).toHaveBeenCalledWith('bob', '', { x: 0, y: 0 }, { id: 'bob', 'facing-direction': 'left' });
    expect(scene.textures.exists).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('spawns at an anchor, using the anchor facing over cmd.facing', () => {
    const scene  = makeScene();
    const anchor = { x: 9, y: 10, facingDir: 'up' };
    spawn.spawn_npc(makeRunner(scene, { door: anchor }), { name: 'bob', anchor: 'door', facing: 'left' });
    const [, , coords, config] = scene.mapPlugins.npc.addToScene.mock.calls[0];
    expect(coords).toBe(anchor);
    expect(config['facing-direction']).toBe('up');
  });

  test('attaches a normalized interact script', () => {
    const scene = makeScene();
    spawn.spawn_npc(makeRunner(scene), {
      name: 'bob',
      script: [{ type: 'class', propertytype: 'cmd-text', value: { text: 'hi' } }],
    });
    const config = scene.mapPlugins.npc.addToScene.mock.calls[0][3];
    expect(config.properties).toEqual([
      { name: 'script',            value: [{ cmd: 'text', text: 'hi' }] },
      { name: 'script-repeatable', value: true },
    ]);
  });

  test('a trigger block wins over script and defaults trigger to interact', () => {
    const scene = makeScene();
    spawn.spawn_npc(makeRunner(scene), {
      name: 'bob',
      script:  [{ cmd: 'text', text: 'ignored' }],
      trigger: { script: [{ cmd: 'text', text: 'hey' }] },
    });
    expect(scene.mapPlugins.npc.addToScene.mock.calls[0][3].properties).toEqual([
      { name: 'script',            value: [{ cmd: 'text', text: 'hey' }] },
      { name: 'script-trigger',    value: 'interact' },
      { name: 'script-repeatable', value: true },
    ]);
  });

  test('trigger.once makes the script run once per save (not repeatable)', () => {
    const scene = makeScene();
    spawn.spawn_npc(makeRunner(scene), {
      name: 'bob',
      trigger: { script: [{ cmd: 'wait' }], once: true },
    });
    expect(scene.mapPlugins.npc.addToScene.mock.calls[0][3].properties[2]).toEqual({ name: 'script-repeatable', value: false });
  });

  test('trigger block passes an explicit trigger type through', () => {
    const scene = makeScene();
    spawn.spawn_npc(makeRunner(scene), {
      name: 'bob',
      trigger: { script: [{ cmd: 'wait' }], trigger: 'touch' },
    });
    expect(scene.mapPlugins.npc.addToScene.mock.calls[0][3].properties[1]).toEqual({ name: 'script-trigger', value: 'touch' });
  });

  test('empty script arrays add no properties', () => {
    const scene = makeScene();
    spawn.spawn_npc(makeRunner(scene), { name: 'bob', script: [], trigger: { script: [] } });
    expect(scene.mapPlugins.npc.addToScene.mock.calls[0][3].properties).toBeUndefined();
  });

  describe('when the texture is still loading', () => {
    function setup() {
      const scene = makeScene();
      scene.textures.exists.mockReturnValue(false);
      const runner = makeRunner(scene);
      spawn.spawn_npc(runner, { name: 'bob', texture: 'npc99' });
      return { scene, runner };
    }

    test('waits for the spritesheet filecomplete event, then steps and detaches', () => {
      const { scene, runner } = setup();
      expect(runner._step).not.toHaveBeenCalled();
      scene.load.emit('filecomplete-spritesheet-npc99');
      expect(runner._step).toHaveBeenCalledTimes(1);
      expect(scene.load.count('loaderror')).toBe(0);
    });

    test('ignores load errors for other files', () => {
      const { scene, runner } = setup();
      scene.load.emit('loaderror', { key: 'other' });
      expect(runner._step).not.toHaveBeenCalled();
    });

    test('steps (with a warning) when its texture fails to load', () => {
      const { scene, runner } = setup();
      scene.load.emit('loaderror', { key: 'npc99' });
      expect(runner._step).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalled();
      expect(scene.load.count('filecomplete-spritesheet-npc99')).toBe(0);
    });
  });
});

// ─── remove_npc ───────────────────────────────────────────────────────────────

describe('remove_npc', () => {
  function makeGE({ known = true, moving = false, pos = { x: 2, y: 3 } } = {}) {
    const posFinished = makeSubject();
    const stopped     = makeSubject();
    return {
      posFinished,
      stopped,
      hasCharacter:    jest.fn(() => known),
      isMoving:        jest.fn(() => moving),
      getPosition:     jest.fn(() => pos),
      stopMovement:    jest.fn(),
      removeCharacter: jest.fn(),
      positionChangeFinished: () => posFinished,
      movementStopped:        () => stopped,
    };
  }

  function setup(geOpts) {
    const ge    = makeGE(geOpts);
    const npc   = { config: { id: 'bob' }, remove: jest.fn() };
    const scene = makeScene({
      gridEngine: ge,
      _unindexCharacter: jest.fn(),
      removeInteraction: jest.fn(),
      _charTileIndex: new Map([
        ['2,3', new Set(['bob'])],
        ['7,7', new Set(['bob', 'amy'])],
        ['1,1', new Set(['amy'])],
      ]),
    });
    scene.characters.set('bob', npc);
    return { ge, npc, scene, runner: makeRunner(scene) };
  }

  test('warns and steps when the npc does not exist', () => {
    const { runner } = setup();
    spawn.remove_npc(runner, { name: 'ghost' });
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('removes the npc, cleans gridEngine and scene indexes, then steps', () => {
    const { ge, npc, scene, runner } = setup();
    spawn.remove_npc(runner, { name: 'bob' });

    expect(npc.remove).toHaveBeenCalledTimes(1);
    expect(ge.stopMovement).toHaveBeenCalledWith('bob');
    expect(ge.removeCharacter).toHaveBeenCalledWith('bob');
    expect(scene._unindexCharacter).toHaveBeenCalledWith('bob');
    expect(scene.removeInteraction).toHaveBeenCalledWith('bob');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('scrubs the npc id from every tile index entry, dropping emptied sets', () => {
    const { scene, runner } = setup();
    spawn.remove_npc(runner, { name: 'bob' });
    const idx = scene._charTileIndex;
    expect(idx.has('2,3')).toBe(false);
    expect([...idx.get('7,7')]).toEqual(['amy']);
    expect([...idx.get('1,1')]).toEqual(['amy']);
  });

  test('skips gridEngine cleanup when gridEngine no longer knows the npc', () => {
    const { ge, npc, runner } = setup({ known: false });
    spawn.remove_npc(runner, { name: 'bob' });
    expect(npc.remove).toHaveBeenCalled();
    expect(ge.getPosition).not.toHaveBeenCalled();
    expect(ge.removeCharacter).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('survives gridEngine methods throwing during cleanup', () => {
    const { ge, runner } = setup();
    ge.getPosition.mockImplementation(() => { throw new Error('unknown'); });
    ge.stopMovement.mockImplementation(() => { throw new Error('unknown'); });
    ge.removeCharacter.mockImplementation(() => { throw new Error('unknown'); });
    expect(() => spawn.remove_npc(runner, { name: 'bob' })).not.toThrow();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('works on a scene without gridEngine or tile index', () => {
    const npc    = { config: { id: 'bob' }, remove: jest.fn() };
    const scene  = makeScene();
    scene.characters.set('bob', npc);
    const runner = makeRunner(scene);
    spawn.remove_npc(runner, { name: 'bob' });
    expect(npc.remove).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  describe('while the npc is mid-step', () => {
    test('waits for the step to finish before removing', () => {
      const { ge, npc, runner } = setup({ moving: true });
      spawn.remove_npc(runner, { name: 'bob' });
      expect(npc.remove).not.toHaveBeenCalled();

      ge.posFinished.next({ charId: 'amy' });
      expect(npc.remove).not.toHaveBeenCalled();

      ge.posFinished.next({ charId: 'bob' });
      ge.stopped.next({ charId: 'bob' });
      expect(npc.remove).toHaveBeenCalledTimes(1);
      expect(runner._step).toHaveBeenCalledTimes(1);
      expect(ge.posFinished.size).toBe(0);
      expect(ge.stopped.size).toBe(0);
    });

    test('removes on movementStopped too', () => {
      const { ge, npc, runner } = setup({ moving: true });
      spawn.remove_npc(runner, { name: 'bob' });
      ge.stopped.next({ charId: 'bob' });
      expect(npc.remove).toHaveBeenCalledTimes(1);
    });

    test('falls back to a 1s timeout if no event fires', () => {
      jest.useFakeTimers();
      const { npc, runner } = setup({ moving: true });
      spawn.remove_npc(runner, { name: 'bob' });
      jest.advanceTimersByTime(999);
      expect(npc.remove).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(npc.remove).toHaveBeenCalledTimes(1);
      expect(runner._step).toHaveBeenCalledTimes(1);
    });

    test('the timeout is cleared once an event has fired', () => {
      jest.useFakeTimers();
      const { ge, npc, runner } = setup({ moving: true });
      spawn.remove_npc(runner, { name: 'bob' });
      ge.posFinished.next({ charId: 'bob' });
      jest.advanceTimersByTime(2000);
      expect(npc.remove).toHaveBeenCalledTimes(1);
      expect(runner._step).toHaveBeenCalledTimes(1);
    });
  });
});

// ─── spawn_pkmn ───────────────────────────────────────────────────────────────

describe('spawn_pkmn', () => {
  test('steps without spawning when the pokemon plugin is missing', () => {
    const runner = makeRunner(makeScene({ mapPlugins: {} }));
    spawn.spawn_pkmn(runner, { name: 'mew' });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('throws for reserved ids', () => {
    const runner = makeRunner(makeScene());
    expect(() => spawn.spawn_pkmn(runner, { name: 'playerMon' })).toThrow(/reserved/);
  });

  test('spawns a static, non-colliding pokemon with defaults', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);
    spawn.spawn_pkmn(runner, { name: 'mew', texture: '151', x: 5, y: 6 });
    expect(scene.mapPlugins.pokemon.addToScene).toHaveBeenCalledWith('mew', '151', { x: 5, y: 6 }, {
      id: 'mew',
      collides: false,
      move: false,
      spin: false,
      shiny: false,
      'facing-direction': 'down',
    });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('passes shiny, anchor position and anchor facing through', () => {
    const scene  = makeScene();
    const anchor = { x: 1, y: 2, facingDir: 'right' };
    spawn.spawn_pkmn(makeRunner(scene, { a: anchor }), { name: 'mew', anchor: 'a', shiny: true, facing: 'up' });
    const [, texture, coords, config] = scene.mapPlugins.pokemon.addToScene.mock.calls[0];
    expect(texture).toBe('');
    expect(coords).toBe(anchor);
    expect(config.shiny).toBe(true);
    expect(config['facing-direction']).toBe('right');
  });

  test('attaches trigger or plain scripts like spawn_npc', () => {
    const scene = makeScene();
    spawn.spawn_pkmn(makeRunner(scene), { name: 'a', trigger: { script: [{ cmd: 'wait' }], trigger: 'touch' } });
    spawn.spawn_pkmn(makeRunner(scene), { name: 'b', script: [{ cmd: 'wait' }] });
    const [first, second] = scene.mapPlugins.pokemon.addToScene.mock.calls.map(c => c[3].properties);
    expect(first).toEqual([
      { name: 'script', value: [{ cmd: 'wait' }] },
      { name: 'script-trigger', value: 'touch' },
    ]);
    expect(second).toEqual([{ name: 'script', value: [{ cmd: 'wait' }] }]);
  });
});

// ─── flock ────────────────────────────────────────────────────────────────────

describe('flock', () => {
  function run(cmd, anchors) {
    const scene  = makeScene();
    const runner = makeRunner(scene, anchors);
    spawn.flock(runner, cmd);
    const instance = Flock.mock.instances[0];
    return { scene, runner, instance };
  }

  /** Grid coords of every bird, as "row,col" strings. */
  function birds(grid) {
    const out = [];
    grid.forEach((row, r) => row.forEach((v, c) => { if (v) out.push(`${r},${c}`); }));
    return out;
  }

  test('defaults: 5 pidgeys flying right in a V, leader on the origin tile', () => {
    const { runner, instance } = run({ x: 10, y: 20 });
    const [, name, pokeId, x, y, direction, grid] = Flock.mock.calls[0];

    expect(name).toBe('flock_pidgey_1234');
    expect(pokeId).toBe('016');
    expect(direction).toBe('RIGHT');
    expect(birds(grid)).toHaveLength(5);
    // Flying right: leader is the rightmost column, middle row.
    expect(grid).toEqual([
      [true,  false, false],
      [false, true,  false],
      [false, false, true],
      [false, true,  false],
      [true,  false, false],
    ]);
    // Leader at grid (row 2, col 2) is shifted onto the origin tile.
    expect(x + 2).toBe(10);
    expect(y + 2).toBe(20);
    expect(instance).toBeDefined();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['left',  'LEFT',  { row: 1, col: 0 }],
    ['up',    'UP',    { row: 0, col: 1 }],
    ['down',  'DOWN',  { row: 1, col: 1 }],
  ])('flying %s puts the leader at the front of the V', (dir, constant, leader) => {
    run({ x: 10, y: 10, direction: dir, count: 3 });
    const [, , , x, y, direction, grid] = Flock.mock.calls[0];
    expect(direction).toBe(constant);
    expect(birds(grid)).toHaveLength(3);
    expect(grid[leader.row][leader.col]).toBe(true);
    expect({ x, y }).toEqual({ x: 10 - leader.col, y: 10 - leader.row });
  });

  test('count of 1 is a single bird; count below 1 clamps to 1', () => {
    run({ x: 0, y: 0, count: 0 });
    expect(Flock.mock.calls[0][6]).toEqual([[true]]);
  });

  test('uses anchor position and anchor facing as direction; explicit direction wins', () => {
    run({ anchor: 'sky', species: 'Zubat', name: 'bats' }, { sky: { x: 4, y: 4, facingDir: 'up' } });
    expect(Flock.mock.calls[0][1]).toBe('bats');
    expect(Flock.mock.calls[0][2]).toBe('041');
    expect(Flock.mock.calls[0][5]).toBe('UP');

    Flock.mockClear();
    run({ anchor: 'sky', direction: 'LEFT' }, { sky: { x: 4, y: 4, facingDir: 'up' } });
    expect(Flock.mock.calls[0][5]).toBe('LEFT');
  });

  test('warns and steps for an unknown direction', () => {
    const { runner } = run({ x: 0, y: 0, direction: 'sideways' });
    expect(Flock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('warns and steps when the origin cannot be resolved', () => {
    const { runner } = run({ anchor: 'missing' });
    expect(Flock).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('warns and steps for an unknown species', () => {
    const { runner } = run({ x: 0, y: 0, species: 'Missingno' });
    expect(Flock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('missingno'));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('drives the flock from scene update and destroys it once inactive', () => {
    const { scene, instance } = run({ x: 0, y: 0 });
    scene.events.emit('update', 100, 16);
    expect(instance.update).toHaveBeenCalledWith(100, 16);
    expect(instance.destroy).not.toHaveBeenCalled();

    instance.active = false;
    scene.events.emit('update', 116, 16);
    expect(instance.destroy).toHaveBeenCalledWith(true);
    expect(scene.events.count('update')).toBe(0);

    scene.events.emit('update', 132, 16);
    expect(instance.update).toHaveBeenCalledTimes(2);
  });

  test('detaches the update hook on scene shutdown', () => {
    const { scene, instance } = run({ x: 0, y: 0 });
    scene.events.emit('shutdown');
    scene.events.emit('update', 1, 1);
    expect(instance.update).not.toHaveBeenCalled();
    expect(scene.events.count('update')).toBe(0);
  });
});
