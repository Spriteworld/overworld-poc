// ScriptRunner core: queue, run/onDone, branching, child runners, events and
// the helper methods command handlers call (runner._walkPath, _resolveAnchor…).
//
// The real command modules are replaced with empty handler sets so this file
// tests the runner itself. control.js (parallel / call_script) stays real
// because it is the runner's own child-runner mechanism. A small harness of
// test commands is injected through the input.js mock slot.

jest.mock('./commands/dialogue.js',  () => ({ __esModule: true, default: {} }));
jest.mock('./commands/items.js',     () => ({ __esModule: true, default: {} }));
jest.mock('./commands/flags.js',     () => ({ __esModule: true, default: {} }));
jest.mock('./commands/pokemon.js',   () => ({ __esModule: true, default: {} }));
jest.mock('./commands/movement.js',  () => ({ __esModule: true, default: {} }));
jest.mock('./commands/spawn.js',     () => ({ __esModule: true, default: {} }));
jest.mock('./commands/variables.js', () => ({ __esModule: true, default: {} }));
jest.mock('./commands/camera.js',    () => ({ __esModule: true, default: {} }));
jest.mock('./commands/audio.js',     () => ({ __esModule: true, default: {} }));
jest.mock('./commands/character.js', () => ({ __esModule: true, default: {} }));
jest.mock('./commands/battle.js',    () => ({ __esModule: true, default: {} }));
jest.mock('./commands/darkness.js',  () => ({ __esModule: true, default: {} }));
jest.mock('./commands/placeable.js', () => ({ __esModule: true, default: {} }));
jest.mock('./commands/shop.js',      () => ({ __esModule: true, default: {} }));

jest.mock('./commands/input.js', () => {
  // `log` records and continues; `pause` records and waits for the test to
  // call the stored resume function; `boom` throws; `branch` prepends cmds.
  const mockHarness = { log: [], resume: [] };
  return {
    __esModule: true,
    mockHarness,
    default: {
      log(runner, cmd)    { mockHarness.log.push(cmd.id); runner._step(); },
      pause(runner, cmd)  { mockHarness.log.push(cmd.id); mockHarness.resume.push(() => runner._step()); },
      boom()              { throw new Error('boom'); },
      branch(runner, cmd) { runner._branch(cmd.cmds ?? []); },
      owner(runner)       { mockHarness.log.push(runner._owner); runner._step(); },
      walk(runner, cmd) {
        runner._walkPath(cmd.id, runner._scene.characters.get(cmd.id), [...cmd.steps], cmd.anchor);
      },
      warp(runner, cmd)   { runner._startScene(cmd.map, { from: 'test' }); },
    },
  };
});

import Phaser from 'phaser';
import ScriptRunner from './index.js';
import { mockHarness } from './commands/input.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const log   = (id) => ({ cmd: 'log', id });
const pause = (id) => ({ cmd: 'pause', id });

function makeInspectorText() {
  return {
    setScrollFactor: jest.fn().mockReturnThis(),
    setDepth:        jest.fn().mockReturnThis(),
    setText:         jest.fn(),
    destroy:         jest.fn(),
  };
}

function makeScene({ debug = false, ...overrides } = {}) {
  return {
    game: {
      events: new Phaser.Events.EventEmitter(),
      config: { debug: { console: { scriptRunner: debug } } },
    },
    add:   { text: jest.fn(() => makeInspectorText()) },
    scene: { start: jest.fn() },
    characters: new Map(),
    getPropertyFromTile: jest.fn(),
    ...overrides,
  };
}

/** Minimal RxJS-like subject for GridEngine observables. */
function makeSubject() {
  const subs = new Set();
  return {
    subscribe(fn) {
      const sub = { fn };
      subs.add(sub);
      return { unsubscribe: jest.fn(() => subs.delete(sub)) };
    },
    next(value) { [...subs].forEach(s => s.fn(value)); },
    get observers() { return subs.size; },
  };
}

