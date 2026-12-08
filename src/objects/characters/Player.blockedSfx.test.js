jest.mock('@Utilities/AudioManager.js', () => ({ playSfx: jest.fn() }));

import { playSfx } from '@Utilities/AudioManager.js';
import Player from './Player.js';

// Stub `this` for Player.prototype.handleMove: always facing up on land,
// with Character.handleMove's step replaced by a spy.
function makePlayer() {
  return {
    config: { id: 'player', scene: { isWaterTile: () => false, game: { events: { emit: jest.fn() } } } },
    stateMachine: { currentState: { name: 'move' } },
    stateDef: { SURF: 'surf' },
    gridengine: { getSpeed: () => 4, isMoving: () => false },
    getFacingDirection: () => 'up',
    getPosInDirection: () => ({ x: 0, y: -1 }),
  };
}

describe('Player.handleMove blocked sound', () => {
  let now;
  let charMove;
  beforeEach(() => {
    now = 10000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    charMove = jest.spyOn(Object.getPrototypeOf(Player.prototype), 'handleMove').mockImplementation(() => {});
    playSfx.mockClear();
  });
  afterEach(() => jest.restoreAllMocks());

  test('tapping the same direction again after a pause stays silent', () => {
    const p = makePlayer();
    Player.prototype.handleMove.call(p, 'UP');   // first tap: one step
    p._lastMoveSucceededAt = now;                 // positionChangeStarted
    now += 2000;                                  // released, wait
    Player.prototype.handleMove.call(p, 'UP');   // second tap, same frame as the step starts
    expect(playSfx).not.toHaveBeenCalled();
    expect(charMove).toHaveBeenCalledTimes(2);
  });

  test('holding into a wall still plays it once', () => {
    const p = makePlayer();
    for (let i = 0; i < 40; i++) {               // ~640 ms held, no step succeeds
      Player.prototype.handleMove.call(p, 'UP');
      now += 16;
    }
    expect(playSfx).toHaveBeenCalledTimes(1);
    expect(playSfx).toHaveBeenCalledWith(p.config.scene, 'movement_blocked');
  });
});
