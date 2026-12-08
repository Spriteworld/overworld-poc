jest.mock('../../utilities/safeSetPosition.js', () => ({
  safeSetPosition: jest.fn(() => Promise.resolve()),
}));

import character from './character.js';
import { safeSetPosition } from '../../utilities/safeSetPosition.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeChar(id, extra = {}) {
  return {
    config: { id },
    x: 100,
    y: 200,
    width: 32,
    look: jest.fn(),
    setMovementBehavior: jest.fn(),
    ...extra,
  };
}

function makeGridEngine({ known = [], positions = {} } = {}) {
  return {
    hasCharacter: jest.fn(id => known.includes(id)),
    getPosition:  jest.fn(id => positions[id]),
  };
}

function makeSprite() {
  const sprite = {
    setDepth:  jest.fn(() => sprite),
    setOrigin: jest.fn(() => sprite),
    play:      jest.fn(),
    destroy:   jest.fn(),
  };
  return sprite;
}

function makeScene({ chars = [], ge } = {}) {
  const sprite = makeSprite();
  const delayed = [];
  return {
    characters: new Map(chars.map(c => [c.config.id, c])),
    gridEngine: ge,
    anims: {
      exists: jest.fn(() => false),
      create: jest.fn(),
      generateFrameNumbers: jest.fn(() => ['frames']),
    },
    add:  { sprite: jest.fn(() => sprite) },
    time: { delayedCall: jest.fn((ms, fn) => delayed.push({ ms, fn })) },
    sprite,
    delayed,
  };
}

function makeRunner(scene, knockback = { dx: 1, dy: 0 }) {
  return {
    _scene: scene,
    _step:  jest.fn(),
    _resolveKnockbackDirection: jest.fn(() => knockback),
  };
}

const flush = () => new Promise(r => setTimeout(r, 0));

let warnSpy;
let logSpy;
beforeEach(() => {
  jest.clearAllMocks();
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  logSpy  = jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
  logSpy.mockRestore();
});

// ─── look / look-npc ──────────────────────────────────────────────────────────

