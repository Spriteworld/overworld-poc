jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { state: { game: {} }, commit: jest.fn() },
}));
jest.mock('../../utilities/safeSetPosition.js', () => ({
  safeSetPosition: jest.fn(() => Promise.resolve()),
}));

import movement from './movement.js';
import store from '../../store/index.js';
import { safeSetPosition } from '../../utilities/safeSetPosition.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeSubject() {
  const subs = new Set();
  return {
    subscribe(fn) { subs.add(fn); return { unsubscribe: () => subs.delete(fn) }; },
    next(v) { [...subs].forEach(fn => fn(v)); },
    get size() { return subs.size; },
  };
}

function makeGridEngine({ known = ['player'], positions = {}, layers = {} } = {}) {
  const posFinished = makeSubject();
  const stopped     = makeSubject();
  return {
    posFinished,
    stopped,
    hasCharacter: jest.fn(id => known.includes(id)),
    setSpeed:     jest.fn(),
    getPosition:  jest.fn(id => positions[id]),
    getCharLayer: jest.fn(id => layers[id]),
    stopMovement: jest.fn(),
    positionChangeFinished: () => posFinished,
    movementStopped:        () => stopped,
  };
}

function makeChar(id, extra = {}) {
  return {
    config: { id },
    moveTo: jest.fn(),
    look:   jest.fn(),
    _setCollidesWithTiles: jest.fn(),
    disableMovement:       jest.fn(),
    setVisible:            jest.fn(),
    getFacingDirection:    jest.fn(() => 'left'),
    ...extra,
  };
}

function makeScene({ chars = [], ge } = {}) {
  const fadeHandlers = {};
  return {
    characters: new Map(chars.map(c => [c.config.id, c])),
    gridEngine: ge,
    registry:   { set: jest.fn() },
    game:       { events: { emit: jest.fn() } },
    cameras: {
      main: {
        fadeOut: jest.fn(),
        once:    jest.fn((evt, fn) => { fadeHandlers[evt] = fn; }),
      },
    },
    fadeHandlers,
  };
}

function makeRunner(scene, anchors = {}) {
  return {
    _scene:         scene,
    _step:          jest.fn(),
    _walkPath:      jest.fn(),
    _startScene:    jest.fn(),
    _debug:         jest.fn(() => false),
    _resolveAnchor: jest.fn(name => anchors[name] ?? null),
    _dirToDelta(dir) {
      return ({
        up:    { dx: 0, dy: -1 },
        down:  { dx: 0, dy: 1 },
        left:  { dx: -1, dy: 0 },
        right: { dx: 1, dy: 0 },
      })[dir?.toLowerCase()] ?? { dx: 0, dy: 0 };
    },
  };
}

const flush = () => new Promise(r => setTimeout(r, 0));

