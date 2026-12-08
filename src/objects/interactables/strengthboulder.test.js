jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: {
    state: {
      game: { gameFlags: {} },
    },
  },
}));

import Phaser from 'phaser';
import StrengthBoulder from './strengthboulder.js';
import store from '../../store/index.js';

// ─── Factories ────────────────────────────────────────────────────────────────

/** A minimal GridEngine-style observable. */
function makeSubject() {
  const subs = new Set();
  return {
    subscribe(fn) {
      subs.add(fn);
      return { unsubscribe: () => subs.delete(fn) };
    },
    next(v) { [...subs].forEach(fn => fn(v)); },
    get size() { return subs.size; },
  };
}

function makeBoulder({ canMove = true, type = 'strength-boulder' } = {}) {
  return {
    config:  { id: 'boulder1', type },
    canMove: jest.fn(() => canMove),
    move:    jest.fn(),
  };
}

/**
 * Scene with the player at (5,5) facing `facing`; `ahead` is the character id
 * on the tile in front of the player (or undefined).
 */
function makeScene({ facing = 'up', ahead = 'boulder1', boulder = makeBoulder(), withPlayer = true } = {}) {
  const events       = new Phaser.Events.EventEmitter();
  const moveFinished = makeSubject();
  const player = {
    getFacingDirection: jest.fn(() => facing),
    getFacingPosition:  jest.fn(() => ({ x: 5, y: 4 })),
  };
  const characters = new Map([['boulder1', boulder]]);
  if (withPlayer) characters.set('player', player);
  return {
    game: {
      events,
      config: { debug: { console: { interactableShout: false } } },
    },
    getPropertyFromTile: (obj, name) => obj.props?.[name],
    characters,
    gridEngine: {
      positionChangeFinished: () => moveFinished,
      getCharLayer:           jest.fn(() => 'ground'),
      getCharactersAt:        jest.fn(() => (ahead ? [ahead] : [])),
    },
    _boulder:      boulder,
    _player:       player,
    _moveFinished: moveFinished,
  };
}

function setup(opts) {
  const scene = makeScene(opts);
  const sb    = new StrengthBoulder(scene);
  sb.init();
  sb.event();
  return { scene, sb };
}

const boulderTile = (props = { text: 'A big boulder. STRENGTH may move it.' }) => ({
  obj: { type: 'strength-boulder', id: 'boulder1', props },
});

beforeEach(() => {
  store.state.game.gameFlags = {};
});

// ─── Z on a boulder ───────────────────────────────────────────────────────────

describe('StrengthBoulder interact', () => {
  test('without STRENGTH, Z shows the boulder text', () => {
    const { scene } = setup();
    const listener = jest.fn();
    scene.game.events.on('textbox-changedata', listener);

    scene.game.events.emit('interact-with-obj', boulderTile());

    expect(listener).toHaveBeenCalledWith('A big boulder. STRENGTH may move it.', expect.objectContaining({ type: 'strength-boulder' }));
  });

  test('with STRENGTH, Z shows nothing (the player pushes by walking)', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene } = setup();
    const listener = jest.fn();
    scene.game.events.on('textbox-changedata', listener);

    scene.game.events.emit('interact-with-obj', boulderTile());
    expect(listener).not.toHaveBeenCalled();
  });

  test('a boulder with no text property shows nothing', () => {
    const { scene } = setup();
    const listener = jest.fn();
    scene.game.events.on('textbox-changedata', listener);

    scene.game.events.emit('interact-with-obj', boulderTile({}));
    expect(listener).not.toHaveBeenCalled();
  });

  test('other object types are ignored', () => {
    const { scene } = setup();
    const listener = jest.fn();
    scene.game.events.on('textbox-changedata', listener);

    scene.game.events.emit('interact-with-obj', { obj: { type: 'sign', props: { text: 'Hi' } } });
    expect(listener).not.toHaveBeenCalled();
  });
});

// ─── pushing ──────────────────────────────────────────────────────────────────

describe('StrengthBoulder push', () => {
  test('with STRENGTH, finishing a step facing a boulder pushes it that way', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene } = setup({ facing: 'left' });

    scene._moveFinished.next({ charId: 'player' });

    expect(scene.gridEngine.getCharactersAt).toHaveBeenCalledWith({ x: 5, y: 4 }, 'ground');
    expect(scene._boulder.canMove).toHaveBeenCalledWith('LEFT');
    expect(scene._boulder.move).toHaveBeenCalledWith('LEFT');
  });

  test('without STRENGTH the boulder does not move', () => {
    const { scene } = setup();
    scene._moveFinished.next({ charId: 'player' });
    expect(scene._boulder.move).not.toHaveBeenCalled();
  });

  test('a blocked boulder does not move', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene } = setup({ boulder: makeBoulder({ canMove: false }) });

    scene._moveFinished.next({ charId: 'player' });
    expect(scene._boulder.canMove).toHaveBeenCalledWith('UP');
    expect(scene._boulder.move).not.toHaveBeenCalled();
  });

  test('other characters finishing a move do not push', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene } = setup();
    scene._moveFinished.next({ charId: 'npc_oak' });
    expect(scene.gridEngine.getCharactersAt).not.toHaveBeenCalled();
    expect(scene._boulder.move).not.toHaveBeenCalled();
  });

  test('a character ahead that is not a boulder is not pushed', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene } = setup({ boulder: makeBoulder({ type: 'npc' }) });
    scene._moveFinished.next({ charId: 'player' });
    expect(scene._boulder.move).not.toHaveBeenCalled();
  });

  test('nothing ahead does nothing', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene } = setup({ ahead: null });
    expect(() => scene._moveFinished.next({ charId: 'player' })).not.toThrow();
    expect(scene._boulder.move).not.toHaveBeenCalled();
  });

  test('no player on the map does nothing', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene } = setup({ withPlayer: false });
    expect(() => scene._moveFinished.next({ charId: 'player' })).not.toThrow();
    expect(scene._boulder.move).not.toHaveBeenCalled();
  });
});

// ─── destroy ──────────────────────────────────────────────────────────────────

describe('StrengthBoulder destroy', () => {
  test('stops listening to Z and to player movement', () => {
    store.state.game.gameFlags.has_strength = true;
    const { scene, sb } = setup();
    expect(scene._moveFinished.size).toBe(1);

    sb.destroy();

    expect(scene._moveFinished.size).toBe(0);
    expect(scene.game.events.listenerCount('interact-with-obj')).toBe(0);
    scene._moveFinished.next({ charId: 'player' });
    expect(scene._boulder.move).not.toHaveBeenCalled();
  });
});