describe('look', () => {
  test('turns the player by default', () => {
    const player = makeChar('player');
    const runner = makeRunner(makeScene({ chars: [player], ge: makeGridEngine({ known: ['player'] }) }));
    character.look(runner, { direction: 'up' });
    expect(player.look).toHaveBeenCalledWith('up');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('resolves an npc target by its exact id only (no npc_ prefix guessing)', () => {
    const npc    = makeChar('npc_bob');
    const runner = makeRunner(makeScene({ chars: [npc], ge: makeGridEngine({ known: ['npc_bob'] }) }));
    const warn   = jest.spyOn(console, 'warn').mockImplementation(() => {});
    character.look(runner, { target: 'npc_bob', direction: 'left' });
    character.look(runner, { target: 'bob', direction: 'right' });
    expect(npc.look.mock.calls).toEqual([['left']]);
    expect(runner._step).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test('works before gridEngine exists', () => {
    const npc    = makeChar('bob');
    const runner = makeRunner(makeScene({ chars: [npc] }));
    character.look(runner, { target: 'bob', direction: 'down' });
    expect(npc.look).toHaveBeenCalledWith('down');
  });

  test('warns but still steps when the character is missing or unknown to gridEngine', () => {
    const npc    = makeChar('bob');
    const runner = makeRunner(makeScene({ chars: [npc], ge: makeGridEngine({ known: [] }) }));
    character.look(runner, { target: 'bob', direction: 'down' });
    character.look(runner, { target: 'ghost', direction: 'down' });
    expect(npc.look).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(runner._step).toHaveBeenCalledTimes(2);
  });

  test('look-npc is an alias for look', () => {
    expect(character['look-npc']).toBe(character.look);
  });
});

// ─── face_char ────────────────────────────────────────────────────────────────

describe('face_char', () => {
  function setup(bobPos, amyPos) {
    const bob   = makeChar('bob');
    const ge    = makeGridEngine({
      known: ['bob', 'amy', 'player'],
      positions: { bob: bobPos, amy: amyPos, player: amyPos },
    });
    const scene = makeScene({ chars: [bob], ge });
    return { bob, runner: makeRunner(scene) };
  }

  test.each([
    [{ x: 5, y: 5 }, { x: 8, y: 6 }, 'right'],
    [{ x: 5, y: 5 }, { x: 1, y: 4 }, 'left'],
    [{ x: 5, y: 5 }, { x: 5, y: 9 }, 'down'],
    [{ x: 5, y: 5 }, { x: 6, y: 1 }, 'up'],
    // Diagonal tie: horizontal wins.
    [{ x: 5, y: 5 }, { x: 3, y: 3 }, 'left'],
  ])('char at %o facing char at %o looks %s', (bobPos, amyPos, expected) => {
    const { bob, runner } = setup(bobPos, amyPos);
    character.face_char(runner, { character1: 'bob', character2: 'amy' });
    expect(bob.look).toHaveBeenCalledWith(expected);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('resolves character2 by its exact id (player)', () => {
    const { bob, runner } = setup({ x: 0, y: 0 }, { x: 0, y: 3 });
    character.face_char(runner, { character1: 'bob', character2: 'player' });
    expect(bob.look).toHaveBeenCalledWith('down');
  });

  test('warns and steps when character2 is unknown', () => {
    const { bob, runner } = setup({ x: 0, y: 0 }, { x: 1, y: 0 });
    character.face_char(runner, { character1: 'bob', character2: 'ghost' });
    expect(bob.look).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('warns and steps when character1 is missing', () => {
    const { runner } = setup({ x: 0, y: 0 }, { x: 1, y: 0 });
    character.face_char(runner, { character1: 'ghost', character2: 'amy' });
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('warns and steps without a gridEngine', () => {
    const bob    = makeChar('bob');
    const runner = makeRunner(makeScene({ chars: [bob] }));
    character.face_char(runner, { character1: 'bob', character2: 'amy' });
    expect(bob.look).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── movement_behavior ────────────────────────────────────────────────────────

describe('movement_behavior', () => {
  function setup() {
    const npc = makeChar('bob');
    return { npc, runner: makeRunner(makeScene({ chars: [npc] })) };
  }

  test('follow defaults its target to the player', () => {
    const { npc, runner } = setup();
    character.movement_behavior(runner, { character1: 'bob', value: 'follow' });
    expect(npc.setMovementBehavior).toHaveBeenCalledWith('follow', 'player');
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(logSpy).not.toHaveBeenCalled();
  });

  test('other behaviours default their target to none', () => {
    const { npc, runner } = setup();
    character.movement_behavior(runner, { character1: 'bob', value: 'random' });
    expect(npc.setMovementBehavior).toHaveBeenCalledWith('random', 'none');
  });

  test('an explicit character2 is passed as the target', () => {
    const { npc, runner } = setup();
    character.movement_behavior(runner, { character1: 'bob', value: 'follow', character2: 'amy' });
    expect(npc.setMovementBehavior).toHaveBeenCalledWith('follow', 'amy');
  });

  test('warns and steps for a missing character', () => {
    const { runner } = setup();
    character.movement_behavior(runner, { character1: 'ghost', value: 'follow' });
    expect(warnSpy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── show_exclamation ─────────────────────────────────────────────────────────

describe('show_exclamation', () => {
  function setup(extra) {
    const player = makeChar('player', extra);
    const scene  = makeScene({ chars: [player], ge: makeGridEngine({ known: ['player'] }) });
    return { player, scene, runner: makeRunner(scene) };
  }

  test('creates the animation once, shows the sprite above the character, and steps after 700ms', () => {
    const { scene, runner } = setup();
    character.show_exclamation(runner, {});

    expect(scene.anims.create).toHaveBeenCalledWith({
      key: 'trainer-spotted',
      frames: ['frames'],
      frameRate: 10,
    });
    expect(scene.anims.generateFrameNumbers).toHaveBeenCalledWith('animation', { start: 21, end: 24 });
    // Centred horizontally on the character, just above its top edge.
    expect(scene.add.sprite).toHaveBeenCalledWith(116, 198, 'animation', 21);
    expect(scene.sprite.setDepth).toHaveBeenCalledWith(9999);
    expect(scene.sprite.setOrigin).toHaveBeenCalledWith(0.5, 1);
    expect(scene.sprite.play).toHaveBeenCalledWith('trainer-spotted');

    expect(runner._step).not.toHaveBeenCalled();
    expect(scene.delayed[0].ms).toBe(700);
    scene.delayed[0].fn();
    expect(scene.sprite.destroy).toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('reuses an existing animation', () => {
    const { scene, runner } = setup();
    scene.anims.exists.mockReturnValue(true);
    character.show_exclamation(runner, {});
    expect(scene.anims.create).not.toHaveBeenCalled();
    expect(scene.sprite.play).toHaveBeenCalledWith('trainer-spotted');
  });

  test('targets an npc by its exact id', () => {
    const npc    = makeChar('bob', { x: 0, y: 64, width: 64 });
    const scene  = makeScene({ chars: [npc], ge: makeGridEngine({ known: ['bob'] }) });
    character.show_exclamation(makeRunner(scene), { target: 'bob' });
    expect(scene.add.sprite).toHaveBeenCalledWith(32, 62, 'animation', 21);
  });

  test('steps immediately when the target is missing or unknown to gridEngine', () => {
    const { scene, runner } = setup();
    character.show_exclamation(runner, { target: 'ghost' });
    scene.gridEngine.hasCharacter.mockReturnValue(false);
    character.show_exclamation(runner, {});
    expect(scene.add.sprite).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(2);
  });
});

// ─── knockback ────────────────────────────────────────────────────────────────

describe('knockback', () => {
  function setup({ known = ['player', 'bob'], positions = { player: { x: 5, y: 5 } }, dir } = {}) {
    const player = makeChar('player');
    const scene  = makeScene({ chars: [player], ge: makeGridEngine({ known, positions }) });
    return { player, scene, runner: makeRunner(scene, dir) };
  }

  test('pushes the player one tile away from the player by default, then steps', async () => {
    const { player, scene, runner } = setup({ dir: { dx: 0, dy: 1 } });
    character.knockback(runner, {});
    expect(runner._resolveKnockbackDirection).toHaveBeenCalledWith('away_from_player', 'player', undefined);
    expect(safeSetPosition).toHaveBeenCalledWith(scene, 'player', { x: 5, y: 6 }, undefined, { sprite: player });
    expect(runner._step).not.toHaveBeenCalled();
    await flush();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('honours tiles, direction and source', () => {
    const { runner } = setup({ dir: { dx: -1, dy: 0 } });
    character.knockback(runner, { direction: 'away_from', source: 'bob', tiles: 3 });
    expect(runner._resolveKnockbackDirection).toHaveBeenCalledWith('away_from', 'player', 'bob');
    expect(safeSetPosition.mock.calls[0][2]).toEqual({ x: 2, y: 5 });
  });

  test('steps without moving when there is no gridEngine', () => {
    const player = makeChar('player');
    const runner = makeRunner(makeScene({ chars: [player] }));
    character.knockback(runner, {});
    expect(safeSetPosition).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('steps without moving when the target is unknown or has no position', () => {
    const { runner } = setup({ positions: {} });
    character.knockback(runner, { target: 'ghost' });
    character.knockback(runner, { target: 'bob' });
    expect(safeSetPosition).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(2);
  });

  test('knocks back an npc addressed by its exact id', () => {
    const npc    = makeChar('bob');
    const scene  = makeScene({
      chars: [npc],
      ge: makeGridEngine({ known: ['bob'], positions: { bob: { x: 1, y: 1 } } }),
    });
    const runner = makeRunner(scene, { dx: 0, dy: -1 });
    character.knockback(runner, { target: 'bob' });
    expect(runner._resolveKnockbackDirection).toHaveBeenCalledWith('away_from_player', 'bob', undefined);
    expect(safeSetPosition).toHaveBeenCalledWith(scene, 'bob', { x: 1, y: 0 }, undefined, { sprite: npc });
  });

  test('still steps (with a warning) when the teleport fails', async () => {
    const { runner } = setup({ dir: { dx: 1, dy: 0 } });
    safeSetPosition.mockReturnValueOnce(Promise.reject(new Error('boom')));
    character.knockback(runner, {});
    await flush();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('knockback'), expect.any(Error));
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('knocks back an npc addressed by its gridEngine id', () => {
    const npc    = makeChar('bob');
    const scene  = makeScene({
      chars: [npc],
      ge: makeGridEngine({ known: ['bob'], positions: { bob: { x: 1, y: 1 } } }),
    });
    character.knockback(makeRunner(scene, { dx: 1, dy: 0 }), { target: 'bob' });
    expect(safeSetPosition).toHaveBeenCalledWith(scene, 'bob', { x: 2, y: 1 }, undefined, { sprite: npc });
  });
});