function makeGridEngine(positions = {}) {
  const positionChangeFinished = makeSubject();
  const movementStopped        = makeSubject();
  return {
    positions,
    hasCharacter: jest.fn(id => id in positions),
    getPosition:  jest.fn(id => positions[id] ?? null),
    positionChangeFinished: () => positionChangeFinished,
    movementStopped:        () => movementStopped,
    pcf: positionChangeFinished,
    stopped: movementStopped,
  };
}

/** Record the order of start/end events on a scene. */
function trackLifecycle(scene) {
  const events = [];
  scene.game.events.on('script-runner-start', () => events.push('start'));
  scene.game.events.on('script-runner-end',   () => events.push('end'));
  return events;
}

// ─── Setup ────────────────────────────────────────────────────────────────────

let warnSpy, errorSpy, logSpy;

beforeEach(() => {
  mockHarness.log.length = 0;
  mockHarness.resume.length = 0;
  warnSpy  = jest.spyOn(console, 'warn').mockImplementation(() => {});
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  logSpy   = jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

// ─── Construction ─────────────────────────────────────────────────────────────

describe('constructor', () => {
  test('normalizes Tiled class commands into the queue', () => {
    const scene = makeScene();
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ type: 'class', propertytype: 'cmd-log', value: { id: 'tiled' } }]).run(onDone);
    expect(mockHarness.log).toEqual(['tiled']);
    expect(onDone).toHaveBeenCalled();
  });

  test('creates scene.mapVars when missing and keeps existing ones', () => {
    const fresh = makeScene();
    new ScriptRunner(fresh, []);
    expect(fresh.mapVars).toEqual({});

    const vars = { a: 1 };
    const existing = makeScene({ mapVars: vars });
    new ScriptRunner(existing, []);
    expect(existing.mapVars).toBe(vars);
  });

  test('exposes normalize and validate as statics', () => {
    expect(ScriptRunner.normalize([{ type: 'class', propertytype: 'cmd-wait', value: {} }])).toEqual([{ cmd: 'wait' }]);
    expect(ScriptRunner.validate([{ cmd: 'nope' }])).toEqual(['root[0]: unknown command "nope"']);
  });

  test('records the owner for commands that need it, defaulting to null', () => {
    new ScriptRunner(makeScene(), [{ cmd: 'owner' }], { owner: 'Oak' }).run();
    new ScriptRunner(makeScene(), [{ cmd: 'owner' }]).run();
    expect(mockHarness.log).toEqual(['Oak', null]);
  });
});

// ─── Lifecycle ────────────────────────────────────────────────────────────────

