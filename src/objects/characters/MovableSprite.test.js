import MovableSprite from './MovableSprite.js';

// ─── Scene / GridEngine factory ───────────────────────────────────────────────

function makeGridEngine(pos = { x: 0, y: 0 }) {
  return {
    addCharacter:    jest.fn(),
    removeCharacter: jest.fn(),
    hasCharacter:    jest.fn(() => true),
    move:            jest.fn(),
    moveTo:          jest.fn(),
    isMoving:        jest.fn(() => false),
    stopMovement:    jest.fn(),
    getPosition:     jest.fn(() => pos),
    getFacingDirection: jest.fn(() => 'down'),
    getFacingPosition:  jest.fn(() => pos),
    turnTowards:     jest.fn(),
    isBlocked:       jest.fn(() => false),
  };
}

function makeSprite(pos = { x: 0, y: 0 }) {
  const gridEngine = makeGridEngine(pos);
  const scene = { gridEngine };
  const sprite = new MovableSprite({ scene, id: 'test', x: pos.x, y: pos.y, texture: 't' });
  return { sprite, gridEngine, scene };
}

// ─── remove ───────────────────────────────────────────────────────────────────

describe('MovableSprite.remove', () => {
  test('calls gridengine.removeCharacter with the character id', () => {
    const gridEngine = makeGridEngine();
    const scene = { gridEngine };
    const sprite = new MovableSprite({ scene, id: 'hero', x: 0, y: 0, texture: 't' });

    sprite.remove();

    expect(gridEngine.removeCharacter).toHaveBeenCalledWith('hero');
  });

  test('does not throw', () => {
    const { sprite } = makeSprite();
    expect(() => sprite.remove()).not.toThrow();
  });
});
