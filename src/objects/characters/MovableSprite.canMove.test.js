import MovableSprite from './MovableSprite.js';

// Stub `this` for MovableSprite.prototype.canMove. Skyland-like row: the player is on the bridge at (24,15);
// (25,15) is open on the bridge but blocked on the ground below it.
function makeSprite({ layer = 'bridge', transitions = {} } = {}) {
  const blocked = { ground: new Set(['25,15']), bridge: new Set(['22,15']) };
  return {
    config: { id: 'player', 'char-layer': 'ground' },
    getPosInDirection: () => ({ x: 25, y: 15 }),
    gridengine: {
      hasCharacter: () => true,
      getCharLayer: () => layer,
      getTransition: (p, from) => transitions[`${p.x},${p.y},${from}`],
      isBlocked: (p, l) => blocked[l].has(`${p.x},${p.y}`),
    },
  };
}

describe('MovableSprite.canMove', () => {
  test('checks the current character layer, not the spawn layer', () => {
    expect(MovableSprite.prototype.canMove.call(makeSprite(), 'RIGHT')).toBe(true);
  });

  test('checks the layer a transition on the target tile leads to', () => {
    const s = makeSprite({ layer: 'ground', transitions: { '25,15,ground': 'bridge' } });
    expect(MovableSprite.prototype.canMove.call(s, 'RIGHT')).toBe(true);
  });

  test('blocked on the current layer with no transition', () => {
    expect(MovableSprite.prototype.canMove.call(makeSprite({ layer: 'ground' }), 'RIGHT')).toBe(false);
  });
});