describe('run lifecycle', () => {
  test('runs commands in order, then emits start/end around them and calls onDone', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    const onDone = jest.fn(() => events.push('done'));
    new ScriptRunner(scene, [log(1), log(2), log(3)]).run(onDone);
    expect(mockHarness.log).toEqual([1, 2, 3]);
    expect(events).toEqual(['start', 'end', 'done']);
  });

  test('an empty script starts and ends immediately', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    const onDone = jest.fn();
    new ScriptRunner(scene, []).run(onDone);
    expect(events).toEqual(['start', 'end']);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('run() without a callback still completes', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    expect(() => new ScriptRunner(scene, [log(1)]).run()).not.toThrow();
    expect(events).toEqual(['start', 'end']);
  });

  test('claims scene._activeScriptRunner while running and releases it at the end', () => {
    const scene  = makeScene();
    const runner = new ScriptRunner(scene, [pause('p')]);
    runner.run();
    expect(scene._activeScriptRunner).toBe(runner);
    mockHarness.resume[0]();
    expect(scene).not.toHaveProperty('_activeScriptRunner');
  });

  test('is in scene._scriptRunners while running, alongside an overlapping script', () => {
    const scene = makeScene();
    const a = new ScriptRunner(scene, [pause('a')]);
    const b = new ScriptRunner(scene, [pause('b')]);
    a.run();
    b.run();
    expect([...scene._scriptRunners]).toEqual([a, b]);

    mockHarness.resume[1]();            // b ends first: a is still running
    expect([...scene._scriptRunners]).toEqual([a]);
    mockHarness.resume[0]();
    expect(scene._scriptRunners.size).toBe(0);
  });

  test('a parallel child is not a running script of its own', () => {
    const scene = makeScene();
    new ScriptRunner(scene, [pause('p')], { child: true }).run();
    expect(scene._scriptRunners?.size ?? 0).toBe(0);
  });

  test('a runner left over from an earlier map visit does not touch the new set', () => {
    const scene = makeScene();
    new ScriptRunner(scene, [pause('old')]).run();
    scene._scriptRunners = new Set();   // GameMap.loadMap() on the next visit
    const current = new ScriptRunner(scene, [pause('new')]);
    current.run();

    mockHarness.resume[0]();            // the stale runner finally ends
    expect([...scene._scriptRunners]).toEqual([current]);
  });

  test('an async command holds the queue until it calls _step', () => {
    const scene  = makeScene();
    const onDone = jest.fn();
    new ScriptRunner(scene, [log(1), pause(2), log(3)]).run(onDone);
    expect(mockHarness.log).toEqual([1, 2]);
    expect(onDone).not.toHaveBeenCalled();

    mockHarness.resume[0]();
    expect(mockHarness.log).toEqual([1, 2, 3]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('unknown commands are warned about and skipped', () => {
    const onDone = jest.fn();
    new ScriptRunner(makeScene(), [log(1), { cmd: 'no_such_cmd' }, log(2)]).run(onDone);
    expect(mockHarness.log).toEqual([1, 2]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Unknown command "no_such_cmd"'), expect.anything());
    expect(onDone).toHaveBeenCalled();
  });

  test('treats Object.prototype names such as "toString" as unknown commands', () => {
    const onDone = jest.fn();
    new ScriptRunner(makeScene(), [log(1), { cmd: 'toString' }, { cmd: 'constructor' }, log(2)]).run(onDone);
    expect(mockHarness.log).toEqual([1, 2]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Unknown command "toString"'), expect.anything());
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Unknown command "constructor"'), expect.anything());
    expect(onDone).toHaveBeenCalled();
  });
});

// ─── Errors ───────────────────────────────────────────────────────────────────

describe('handler errors abort the run', () => {
  test('drops the rest of the queue, logs, emits end and calls onDone', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    const onDone = jest.fn();
    new ScriptRunner(scene, [log(1), { cmd: 'boom' }, log(2)]).run(onDone);

    expect(mockHarness.log).toEqual([1]);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('"boom" threw'), expect.any(Error));
    expect(events).toEqual(['start', 'end']);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(scene).not.toHaveProperty('_activeScriptRunner');
    expect(scene._scriptRunners.size).toBe(0);
  });

  test('does not clear another runner that has since claimed the scene', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    new ScriptRunner(scene, [pause('p'), { cmd: 'boom' }]).run();
    const other = { name: 'other runner' };
    scene._activeScriptRunner = other;
    mockHarness.resume[0]();
    expect(scene._activeScriptRunner).toBe(other);
    expect(events).toEqual(['start', 'end']);
  });
});

// ─── Branching ────────────────────────────────────────────────────────────────

describe('branching', () => {
  test('_branch runs the branch commands before the remaining queue', () => {
    new ScriptRunner(makeScene(), [
      log('a'),
      { cmd: 'branch', cmds: [log('b1'), log('b2')] },
      log('c'),
    ]).run();
    expect(mockHarness.log).toEqual(['a', 'b1', 'b2', 'c']);
  });

  test('branches can nest', () => {
    new ScriptRunner(makeScene(), [
      { cmd: 'branch', cmds: [log(1), { cmd: 'branch', cmds: [log(2)] }, log(3)] },
      log(4),
    ]).run();
    expect(mockHarness.log).toEqual([1, 2, 3, 4]);
  });

  test('an empty branch just continues', () => {
    const onDone = jest.fn();
    new ScriptRunner(makeScene(), [{ cmd: 'branch' }, log('next')]).run(onDone);
    expect(mockHarness.log).toEqual(['next']);
    expect(onDone).toHaveBeenCalled();
  });
});

// ─── Child runners / parallel ─────────────────────────────────────────────────

describe('child runners', () => {
  test('a child runner neither emits start/end nor claims the scene', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    const onDone = jest.fn();
    new ScriptRunner(scene, [pause('c')], { child: true }).run(onDone);
    expect(scene).not.toHaveProperty('_activeScriptRunner');
    mockHarness.resume[0]();
    expect(events).toEqual([]);
    expect(onDone).toHaveBeenCalled();
  });

  test('a throwing child aborts without emitting script-runner-end', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ cmd: 'boom' }, log('never')], { child: true }).run(onDone);
    expect(events).toEqual([]);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mockHarness.log).toEqual([]);
  });
});

