jest.mock('@Utilities', () => {
  const actual = jest.requireActual('@Utilities');
  return { ...actual, getInputManager: jest.fn() };
});

import { getInputManager, Action } from '@Utilities';
import Player from './Player.js';

// Stub `this` for Player.prototype.idleOnUpdate.
function makePlayer(input) {
  return {
    config: { scene: { registry: { get: (k) => (k === 'player_input' ? input : undefined) } } },
    stateMachine: { setState: jest.fn() },
    stateDef: { MOVE: 'move' },
    getFacingDirection: () => 'down',
    look: jest.fn(),
    updateCharacterRect: jest.fn(),
    handleInteractables: jest.fn(),
  };
}

describe('Player idle input while a menu is open', () => {
  beforeEach(() => {
    // UP held: what pressing up in the pause menu looks like to the player.
    getInputManager.mockReturnValue({ isDown: (a) => a === Action.UP });
  });

  test('menu open (player_input false): no turn, no move', () => {
    const p = makePlayer(false);
    Player.prototype.idleOnUpdate.call(p);
    expect(p.look).not.toHaveBeenCalled();
    expect(p.stateMachine.setState).not.toHaveBeenCalled();
    expect(p.updateCharacterRect).toHaveBeenCalled();
  });

  test('menu closed: holding a direction turns and starts moving', () => {
    const p = makePlayer(true);
    Player.prototype.idleOnUpdate.call(p);
    expect(p.look).toHaveBeenCalledWith('up');
    expect(p.stateMachine.setState).toHaveBeenCalledWith('move');
  });
});
