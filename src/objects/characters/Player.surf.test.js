jest.mock('@Utilities/AudioManager.js', () => ({ playSfx: jest.fn() }));
jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: {
    state: { game: { gameFlags: {}, onBike: false, onSurf: false, autoSurf: false } },
    commit: jest.fn((type, value) => {
      const s = jest.requireMock('../../store/index.js').default.state.game;
      if (type === 'game/SET_ON_BIKE') s.onBike = value;
      if (type === 'game/SET_ON_SURF') s.onSurf = value;
    }),
  },
}));

jest.mock('@Utilities', () => ({ ...jest.requireActual('@Utilities'), getInputManager: jest.fn() }));

import { getInputManager } from '@Utilities';
import store from '../../store/index.js';
import Player from './Player.js';

// Water at x >= 5 on row 0. (5,0) is open water, (6,0) has a rock (another layer's ge_collide), (7,0) a swimmer.
const scene = {
  isWaterTile: (x, y) => y === 0 && x >= 5,
  hasNonWaterCollision: (x, y) => x === 6 && y === 0,
  isCharacterOnTile: (x, y) => x === 7 && y === 0,
};

/** A stub `this` for Player.prototype methods: on land at (x-1, 0) facing right, at (x, 0). */
function makePlayer(facing = { x: 5, y: 0 }) {
  const emit = jest.fn();
  return {
    config: { id: 'player', scene: { ...scene, game: { events: { emit } } } },
    scene: { registry: { get: () => [] } },
    stateMachine: { currentState: { name: 'idle' }, setState: jest.fn() },
    stateDef: { IDLE: 'idle', BIKE: 'bike', SURF: 'surf' },
    gridengine: { getSpeed: () => 4, isMoving: () => false },
    getFacingDirection: () => 'right',
    getPosInFacingDirection: () => facing,
    getPosInDirection: () => facing,
    canSurfOnto: Player.prototype.canSurfOnto,
    _setOnBike: Player.prototype._setOnBike,
    emit,
  };
}

beforeEach(() => {
  Object.assign(store.state.game, { gameFlags: {}, onBike: false, onSurf: false, autoSurf: false });
  store.commit.mockClear();
});

describe('Player.canSurfOnto', () => {
  test('open water, and nothing else', () => {
    const p = makePlayer();
    expect(p.canSurfOnto(5, 0)).toBe(true);
    expect(p.canSurfOnto(4, 0)).toBe(false); // land (a path, a house wall)
    expect(p.canSurfOnto(6, 0)).toBe(false); // a rock, cliff or building on the water
    expect(p.canSurfOnto(7, 0)).toBe(false); // someone swimming there
  });
});

describe('A at the water (handleInteractables)', () => {
  test('with has_surf, mounts onto open water', () => {
    store.state.game.gameFlags = { has_surf: true };
    const p = makePlayer({ x: 5, y: 0 });
    expect(Player.prototype.handleInteractables.call(p)).toBe(true);
    expect(p.stateMachine.setState).toHaveBeenCalledWith('surf');
    expect(store.state.game.onSurf).toBe(true);
  });

  test.each([['a rock', 6], ['a swimmer', 7]])('won\'t hop onto water with %s on it', (_, x) => {
    store.state.game.gameFlags = { has_surf: true };
    const p = makePlayer({ x, y: 0 });
    expect(Player.prototype.handleInteractables.call(p)).toBe(false);
    expect(p.stateMachine.setState).not.toHaveBeenCalled();
    expect(store.state.game.onSurf).toBe(false);
  });

  test('won\'t mount mid-hop', () => {
    store.state.game.gameFlags = { has_surf: true };
    const p = makePlayer({ x: 5, y: 0 });
    p._isHopping = true;
    expect(Player.prototype.handleInteractables.call(p)).toBe(false);
    expect(p.stateMachine.setState).not.toHaveBeenCalled();
  });

  test('without has_surf, the deep-blue hint and no mount', () => {
    const p = makePlayer({ x: 5, y: 0 });
    expect(Player.prototype.handleInteractables.call(p)).toBe(true);
    expect(p.config.scene.game.events.emit).toHaveBeenCalledWith('textbox-changedata', 'The water is a deep blue...');
    expect(p.stateMachine.setState).not.toHaveBeenCalled();
  });

  test('facing land (a house), nothing', () => {
    store.state.game.gameFlags = { has_surf: true };
    const p = makePlayer({ x: 4, y: 0 });
    expect(Player.prototype.handleInteractables.call(p)).toBe(false);
    expect(p.stateMachine.setState).not.toHaveBeenCalled();
  });
});

