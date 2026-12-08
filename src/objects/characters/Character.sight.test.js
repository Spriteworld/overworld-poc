import Character from './Character.js';

// Stub `this` for Character.prototype.canSeeCharacter: a trainer looking up with the player as its target.
function makeTrainer() {
  const playerRect = { x: 65, y: 185 };
  const scene = {
    _tileSeq: 0,
    getMapFlag: () => true,
    characters: new Map([['player', { characterRect: playerRect }]]),
  };
  return {
    playerRect,
    scene: { game: { config: { debug: { noTrainerSight: false, tests: {} } } } },
    config: { scene, 'seen-radius': 4, 'seen-character': 'player', id: 'trainer_a' },
    gridengine: { hasCharacter: () => true },
    getFacingDirection: () => 'up',
    _sightCheckDir: jest.fn(() => false),
    _lastSightSeq: -1,
    seenRect: {},
    rectColor: { selected: 1, normal: 0 },
  };
}

describe('Character sight check cache', () => {
  test('nothing moved: the cast runs once', () => {
    const t = makeTrainer();
    Character.prototype.canSeeCharacter.call(t);
    Character.prototype.canSeeCharacter.call(t);
    expect(t._sightCheckDir).toHaveBeenCalledTimes(1);
  });

  test('the target finishes a step (rect moves, no new tile change): the cast runs again', () => {
    // GameMap._tileSeq bumps when a step starts, while the player's rect is still on the old tile. The rect only
    // reaches the new tile when the step ends, so the cast must re-run then or a player walking into sight is
    // never seen.
    const t = makeTrainer();
    t.config.scene._tileSeq = 1;
    Character.prototype.canSeeCharacter.call(t);
    t.playerRect.y -= 32;
    Character.prototype.canSeeCharacter.call(t);
    expect(t._sightCheckDir).toHaveBeenCalledTimes(2);
  });

  test('seen: the can-see callback fires', () => {
    const t = makeTrainer();
    const seen = jest.fn();
    t.config['event-can-see-character'] = seen;
    t._sightCheckDir.mockReturnValue(true);
    Character.prototype.canSeeCharacter.call(t);
    expect(seen).toHaveBeenCalledWith('trainer_a');
  });
});
