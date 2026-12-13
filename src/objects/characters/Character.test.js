import Phaser from 'phaser';
import Character from './Character.js';

// ─── Scene factory ────────────────────────────────────────────────────────────

function makeScene() {
  const gameEvents = new Phaser.Events.EventEmitter();

  function makeRect() {
    return {
      x: 0, y: 0,
      setOrigin:  jest.fn().mockReturnThis(),
      setName:    jest.fn().mockReturnThis(),
      setVisible: jest.fn().mockReturnThis(),
    };
  }

  return {
    characters: new Map(),
    game: {
      events: gameEvents,
      config: {
        debug: {
          console:   { character: false },
          tests:     { rectOutlines: false },
          stateMachine: false,
        },
      },
    },
    gridEngine: {
      addCharacter: jest.fn(),
    },
    add: {
      existing:  jest.fn(),
      rectangle: jest.fn(makeRect),
    },
    addCharacter: jest.fn(),
  };
}

function makeCharacter(scene, overrides = {}) {
  return new Character({
    scene,
    id:      'npc1',
    x:       0,
    y:       0,
    texture: 'red',
    spin:    true,
    ...overrides,
  });
}

// ─── stopSpin / startSpin listener behaviour ──────────────────────────────────

describe('Character.stopSpin listener behaviour', () => {
  test('startSpin is called when textbox-disable fires after stopSpin(true)', () => {
    const scene = makeScene();
    const char = makeCharacter(scene);
    const spy = jest.spyOn(char, 'startSpin');

    char.stopSpin(true);
    scene.game.events.emit('textbox-disable');

    expect(spy).toHaveBeenCalledTimes(1);
  });

  test('startSpin fires only once — listener is removed after the first textbox-disable (once, not on)', () => {
    const scene = makeScene();
    const char = makeCharacter(scene);
    const spy = jest.spyOn(char, 'startSpin');

    char.stopSpin(true);

    scene.game.events.emit('textbox-disable'); // closes dialog → spin restarts
    scene.game.events.emit('textbox-disable'); // another unrelated textbox elsewhere

    expect(spy).toHaveBeenCalledTimes(1);      // must not fire a second time
  });

  test('startSpin fires once when stopSpin(false) is called — no listener is registered', () => {
    const scene = makeScene();
    const char = makeCharacter(scene);
    const spy = jest.spyOn(char, 'startSpin');

    char.stopSpin(false);
    scene.game.events.emit('textbox-disable');

    expect(spy).not.toHaveBeenCalled();
  });

  test('startSpin fires once per dialog even across multiple interactions', () => {
    const scene = makeScene();
    const char = makeCharacter(scene);
    const spy = jest.spyOn(char, 'startSpin');

    // First interaction
    char.stopSpin(true);
    scene.game.events.emit('textbox-disable');
    expect(spy).toHaveBeenCalledTimes(1);

    // Second interaction
    char.stopSpin(true);
    scene.game.events.emit('textbox-disable');
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

// ─── addAutoSpin: spin-directions ─────────────────────────────────────────────

describe('Character.addAutoSpin spin-directions', () => {
  // Capture the list addAutoSpin picks from (the Phaser mock's pick is fixed).
  function pickedFrom(overrides) {
    const char = makeCharacter(makeScene(), overrides);
    char.initalCreation = false;
    char.look = jest.fn();
    const spy = jest.spyOn(Phaser.Math.RND, 'pick');
    char.addAutoSpin(1000);
    const arr = spy.mock.calls[0][0];
    spy.mockRestore();
    return arr;
  }

  test('only turns to the listed directions', () => {
    expect(pickedFrom({ 'spin-directions': 'down, up' })).toEqual(['DOWN', 'UP']);
  });

  test('turns all four ways when spin-directions is empty or unknown', () => {
    expect(pickedFrom({ 'spin-directions': '' })).toHaveLength(4);
    expect(pickedFrom({ 'spin-directions': 'sideways' })).toHaveLength(4);
  });
});

// ─── Breadcrumb follow ───────────────────────────────────────────────────────

describe('Character breadcrumb follow', () => {
  function setup() {
    const scene = makeScene();
    let onStart = null;
    const speeds = { player: 8, Oak: 4 };
    const groups = { player: ['geDefault'] };
    scene.gridEngine = {
      addCharacter: jest.fn(),
      hasCharacter: () => true,
      getSpeed: (id) => speeds[id],
      setSpeed: jest.fn((id, v) => { speeds[id] = v; }),
      getCollisionGroups: (id) => groups[id],
      setCollisionGroups: jest.fn((id, g) => { groups[id] = g; }),
      moveTo: jest.fn(),
      stopMovement: jest.fn(),
      positionChangeStarted: () => ({ subscribe: (fn) => { onStart = fn; return { unsubscribe: () => { onStart = null; } }; } }),
    };
    const follower = makeCharacter(scene, { id: 'player', spin: false });
    return { ge: scene.gridEngine, follower, speeds, groups, start: (e) => onStart?.(e) };
  }

  test('steps onto the tile the leader leaves as the leader starts, at its speed, through its exit tile', () => {
    const { ge, follower, speeds, groups, start } = setup();
    follower.setMovementBehavior('follow', 'Oak');
    // GridEngine keeps the leader's exit tile blocked until its step ends: the follower collides with no one.
    expect(groups.player).toEqual([]);
    start({ charId: 'someoneElse', exitTile: { x: 9, y: 9 } });
    expect(ge.moveTo).not.toHaveBeenCalled();
    start({ charId: 'Oak', exitTile: { x: 3, y: 4 } });
    expect(speeds.player).toBe(4);
    expect(ge.moveTo).toHaveBeenCalledWith('player', { x: 3, y: 4 }, expect.any(Object));
  });

  test('stopping gives back the speed and collision groups, and steps no more', () => {
    const { ge, follower, speeds, groups, start } = setup();
    follower.setMovementBehavior('follow', 'Oak');
    start({ charId: 'Oak', exitTile: { x: 3, y: 4 } });
    follower.setMovementBehavior('none');
    expect(speeds.player).toBe(8);
    expect(groups.player).toEqual(['geDefault']);
    expect(ge.stopMovement).toHaveBeenCalledWith('player');
    ge.moveTo.mockClear();
    start({ charId: 'Oak', exitTile: { x: 3, y: 5 } });
    expect(ge.moveTo).not.toHaveBeenCalled();
  });
});