describe('walking or biking into water (handleMove)', () => {
  let charMove;
  beforeEach(() => {
    charMove = jest.spyOn(Object.getPrototypeOf(Player.prototype), 'handleMove').mockImplementation(() => {});
  });
  afterEach(() => charMove.mockRestore());

  test.each(['idle', 'bike'])('from %s without Surf: blocked, never stepped onto', (state) => {
    const p = makePlayer({ x: 5, y: 0 });
    p.stateMachine.currentState = { name: state };
    Player.prototype.handleMove.call(p, 'RIGHT');
    expect(charMove).not.toHaveBeenCalled();
    expect(p.stateMachine.setState).not.toHaveBeenCalled();
    expect(p.config.scene.game.events.emit).toHaveBeenCalledWith('player-blocked-tile', { x: 5, y: 0 });
  });

  test('autoSurf with has_surf mounts onto open water, from the bike too', () => {
    Object.assign(store.state.game, { autoSurf: true, gameFlags: { has_surf: true } });
    const p = makePlayer({ x: 5, y: 0 });
    p.stateMachine.currentState = { name: 'bike' };
    Player.prototype.handleMove.call(p, 'RIGHT');
    expect(p.stateMachine.setState).toHaveBeenCalledWith('surf');
    expect(charMove).not.toHaveBeenCalled();
  });

  test.each([['a rock', 6], ['a swimmer', 7]])('autoSurf won\'t mount onto water with %s on it: blocked', (_, x) => {
    Object.assign(store.state.game, { autoSurf: true, gameFlags: { has_surf: true } });
    const p = makePlayer({ x, y: 0 });
    Player.prototype.handleMove.call(p, 'RIGHT');
    expect(p.stateMachine.setState).not.toHaveBeenCalled();
    expect(charMove).not.toHaveBeenCalled();
    expect(p.config.scene.game.events.emit).toHaveBeenCalledWith('player-blocked-tile', { x, y: 0 });
  });
});

describe('the BIKE state owns onBike (Player._setOnBike)', () => {
  test('getting on and off sets onBike and tells the follower', () => {
    const p = makePlayer();
    p._setOnBike(true);
    expect(store.state.game.onBike).toBe(true);
    p._setOnBike(false);
    expect(store.state.game.onBike).toBe(false);
    expect(p.config.scene.game.events.emit.mock.calls).toEqual([['player-bike-change', true], ['player-bike-change', false]]);
  });

  test('only on a change (a loaded save already on the bike)', () => {
    store.state.game.onBike = true;
    const p = makePlayer();
    p._setOnBike(true);
    expect(store.commit).not.toHaveBeenCalled();
    expect(p.config.scene.game.events.emit).not.toHaveBeenCalled();
  });
});

describe('surfing onto the shore (_surfMove): a fresh press hops off, a held key bumps', () => {
  /** Surfing at (5,0) facing left, the shore at (4,0); the direction has been held `heldMs`. */
  function surfer(heldMs) {
    const getDuration = jest.fn(action => (action === 'left' ? heldMs : 0));
    getInputManager.mockReturnValue({ getDuration });
    const p = makePlayer({ x: 4, y: 0 });
    Object.assign(p, {
      gridengine: { isBlocked: () => false, getCharLayer: () => 'ground' },
      look: jest.fn(),
      _hopToTile: jest.fn(),
      _tileDeltaForDir: () => ({ dx: -1, dy: 0 }),
      _surfMount: { freeze: jest.fn() },
    });
    return { p, getDuration };
  }

  test('a fresh press (under 150 ms) hops onto the shore', () => {
    const { p, getDuration } = surfer(50);
    Player.prototype._surfMove.call(p, 'LEFT');
    expect(getDuration).toHaveBeenCalledWith('left'); // the InputManager's Action, not the Direction 'LEFT'
    expect(p._hopToTile).toHaveBeenCalledWith(expect.objectContaining({ dx: -1, dy: 0 }));
  });

  test('a key held into the shore just turns: release and press again to get off', () => {
    const { p } = surfer(400);
    Player.prototype._surfMove.call(p, 'LEFT');
    expect(p.look).toHaveBeenCalledWith('LEFT');
    expect(p._hopToTile).not.toHaveBeenCalled();
    expect(p._surfMount.freeze).not.toHaveBeenCalled();
  });
});