let warnSpy;
beforeEach(() => {
  jest.clearAllMocks();
  store.state.game = {};
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warnSpy.mockRestore());

// ─── move_player ──────────────────────────────────────────────────────────────

describe('move_player', () => {
  function setup(geOpts) {
    const player = makeChar('player');
    const ge     = makeGridEngine(geOpts);
    const scene  = makeScene({ chars: [player], ge });
    return { player, ge, scene };
  }

  test('skips when the player does not exist', () => {
    const scene  = makeScene({ ge: makeGridEngine() });
    const runner = makeRunner(scene);
    movement.move_player(runner, { x: 1, y: 1 });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('skips when there is no gridEngine', () => {
    const player = makeChar('player');
    const runner = makeRunner(makeScene({ chars: [player] }));
    movement.move_player(runner, { x: 1, y: 1 });
    expect(player.moveTo).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('skips when gridEngine does not know the player', () => {
    const { player, scene } = setup({ known: [] });
    const runner = makeRunner(scene);
    movement.move_player(runner, { x: 1, y: 1 });
    expect(player.moveTo).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('resets player speed to 4 then moves to x/y and steps on arrival', () => {
    const { player, ge, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_player(runner, { x: 5, y: 6 });

    expect(ge.setSpeed).toHaveBeenCalledWith('player', 4);
    expect(player.moveTo).toHaveBeenCalledWith(
      { x: 5, y: 6 },
      { noPathFoundStrategy: 'CLOSEST_REACHABLE', pathBlockedStrategy: 'WAIT' },
    );
    expect(runner._step).not.toHaveBeenCalled();

    // Intermediate tile, other character: ignored.
    ge.posFinished.next({ charId: 'player', enterTile: { x: 4, y: 6 } });
    ge.posFinished.next({ charId: 'a', enterTile: { x: 5, y: 6 } });
    expect(runner._step).not.toHaveBeenCalled();

    ge.posFinished.next({ charId: 'player', enterTile: { x: 5, y: 6 } });
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(ge.posFinished.size).toBe(0);
  });

  test('custom speed overrides the default and noclip disables tile collision', () => {
    const { player, ge, scene } = setup();
    movement.move_player(makeRunner(scene), { x: 1, y: 1, speed: 8, noclip: true });
    expect(ge.setSpeed.mock.calls).toEqual([['player', 4], ['player', 8]]);
    expect(player._setCollidesWithTiles).toHaveBeenCalledWith(false);
  });

  test('ignores non-positive or non-numeric speed', () => {
    const { ge, scene } = setup();
    movement.move_player(makeRunner(scene), { x: 1, y: 1, speed: 0 });
    movement.move_player(makeRunner(scene), { x: 1, y: 1, speed: '9' });
    expect(ge.setSpeed.mock.calls.every(([, s]) => s === 4)).toBe(true);
  });

  test('walks a path via runner._walkPath with a copy of the path', () => {
    const { player, scene } = setup();
    const runner = makeRunner(scene);
    const path = ['up', 'left'];
    movement.move_player(runner, { path });
    expect(runner._walkPath).toHaveBeenCalledWith('player', player, ['up', 'left'], null);
    expect(runner._walkPath.mock.calls[0][2]).not.toBe(path);
    expect(player.moveTo).not.toHaveBeenCalled();
  });

  test('moves to an anchor and faces its facing direction on arrival', () => {
    const { player, ge, scene } = setup();
    const runner = makeRunner(scene, { door: { x: 2, y: 3, facingDir: 'up' } });
    movement.move_player(runner, { anchor: 'door' });
    expect(player.moveTo).toHaveBeenCalledWith({ x: 2, y: 3, facingDir: 'up' }, expect.any(Object));
    ge.posFinished.next({ charId: 'player', enterTile: { x: 2, y: 3 } });
    expect(player.look).toHaveBeenCalledWith('up');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('steps when movement stops short of an unreachable target', () => {
    const { ge, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_player(runner, { x: 9, y: 9 });
    ge.stopped.next({ charId: 'a' });
    expect(runner._step).not.toHaveBeenCalled();
    ge.stopped.next({ charId: 'player' });
    ge.stopped.next({ charId: 'player' });
    ge.posFinished.next({ charId: 'player', enterTile: { x: 9, y: 9 } });
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(ge.posFinished.size).toBe(0);
    expect(ge.stopped.size).toBe(0);
  });

  test('steps at once, facing the anchor, when already on the target', () => {
    const { player, ge, scene } = setup({ positions: { player: { x: 2, y: 3 } } });
    const runner = makeRunner(scene, { door: { x: 2, y: 3, facingDir: 'up' } });
    movement.move_player(runner, { anchor: 'door' });
    expect(player.moveTo).not.toHaveBeenCalled();
    expect(player.look).toHaveBeenCalledWith('up');
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(ge.posFinished.size).toBe(0);
  });

  test('warns and skips when the anchor or coordinates cannot be resolved', () => {
    const { player, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_player(runner, { anchor: 'missing' });
    movement.move_player(runner, { x: 3 });
    expect(player.moveTo).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });
});

// ─── move_npc ─────────────────────────────────────────────────────────────────

describe('move_npc', () => {
  function setup() {
    const npc   = makeChar('bob');
    const ge    = makeGridEngine({ known: ['player', 'bob'] });
    const scene = makeScene({ chars: [npc], ge });
    return { npc, ge, scene };
  }

  test('resolves the character by its exact id only (no npc_ prefix guessing)', () => {
    const { npc, scene } = setup();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    movement.move_npc(makeRunner(scene), { character: 'bob', x: 1, y: 1 });
    movement.move_npc(makeRunner(scene), { character: 'npc_bob', x: 1, y: 1 });
    expect(npc.moveTo).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('skips unknown characters and characters gridEngine does not know', () => {
    const { npc, ge, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_npc(runner, { character: 'nobody', x: 1, y: 1 });
    ge.hasCharacter.mockReturnValue(false);
    movement.move_npc(runner, { character: 'bob', x: 1, y: 1 });
    expect(npc.moveTo).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(2);
  });

  test('uses CLOSEST_REACHABLE by default and honours cmd.strategy', () => {
    const { npc, scene } = setup();
    movement.move_npc(makeRunner(scene), { character: 'bob', x: 1, y: 1 });
    movement.move_npc(makeRunner(scene), { character: 'bob', x: 1, y: 1, strategy: 'STOP' });
    expect(npc.moveTo.mock.calls[0][1]).toEqual({ noPathFoundStrategy: 'CLOSEST_REACHABLE', pathBlockedStrategy: 'WAIT' });
    expect(npc.moveTo.mock.calls[1][1]).toEqual({ noPathFoundStrategy: 'STOP', pathBlockedStrategy: 'WAIT' });
  });

  test('steps once on arrival at the target tile', () => {
    const { ge, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_npc(runner, { character: 'bob', x: 4, y: 4 });
    ge.posFinished.next({ charId: 'bob', enterTile: { x: 3, y: 4 } });
    expect(runner._step).not.toHaveBeenCalled();
    ge.posFinished.next({ charId: 'bob', enterTile: { x: 4, y: 4 } });
    ge.stopped.next({ charId: 'bob' });
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(ge.posFinished.size).toBe(0);
    expect(ge.stopped.size).toBe(0);
  });

  test('settles when movement stops short of the target', () => {
    const { ge, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_npc(runner, { character: 'bob', x: 9, y: 9 });
    ge.stopped.next({ charId: 'player' });
    expect(runner._step).not.toHaveBeenCalled();
    ge.stopped.next({ charId: 'bob' });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('faces the anchor direction when settling at an anchor', () => {
    const { npc, ge, scene } = setup();
    const runner = makeRunner(scene, { spot: { x: 1, y: 2, facingDir: 'down' } });
    movement.move_npc(runner, { character: 'bob', anchor: 'spot' });
    ge.posFinished.next({ charId: 'bob', enterTile: { x: 1, y: 2 } });
    expect(npc.look).toHaveBeenCalledWith('down');
  });

  test('applies speed and noclip to the npc id', () => {
    const { npc, ge, scene } = setup();
    movement.move_npc(makeRunner(scene), { character: 'bob', x: 1, y: 1, speed: 2, noclip: true });
    expect(ge.setSpeed).toHaveBeenCalledWith('bob', 2);
    expect(npc._setCollidesWithTiles).toHaveBeenCalledWith(false);
  });

  test('delegates path movement to _walkPath', () => {
    const { npc, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_npc(runner, { character: 'bob', path: ['down'] });
    expect(runner._walkPath).toHaveBeenCalledWith('bob', npc, ['down'], null);
  });

  test('warns and skips with no resolvable target', () => {
    const { npc, scene } = setup();
    const runner = makeRunner(scene);
    movement.move_npc(runner, { character: 'bob', anchor: 'nope' });
    expect(npc.moveTo).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
  });
});

// ─── walk_to_char ─────────────────────────────────────────────────────────────

describe('walk_to_char', () => {
  function setup(positions = { bob: { x: 0, y: 0 }, amy: { x: 5, y: 5 } }) {
    const bob   = makeChar('bob');
    const ge    = makeGridEngine({ known: ['player', 'bob', 'amy'], positions });
    const scene = makeScene({ chars: [bob], ge });
    return { bob, ge, scene };
  }

  test('skips when character1 is missing', () => {
    const { scene } = setup();
    const runner = makeRunner(scene);
    movement.walk_to_char(runner, { character1: 'ghost', character2: 'amy', side: 'left' });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('skips when character2 is not known to gridEngine', () => {
    const { bob, scene } = setup();
    const runner = makeRunner(scene);
    movement.walk_to_char(runner, { character1: 'bob', character2: 'ghost', side: 'left' });
    expect(bob.moveTo).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['left',  { x: 4, y: 5 }, 'right'],
    ['right', { x: 6, y: 5 }, 'left'],
    ['up',    { x: 5, y: 4 }, 'down'],
    ['down',  { x: 5, y: 6 }, 'up'],
  ])('walks to the %s side of character2 and faces them on arrival', (side, target, facing) => {
    const { bob, ge, scene } = setup();
    const runner = makeRunner(scene);
    movement.walk_to_char(runner, { character1: 'bob', character2: 'amy', side });

    expect(ge.stopMovement).toHaveBeenCalledWith('bob');
    expect(bob.moveTo).toHaveBeenCalledWith(target, { noPathFoundStrategy: 'CLOSEST_REACHABLE', pathBlockedStrategy: 'WAIT' });

    ge.posFinished.next({ charId: 'bob', enterTile: target });
    expect(bob.look).toHaveBeenCalledWith(facing);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('resolves character2 by exact gridEngine id (e.g. player)', () => {
    const { bob, scene } = setup({ bob: { x: 0, y: 0 }, player: { x: 2, y: 2 } });
    movement.walk_to_char(makeRunner(scene), { character1: 'bob', character2: 'player', side: 'up' });
    expect(bob.moveTo).toHaveBeenCalledWith({ x: 2, y: 1 }, expect.any(Object));
  });

  test('already standing on the target: faces and steps without moving', () => {
    const { bob, scene } = setup({ bob: { x: 4, y: 5 }, amy: { x: 5, y: 5 } });
    const runner = makeRunner(scene);
    movement.walk_to_char(runner, { character1: 'bob', character2: 'amy', side: 'left' });
    expect(bob.moveTo).not.toHaveBeenCalled();
    expect(bob.look).toHaveBeenCalledWith('right');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('settles once when movement stops early', () => {
    const { ge, scene } = setup();
    const runner = makeRunner(scene);
    movement.walk_to_char(runner, { character1: 'bob', character2: 'amy', side: 'left' });
    ge.stopped.next({ charId: 'bob' });
    ge.stopped.next({ charId: 'bob' });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('applies speed option before moving', () => {
    const { ge, scene } = setup();
    movement.walk_to_char(makeRunner(scene), { character1: 'bob', character2: 'amy', side: 'left', speed: 6 });
    expect(ge.setSpeed).toHaveBeenCalledWith('bob', 6);
  });
});

// ─── warp_npc ─────────────────────────────────────────────────────────────────

describe('warp_npc', () => {
  function setup(layers = {}) {
    const npc   = makeChar('bob');
    const ge    = makeGridEngine({ known: ['bob'], layers });
    const scene = makeScene({ chars: [npc], ge });
    return { npc, ge, scene };
  }

  test('warns and skips for an unknown character', () => {
    const { scene } = setup();
    const runner = makeRunner(scene);
    movement.warp_npc(runner, { character: 'ghost', x: 1, y: 1 });
    expect(safeSetPosition).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('teleports to x/y on the current layer, then shows and re-faces the npc', async () => {
    const { npc, scene } = setup({ bob: 'upper' });
    const runner = makeRunner(scene);
    movement.warp_npc(runner, { character: 'bob', x: 7, y: 8 });
    expect(safeSetPosition).toHaveBeenCalledWith(scene, 'bob', { x: 7, y: 8 }, 'upper', { sprite: npc });
    expect(runner._step).not.toHaveBeenCalled();
    await flush();
    expect(npc.setVisible).toHaveBeenCalledWith(true);
    expect(npc.look).toHaveBeenCalledWith('left');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('still steps (with a warning) when the teleport fails', async () => {
    const { npc, scene } = setup();
    const runner = makeRunner(scene);
    safeSetPosition.mockReturnValueOnce(Promise.reject(new Error('boom')));
    movement.warp_npc(runner, { character: 'bob', x: 1, y: 1 });
    await flush();
    expect(npc.setVisible).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('warp_npc'), expect.any(Error));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('defaults layer to ground and coordinates to 0,0', () => {
    const { scene } = setup();
    movement.warp_npc(makeRunner(scene), { character: 'bob' });
    expect(safeSetPosition).toHaveBeenCalledWith(scene, 'bob', { x: 0, y: 0 }, 'ground', expect.any(Object));
  });

  test('warps to an anchor position (dropping facingDir)', () => {
    const { scene } = setup();
    movement.warp_npc(makeRunner(scene, { a: { x: 3, y: 4, facingDir: 'up' } }), { character: 'bob', anchor: 'a' });
    expect(safeSetPosition.mock.calls[0][2]).toEqual({ x: 3, y: 4 });
  });

  test('warns and skips when the anchor is missing', () => {
    const { scene } = setup();
    const runner = makeRunner(scene);
    movement.warp_npc(runner, { character: 'bob', anchor: 'missing' });
    expect(safeSetPosition).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── Scene-changing warps ─────────────────────────────────────────────────────

function expectSceneChangeStarted(scene, map) {
  expect(scene.registry.set).toHaveBeenCalledWith('map', map);
  expect(scene.game.events.emit).toHaveBeenCalledWith('script-runner-end');
  expect(scene.cameras.main.fadeOut).toHaveBeenCalledWith(500, 0, 0, 0);
}

describe('warp_player', () => {
  function setup() {
    const player = makeChar('player', { getFacingDirection: jest.fn(() => 'up') });
    const scene  = makeScene({ chars: [player], ge: makeGridEngine() });
    return { player, scene, runner: makeRunner(scene) };
  }

  test('stores facing, locks the player, fades and starts the scene at x/y/layer', () => {
    const { player, scene, runner } = setup();
    movement.warp_player(runner, { map: 'Town', x: 3, y: 4, layer: 'upper' });

    expect(store.commit).toHaveBeenCalledWith('game/SET_PLAYER_FACING', 'up');
    expect(player.disableMovement).toHaveBeenCalled();
    expectSceneChangeStarted(scene, 'Town');
    expect(runner._startScene).not.toHaveBeenCalled();

    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Town', { playerLocation: { x: 3, y: 4, charLayer: 'upper' } });
    expect(runner._step).not.toHaveBeenCalled();
  });

  test('defaults position to 0,0 on ground', () => {
    const { scene, runner } = setup();
    movement.warp_player(runner, { map: 'Town' });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Town', { playerLocation: { x: 0, y: 0, charLayer: 'ground' } });
  });

  test('uses a warp location name for anchors and forwards variant', () => {
    const { scene, runner } = setup();
    movement.warp_player(runner, { map: 'Lab', anchor: 'entrance', variant: 'night' });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Lab', { warpLocationName: 'entrance', variant: 'night' });
  });

  test('_lastmap_ resolves to the last outdoor location', () => {
    const { scene, runner } = setup();
    store.state.game.lastOutdoorLocation = { map: 'Route1', x: 10, y: 11, charLayer: 'ground' };
    movement.warp_player(runner, { map: '_lastmap_', anchor: 'ignored' });
    expectSceneChangeStarted(scene, 'Route1');
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Route1', { playerLocation: { x: 10, y: 11, charLayer: 'ground' } });
  });

  test('_lastmap_ without a recorded location warns and steps', () => {
    const { scene, runner } = setup();
    movement.warp_player(runner, { map: '_lastmap_' });
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(scene.registry.set).not.toHaveBeenCalled();
  });

  test('works without a player character (facing defaults to down)', () => {
    const scene  = makeScene({ ge: makeGridEngine() });
    const runner = makeRunner(scene);
    movement.warp_player(runner, { map: 'Town' });
    expect(store.commit).toHaveBeenCalledWith('game/SET_PLAYER_FACING', 'down');
  });
});

describe('warp_to_variant', () => {
  function setup({ known = ['player'], positions = { player: { x: 7, y: 9 } }, layers = { player: 'upper' } } = {}) {
    const player = makeChar('player', { getFacingDirection: jest.fn(() => 'right') });
    const scene  = makeScene({ chars: [player], ge: makeGridEngine({ known, positions, layers }) });
    scene.config = { mapName: 'Lab' };
    return { player, scene, runner: makeRunner(scene) };
  }

  test('locks the player and fades out, then restarts this map with the variant on the same tile', () => {
    const { player, scene, runner } = setup();
    movement.warp_to_variant(runner, { variant: 'night' });

    expect(player.disableMovement).toHaveBeenCalled();
    expect(scene.game.events.emit).toHaveBeenCalledWith('script-runner-end');
    expect(scene.cameras.main.fadeOut).toHaveBeenCalledWith(500, 0, 0, 0);
    expect(runner._startScene).not.toHaveBeenCalled();

    scene.fadeHandlers.camerafadeoutcomplete();
    expect(store.commit).toHaveBeenCalledWith('game/SET_PLAYER_FACING', 'right');
    expect(runner._startScene).toHaveBeenCalledWith('Lab', {
      playerLocation: { x: 7, y: 9, charLayer: 'upper' },
      variant: 'night',
    });
    expect(runner._step).not.toHaveBeenCalled();
  });

  test('reads the position after the fade, not before', () => {
    const { scene, runner } = setup();
    movement.warp_to_variant(runner, { variant: 'night' });
    scene.gridEngine.getPosition.mockReturnValue({ x: 8, y: 9 });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene.mock.calls[0][1].playerLocation).toEqual({ x: 8, y: 9, charLayer: 'upper' });
  });

  test('an empty variant goes back to the base map', () => {
    const { scene, runner } = setup();
    movement.warp_to_variant(runner, { variant: '' });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Lab', { playerLocation: { x: 7, y: 9, charLayer: 'upper' } });
  });

  test('defaults the layer to ground', () => {
    const { scene, runner } = setup({ layers: {} });
    movement.warp_to_variant(runner, { variant: 'night' });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene.mock.calls[0][1].playerLocation.charLayer).toBe('ground');
  });

  test('falls back to the stored player tile when the player is not on the grid', () => {
    const { scene, runner } = setup({ known: [] });
    store.state.game.playerTile = { x: 2, y: 3, charLayer: 'ground' };
    movement.warp_to_variant(runner, { variant: 'night' });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Lab', { playerLocation: { x: 2, y: 3, charLayer: 'ground' }, variant: 'night' });
  });

  test('without a current map it warns and steps', () => {
    const { scene, runner } = setup();
    scene.config = {};
    movement.warp_to_variant(runner, { variant: 'night' });
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(scene.cameras.main.fadeOut).not.toHaveBeenCalled();
  });
});

describe('walk_warp_continue', () => {
  function setup(positions = { player: { x: 0, y: 0 } }) {
    const player = makeChar('player', { getFacingDirection: jest.fn(() => 'right') });
    const ge     = makeGridEngine({ known: ['player'], positions });
    const scene  = makeScene({ chars: [player], ge });
    return { player, ge, scene, runner: makeRunner(scene) };
  }

  test('warps immediately when there is no walk target', () => {
    const { player, scene, runner } = setup();
    movement.walk_warp_continue(runner, { map: 'Cave', anchor: 'entry' });
    expect(player.moveTo).not.toHaveBeenCalled();
    expectSceneChangeStarted(scene, 'Cave');
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Cave', { warpLocationName: 'entry' });
  });

  test('walks to walk_x/walk_y first, then warps on arrival', () => {
    const { player, ge, scene, runner } = setup();
    movement.walk_warp_continue(runner, { map: 'Cave', walk_x: 2, walk_y: 0, x: 5, y: 6 });

    expect(player.moveTo).toHaveBeenCalledWith({ x: 2, y: 0 }, { noPathFoundStrategy: 'CLOSEST_REACHABLE', pathBlockedStrategy: 'WAIT' });
    expect(scene.registry.set).not.toHaveBeenCalled();

    ge.posFinished.next({ charId: 'player', enterTile: { x: 1, y: 0 } });
    expect(scene.registry.set).not.toHaveBeenCalled();
    ge.posFinished.next({ charId: 'player', enterTile: { x: 2, y: 0 } });

    expect(store.commit).toHaveBeenCalledWith('game/SET_PLAYER_FACING', 'right');
    expectSceneChangeStarted(scene, 'Cave');
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Cave', { playerLocation: { x: 5, y: 6, charLayer: 'ground' } });
    expect(runner._step).not.toHaveBeenCalled();
  });

  test('warps when the walk is interrupted (movement stopped)', () => {
    const { ge, scene, runner } = setup();
    movement.walk_warp_continue(runner, { map: 'Cave', walk_x: 9, walk_y: 9 });
    ge.stopped.next({ charId: 'player' });
    ge.stopped.next({ charId: 'player' });
    expect(scene.cameras.main.fadeOut).toHaveBeenCalledTimes(1);
  });

  test('passes variant on to the new scene', () => {
    const { scene, runner } = setup();
    movement.walk_warp_continue(runner, { map: 'PokeCenter', anchor: 'entry', variant: 'pewter' });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('PokeCenter', { warpLocationName: 'entry', variant: 'pewter' });
  });

  test('warps without walking when already on the walk tile', () => {
    const { player, scene, runner } = setup({ player: { x: 2, y: 3 } });
    movement.walk_warp_continue(runner, { map: 'Cave', walk_x: 2, walk_y: 3 });
    expect(player.moveTo).not.toHaveBeenCalled();
    expectSceneChangeStarted(scene, 'Cave');
  });

  test('walks a named npc target and applies move options', () => {
    const npc    = makeChar('guide');
    const player = makeChar('player');
    const ge     = makeGridEngine({ known: ['player', 'guide'], positions: { guide: { x: 0, y: 0 } } });
    const scene  = makeScene({ chars: [player, npc], ge });
    movement.walk_warp_continue(makeRunner(scene), { map: 'Cave', target: 'guide', walk_x: 1, walk_y: 1, speed: 3 });
    expect(ge.setSpeed).toHaveBeenCalledWith('guide', 3);
    expect(npc.moveTo).toHaveBeenCalledWith({ x: 1, y: 1 }, expect.any(Object));
  });

  test('warps directly when the walking character is unknown to gridEngine', () => {
    const { player, ge, scene, runner } = setup();
    ge.hasCharacter.mockReturnValue(false);
    movement.walk_warp_continue(runner, { map: 'Cave', walk_x: 1, walk_y: 1 });
    expect(player.moveTo).not.toHaveBeenCalled();
    expectSceneChangeStarted(scene, 'Cave');
  });

  test('_lastmap_ resolves to the last outdoor location', () => {
    const { scene, runner } = setup();
    store.state.game.lastOutdoorLocation = { map: 'Route2', x: 1, y: 2, charLayer: 'upper' };
    movement.walk_warp_continue(runner, { map: '_lastmap_' });
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Route2', { playerLocation: { x: 1, y: 2, charLayer: 'upper' } });
  });

  test('_lastmap_ with no recorded location warns and steps', () => {
    const { player, scene, runner } = setup();
    movement.walk_warp_continue(runner, { map: '_lastmap_', walk_x: 1, walk_y: 1 });
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(player.moveTo).not.toHaveBeenCalled();
    expect(scene.registry.set).not.toHaveBeenCalled();
  });
});

describe('teleport_to_pokecenter', () => {
  test('warps to the recorded heal location facing down', () => {
    const player = makeChar('player');
    const scene  = makeScene({ chars: [player] });
    const runner = makeRunner(scene);
    const heal   = { map: 'Viridian', x: 1, y: 2, charLayer: 'ground' };
    store.state.game.healLocation = heal;

    movement.teleport_to_pokecenter(runner);
    expect(store.commit).toHaveBeenCalledWith('game/SET_PLAYER_FACING', 'down');
    expect(player.disableMovement).toHaveBeenCalled();
    expectSceneChangeStarted(scene, 'Viridian');
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Viridian', { playerLocation: heal });
  });

  test('falls back to the KantoWorld default heal location', () => {
    const scene  = makeScene();
    const runner = makeRunner(scene);
    movement.teleport_to_pokecenter(runner);
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('KantoWorld', {
      playerLocation: { map: 'KantoWorld', x: 74, y: 287, charLayer: 'ground' },
    });
  });
});

describe('escape_rope', () => {
  test('is blocked when the map disallows escaping', () => {
    const scene  = makeScene();
    scene.getMapFlag = jest.fn(() => false);
    const runner = makeRunner(scene);
    movement.escape_rope(runner);
    expect(scene.getMapFlag).toHaveBeenCalledWith('can_escape');
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(scene.registry.set).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
  });

  test('warps to the last outdoor location when allowed', () => {
    const scene  = makeScene();
    scene.getMapFlag = jest.fn(() => true);
    const runner = makeRunner(scene);
    const out = { map: 'Route3', x: 4, y: 5, charLayer: 'ground' };
    store.state.game.lastOutdoorLocation = out;
    store.state.game.healLocation = { map: 'Heal', x: 0, y: 0 };

    movement.escape_rope(runner);
    expectSceneChangeStarted(scene, 'Route3');
    scene.fadeHandlers.camerafadeoutcomplete();
    expect(runner._startScene).toHaveBeenCalledWith('Route3', { playerLocation: out });
    expect(runner._step).not.toHaveBeenCalled();
  });

  test('falls back to heal location, then KantoWorld default, when no map flag API exists', () => {
    const scene1 = makeScene();
    store.state.game.healLocation = { map: 'Heal', x: 1, y: 1 };
    movement.escape_rope(makeRunner(scene1));
    expect(scene1.registry.set).toHaveBeenCalledWith('map', 'Heal');

    store.state.game = {};
    const scene2 = makeScene();
    movement.escape_rope(makeRunner(scene2));
    expect(scene2.registry.set).toHaveBeenCalledWith('map', 'KantoWorld');
  });
});