describe('parallel (via control.js)', () => {
  test('starts every branch at once and resumes after the last finishes', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    const onDone = jest.fn();
    new ScriptRunner(scene, [
      { cmd: 'parallel', branches: [[pause('a1'), log('a2')], [pause('b1')], [log('c1')]] },
      log('after'),
    ]).run(onDone);

    expect(mockHarness.log).toEqual(['a1', 'b1', 'c1']);
    mockHarness.resume[1](); // finish branch b
    expect(mockHarness.log).not.toContain('after');
    mockHarness.resume[0](); // finish branch a
    expect(mockHarness.log).toEqual(['a1', 'b1', 'c1', 'a2', 'after']);
    expect(events).toEqual(['start', 'end']);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('accepts Tiled branch wrappers', () => {
    new ScriptRunner(makeScene(), [{
      cmd: 'parallel',
      branches: [{ type: 'class', propertytype: 'branch', value: { commands: [log('x')] } }],
    }, log('y')]).run();
    expect(mockHarness.log).toEqual(['x', 'y']);
  });

  test('with no branches it simply continues', () => {
    new ScriptRunner(makeScene(), [{ cmd: 'parallel', branches: [] }, log('next')]).run();
    new ScriptRunner(makeScene(), [{ cmd: 'parallel' }, log('next2')]).run();
    expect(mockHarness.log).toEqual(['next', 'next2']);
  });

  test('branches inherit the parent owner and do not touch the scene claim', () => {
    const scene  = makeScene();
    const runner = new ScriptRunner(scene, [{ cmd: 'parallel', branches: [[{ cmd: 'owner' }, pause('p')]] }], { owner: 'Brock' });
    runner.run();
    expect(mockHarness.log).toEqual(['Brock', 'p']);
    expect(scene._activeScriptRunner).toBe(runner);
  });

  test('a branch that throws still counts as finished so the parent continues', () => {
    const scene  = makeScene();
    const events = trackLifecycle(scene);
    new ScriptRunner(scene, [
      { cmd: 'parallel', branches: [[{ cmd: 'boom' }], [log('ok')]] },
      log('after'),
    ]).run();
    expect(mockHarness.log).toEqual(['ok', 'after']);
    expect(events).toEqual(['start', 'end']);
  });

  test('parallel blocks can nest', () => {
    new ScriptRunner(makeScene(), [{
      cmd: 'parallel',
      branches: [[{ cmd: 'parallel', branches: [[log('inner1')], [log('inner2')]] }, log('outer')]],
    }, log('end')]).run();
    expect(mockHarness.log).toEqual(['inner1', 'inner2', 'outer', 'end']);
  });
});

// ─── call_script (template lookup through the runner) ────────────────────────

describe('call_script with _resolveTemplate', () => {
  function sceneWithTemplates(templates) {
    const objects = Object.keys(templates).map(name => ({ name, script: templates[name] }));
    return makeScene({
      config: { tilemap: { getObjectLayer: jest.fn(n => (n === 'scripts' ? { objects } : null)) } },
      getPropertyFromTile: jest.fn((obj, prop) => (prop === 'script' ? obj.script : undefined)),
    });
  }

  test('inlines the named template before the rest of the script', () => {
    const scene = sceneWithTemplates({ Greet: JSON.stringify([log('t1'), log('t2')]) });
    new ScriptRunner(scene, [{ cmd: 'call_script', script: 'Greet' }, log('after')]).run();
    expect(mockHarness.log).toEqual(['t1', 't2', 'after']);
  });

  test('can call the same array template repeatedly without consuming it', () => {
    const template = [{ cmd: 'branch', cmds: [log('inner')] }];
    const scene = sceneWithTemplates({ Again: template });
    new ScriptRunner(scene, [
      { cmd: 'call_script', script: 'Again' },
      { cmd: 'call_script', script: 'Again' },
    ]).run();
    expect(mockHarness.log).toEqual(['inner', 'inner']);
    expect(template[0].cmds).toHaveLength(1);
  });

  test('writes args into mapVars before running the template', () => {
    const scene = sceneWithTemplates({ T: [log('t')] });
    new ScriptRunner(scene, [{ cmd: 'call_script', script: 'T', args: '{"who":"Misty","n":2}' }]).run();
    expect(scene.mapVars).toEqual({ who: 'Misty', n: 2 });
  });
});

// ─── Debug mode ───────────────────────────────────────────────────────────────

describe('debug mode', () => {
  test('logs validation warnings for the top-level runner', () => {
    new ScriptRunner(makeScene({ debug: true }), [{ cmd: 'log', id: 1 }]).run();
    expect(warnSpy).toHaveBeenCalledWith('[ScriptRunner] Validation warnings:', ['root[0]: unknown command "log"']);
  });

  test('does not validate when debug is off', () => {
    new ScriptRunner(makeScene(), [log(1)]).run();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  test('shows an on-screen inspector label that tracks the current command', () => {
    const scene = makeScene({ debug: true });
    new ScriptRunner(scene, [log(1), pause(2)]).run();
    expect(scene.add.text).toHaveBeenCalledTimes(1);
    expect(scene.add.text.mock.calls[0][2]).toBe('[Script] log  (1 remaining)');

    const label = scene.add.text.mock.results[0].value;
    expect(label.setText).toHaveBeenCalledWith('[Script] pause  (0 remaining)');
    mockHarness.resume[0]();
    expect(label.destroy).toHaveBeenCalled();
  });

  test('the inspector label is destroyed on abort too', () => {
    const scene = makeScene({ debug: true });
    new ScriptRunner(scene, [{ cmd: 'boom' }]).run();
    expect(scene.add.text.mock.results[0].value.destroy).toHaveBeenCalled();
  });

  test('child runners do not draw an inspector label', () => {
    const scene = makeScene({ debug: true });
    new ScriptRunner(scene, [log(1)], { child: true }).run();
    expect(scene.add.text).not.toHaveBeenCalled();
  });
});

// ─── _startScene ──────────────────────────────────────────────────────────────

describe('_startScene', () => {
  test('forwards the remaining queue as _pendingScript with the expected map', () => {
    const scene  = makeScene();
    const onDone = jest.fn();
    new ScriptRunner(scene, [log(1), { cmd: 'warp', map: 'Route1' }, log(2), log(3)]).run(onDone);

    expect(scene.scene.start).toHaveBeenCalledWith('Route1', {
      from: 'test',
      _pendingScript: { queue: [log(2), log(3)], expectedMap: 'Route1' },
    });
    expect(mockHarness.log).toEqual([1]);
    expect(onDone).not.toHaveBeenCalled();
  });

  test('omits _pendingScript when nothing is left to run', () => {
    const scene = makeScene();
    new ScriptRunner(scene, [{ cmd: 'warp', map: 'Route2' }]).run();
    expect(scene.scene.start).toHaveBeenCalledWith('Route2', { from: 'test' });
  });
});

// ─── Direction / anchor / template helpers ────────────────────────────────────

describe('_dirToDelta', () => {
  const runner = new ScriptRunner({ game: { events: new Phaser.Events.EventEmitter() } }, []);

  test.each([
    ['up',    { dx:  0, dy: -1 }],
    ['down',  { dx:  0, dy:  1 }],
    ['left',  { dx: -1, dy:  0 }],
    ['right', { dx:  1, dy:  0 }],
    ['UP',    { dx:  0, dy: -1 }],
    ['sideways', { dx: 0, dy: 0 }],
    [undefined,  { dx: 0, dy: 0 }],
  ])('%s → %o', (dir, delta) => {
    expect(runner._dirToDelta(dir)).toEqual(delta);
  });
});

describe('_resolveAnchor', () => {
  function sceneWithAnchors(objects, facing = {}) {
    return makeScene({
      config: { tilemap: { filterObjects: jest.fn((layer, fn) => (layer === 'interactions' ? objects.filter(fn) : [])) } },
      getPropertyFromTile: jest.fn((obj, prop) => (prop === 'facing-direction' ? facing[obj.name] : undefined)),
    });
  }

  test('converts pixel coordinates to tiles and reads facing-direction', () => {
    const runner = new ScriptRunner(sceneWithAnchors([{ name: 'Door', x: 70, y: 100 }], { Door: 'up' }), []);
    expect(runner._resolveAnchor('Door')).toEqual({ x: 2, y: 3, facingDir: 'up' });
  });

  test('facingDir defaults to null', () => {
    const runner = new ScriptRunner(sceneWithAnchors([{ name: 'Spot', x: 0, y: 32 }]), []);
    expect(runner._resolveAnchor('Spot')).toEqual({ x: 0, y: 1, facingDir: null });
  });

  test('returns null and warns when the anchor is missing', () => {
    const runner = new ScriptRunner(sceneWithAnchors([]), []);
    expect(runner._resolveAnchor('Nowhere')).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('anchor "Nowhere" not found'));
  });

  test('returns null when the scene has no tilemap', () => {
    expect(new ScriptRunner(makeScene(), [])._resolveAnchor('X')).toBeNull();
  });
});

describe('_resolveTemplate', () => {
  function sceneWithScripts(objects, layer = true) {
    return makeScene({
      config: { tilemap: { getObjectLayer: jest.fn(() => (layer ? { objects } : null)) } },
      getPropertyFromTile: jest.fn(obj => obj.script),
    });
  }

  test('returns an array script as-is', () => {
    const script = [log(1)];
    expect(new ScriptRunner(sceneWithScripts([{ name: 'A', script }]), [])._resolveTemplate('A')).toBe(script);
  });

  test('parses a JSON string script', () => {
    const runner = new ScriptRunner(sceneWithScripts([{ name: 'A', script: '[{"cmd":"wait"}]' }]), []);
    expect(runner._resolveTemplate('A')).toEqual([{ cmd: 'wait' }]);
  });

  test.each([
    ['invalid JSON',        { name: 'A', script: '[not json' }],
    ['no script property',  { name: 'A' }],
    ['a non-string object', { name: 'A', script: { cmd: 'wait' } }],
  ])('returns null for %s', (_label, obj) => {
    expect(new ScriptRunner(sceneWithScripts([obj]), [])._resolveTemplate('A')).toBeNull();
  });

  test('returns null and warns when the template is not on the layer', () => {
    expect(new ScriptRunner(sceneWithScripts([]), [])._resolveTemplate('Missing')).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('template "Missing" not found'));
  });

  test('returns null without a scripts layer or tilemap', () => {
    expect(new ScriptRunner(sceneWithScripts([], false), [])._resolveTemplate('A')).toBeNull();
    expect(new ScriptRunner(makeScene(), [])._resolveTemplate('A')).toBeNull();
  });
});

describe('_resolveKnockbackDirection', () => {
  function runnerAt(positions) {
    return new ScriptRunner(makeScene({ gridEngine: makeGridEngine(positions) }), []);
  }

  test.each([
    ['up',    { dx: 0, dy: -1 }],
    ['down',  { dx: 0, dy: 1 }],
    ['left',  { dx: -1, dy: 0 }],
    ['right', { dx: 1, dy: 0 }],
  ])('explicit "%s" maps straight to a unit vector', (dir, delta) => {
    expect(runnerAt({})._resolveKnockbackDirection(dir, 'npc')).toEqual(delta);
  });

  test('away_from_player pushes along the dominant horizontal axis', () => {
    const r = runnerAt({ player: { x: 5, y: 5 }, npc: { x: 3, y: 4 } });
    expect(r._resolveKnockbackDirection('away_from_player', 'npc')).toEqual({ dx: -1, dy: 0 });
  });

  test('away_from_player pushes along the dominant vertical axis', () => {
    const r = runnerAt({ player: { x: 5, y: 5 }, npc: { x: 5, y: 8 } });
    expect(r._resolveKnockbackDirection('away_from_player', 'npc')).toEqual({ dx: 0, dy: 1 });
    const r2 = runnerAt({ player: { x: 5, y: 5 }, npc: { x: 5, y: 2 } });
    expect(r2._resolveKnockbackDirection('away_from_player', 'npc')).toEqual({ dx: 0, dy: -1 });
  });

  test('ties prefer the horizontal axis', () => {
    const r = runnerAt({ player: { x: 0, y: 0 }, npc: { x: 2, y: 2 } });
    expect(r._resolveKnockbackDirection('away_from_player', 'npc')).toEqual({ dx: 1, dy: 0 });
  });

  test('other directions push away from the given source', () => {
    const r = runnerAt({ player: { x: 0, y: 0 }, boulder: { x: 9, y: 4 }, npc: { x: 6, y: 4 } });
    expect(r._resolveKnockbackDirection('away', 'npc', 'boulder')).toEqual({ dx: -1, dy: 0 });
  });

  test.each([
    ['up',    { dx: 0, dy: 1 }],
    ['down',  { dx: 0, dy: -1 }],
    ['left',  { dx: 1, dy: 0 }],
    ['right', { dx: -1, dy: 0 }],
  ])('pushing the player away from itself sends it back opposite its facing (%s)', (facing, delta) => {
    const ge = { ...makeGridEngine({ player: { x: 5, y: 5 } }), getFacingDirection: jest.fn(() => facing) };
    const r  = new ScriptRunner(makeScene({ gridEngine: ge }), []);
    expect(r._resolveKnockbackDirection('away_from_player', 'player')).toEqual(delta);
  });

  test('a self-knockback with no known facing does not move', () => {
    expect(runnerAt({ player: { x: 5, y: 5 } })._resolveKnockbackDirection('away_from_player', 'player')).toEqual({ dx: 0, dy: 0 });
  });

  test('returns a zero vector when a position is unknown', () => {
    expect(runnerAt({ player: { x: 0, y: 0 } })._resolveKnockbackDirection('away', 'ghost')).toEqual({ dx: 0, dy: 0 });
    expect(new ScriptRunner(makeScene(), [])._resolveKnockbackDirection('away', 'npc')).toEqual({ dx: 0, dy: 0 });
  });
});

// ─── _walkPath ────────────────────────────────────────────────────────────────

describe('_walkPath', () => {
  function setup({ positions = { hiker: { x: 2, y: 2 } }, ge = true } = {}) {
    const gridEngine = ge ? makeGridEngine(positions) : undefined;
    const char = { move: jest.fn(), look: jest.fn() };
    const scene = makeScene({ gridEngine });
    scene.characters.set('hiker', char);
    return { scene, gridEngine, char };
  }

  /** Simulate GridEngine finishing a step for `charId` onto `tile`. */
  function arrive(gridEngine, charId, tile) {
    gridEngine.positions[charId] = tile;
    gridEngine.pcf.next({ charId, enterTile: tile });
  }

  test('walks one tile per step, waiting for each arrival', () => {
    const { scene, gridEngine, char } = setup();
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['right', 'down'] }, log('after')]).run(onDone);

    expect(char.move).toHaveBeenCalledTimes(1);
    expect(char.move).toHaveBeenLastCalledWith('right');

    arrive(gridEngine, 'hiker', { x: 3, y: 2 });
    expect(char.move).toHaveBeenLastCalledWith('down');
    expect(mockHarness.log).toEqual([]);

    arrive(gridEngine, 'hiker', { x: 3, y: 3 });
    expect(mockHarness.log).toEqual(['after']);
    expect(onDone).toHaveBeenCalled();
    expect(gridEngine.pcf.observers).toBe(0);
    expect(gridEngine.stopped.observers).toBe(0);
  });

  test('ignores arrivals of other characters and of non-destination tiles', () => {
    const { scene, gridEngine, char } = setup({ positions: { hiker: { x: 0, y: 0 }, other: { x: 5, y: 5 } } });
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['left', 'left'] }]).run();
    gridEngine.pcf.next({ charId: 'other', enterTile: { x: -1, y: 0 } });
    gridEngine.pcf.next({ charId: 'hiker', enterTile: { x: 7, y: 7 } });
    expect(char.move).toHaveBeenCalledTimes(1);
  });

  test('movementStopped for the walker also advances the path', () => {
    const { scene, gridEngine, char } = setup();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['up', 'up'] }]).run();
    gridEngine.stopped.next({ charId: 'someone-else' });
    expect(char.move).toHaveBeenCalledTimes(1);
    gridEngine.stopped.next({ charId: 'hiker' });
    expect(char.move).toHaveBeenCalledTimes(2);
  });

  test('faces the final anchor direction once the path is done', () => {
    const { scene, gridEngine, char } = setup();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['left'], anchor: { facingDir: 'down' } }]).run();
    expect(char.look).not.toHaveBeenCalled();
    arrive(gridEngine, 'hiker', { x: 1, y: 2 });
    expect(char.look).toHaveBeenCalledWith('down');
  });

  test('an empty path completes immediately (still applying the final facing)', () => {
    const { scene, char } = setup();
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: [], anchor: { facingDir: 'left' } }]).run(onDone);
    expect(char.look).toHaveBeenCalledWith('left');
    expect(char.move).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  test('skips the walk when the character is unknown to GridEngine', () => {
    const { scene, char } = setup({ positions: {} });
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['up'], anchor: { facingDir: 'up' } }]).run(onDone);
    expect(char.move).not.toHaveBeenCalled();
    expect(char.look).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  test('skips the walk when the scene has no GridEngine', () => {
    const { scene, char } = setup({ ge: false });
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['up'] }]).run(onDone);
    expect(char.move).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  test('a blocked step times out after 500 ms and abandons the rest of the path', () => {
    jest.useFakeTimers();
    const { scene, char } = setup();
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['up', 'up', 'up'] }]).run(onDone);

    jest.advanceTimersByTime(499);
    expect(onDone).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(char.move).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalled();
  });

  test('a timeout after the character did move carries on with the path', () => {
    jest.useFakeTimers();
    const { scene, gridEngine, char } = setup();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['up', 'up'] }]).run();
    gridEngine.positions.hiker = { x: 2, y: 1 }; // moved, but no event arrived
    jest.advanceTimersByTime(500);
    expect(char.move).toHaveBeenCalledTimes(2);
  });

  test('an arrival clears the safety timer', () => {
    jest.useFakeTimers();
    const { scene, gridEngine } = setup();
    const onDone = jest.fn();
    new ScriptRunner(scene, [{ cmd: 'walk', id: 'hiker', steps: ['down'] }]).run(onDone);
    arrive(gridEngine, 'hiker', { x: 2, y: 3 });
    expect(onDone).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1000);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
