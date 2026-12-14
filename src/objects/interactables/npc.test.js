jest.mock('../../store/index.js', () => {
  const state = { game: { gameFlags: {} } };
  return {
    __esModule: true,
    default: {
      state,
      commit: jest.fn((type, payload) => {
        if (type === 'game/PATCH_FLAGS') Object.assign(state.game.gameFlags, payload);
      }),
    },
  };
});

jest.mock('@Objects', () => ({
  Tile: { WIDTH: 32, HEIGHT: 32 },
  NPC: jest.fn().mockImplementation(function (def) {
    this.config  = def;
    this._facing = 'down';
    this.setTexture         = jest.fn();
    this.characterDef       = jest.fn(() => ({ id: def.id }));
    this.getFacingDirection = jest.fn(() => this._facing);
    this.look               = jest.fn(dir => { this._facing = dir; });
    this.stopSpin           = jest.fn();
    this.stopMove           = jest.fn();
    this.move               = jest.fn();
  }),
}));

jest.mock('../../utilities/ScriptRunner.js', () => {
  const run  = jest.fn();
  const Ctor = jest.fn(() => ({ run }));
  Ctor._run = run;
  return { __esModule: true, default: Ctor };
});

jest.mock('@Tileset', () => ({ __esModule: true, default: { sprites: {} } }));

import Phaser from 'phaser';
import Npcs from './npc.js';
import { NPC } from '@Objects';
import ScriptRunner from '../../utilities/ScriptRunner.js';
import store from '../../store/index.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;
const SCRIPT = [{ cmd: 'text', text: 'Technology is incredible!' }];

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

/** A Phaser group stand-in that emits add/remove like the real one. */
function makeGroup() {
  const g = new Phaser.Events.EventEmitter();
  const children = [];
  g.setName     = jest.fn();
  g.getChildren = () => children;
  g.add    = (c) => { children.push(c); g.emit('add', g, c); };
  g.remove = (c) => { children.splice(children.indexOf(c), 1); g.emit('remove', g, c); };
  return g;
}

/** Tiled object with an array of { name, value } properties. */
function npcObj(name, x, y, props = {}) {
  return {
    name,
    type: 'npc',
    x: x * TS,
    y: y * TS,
    properties: Object.entries({ 'overworld-texture': 'oldman', script: SCRIPT, ...props })
      .map(([n, value]) => ({ name: n, value })),
  };
}

function makeScene({ objs = [], textures = true } = {}) {
  const events        = new Phaser.Events.EventEmitter();
  const moveStarted   = makeSubject();
  const moveFinished  = makeSubject();
  const positions     = new Map();
  const characters    = new Map();
  const player        = { getOppositeFacingDirection: jest.fn(() => 'up') };
  characters.set('player', player);

  const scene = {
    game:    { events, config: { tilemap: {}, debug: { console: {} } } },
    config:  {},
    mapVars: {},
    add:     { group: () => makeGroup() },
    anims: {
      exists:               jest.fn(() => false),
      create:               jest.fn(),
      generateFrameNumbers: jest.fn(() => []),
    },
    textures:            { exists: jest.fn(() => textures) },
    findInteractions:    jest.fn(type => (type === 'npc' ? objs : [])),
    getPropertyFromTile: (obj, name) => obj?.properties?.find(p => p.name === name)?.value,
    // Mirror what GameMap does: the NPC becomes a character keyed by its id.
    interactTile:        jest.fn(),
    characters,
    gridEngine: {
      movementStarted:        () => moveStarted,
      positionChangeFinished: () => moveFinished,
      hasCharacter:           jest.fn(id => characters.has(id)),
      getPosition:            jest.fn(id => positions.get(id)),
      addCharacter:           jest.fn(),
    },
    ge_init: false,
    _player:       player,
    _positions:    positions,
    _moveStarted:  moveStarted,
    _moveFinished: moveFinished,
  };
  return scene;
}

/** Init + event the NPC interactable; each NPC is registered as a character at its tile. */
function setup(sceneOpts) {
  const scene = makeScene(sceneOpts);
  const npcs  = new Npcs(scene);
  npcs.init();
  scene.npcs.getChildren().forEach(n => {
    scene.characters.set(n.config.id, n);
    scene._positions.set(n.config.id, { x: n.config.x, y: n.config.y });
  });
  npcs.event();
  return { scene, npcs, list: scene.npcs.getChildren() };
}

/** The tile object GameMap hands to interact-with-obj for an NPC. */
const tileFor = (npc) => ({ obj: { ...npc.config } });

beforeEach(() => {
  store.state.game.gameFlags = {};
  store.commit.mockClear();
  NPC.mockClear();
  ScriptRunner.mockClear();
  ScriptRunner._run.mockClear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ─── init ─────────────────────────────────────────────────────────────────────

describe('NPC init', () => {
  // Map NPCs keep their bare Tiled name as id (init passes id: npc.name; addToScene defaults the id to the name too).
  test('creates one NPC per map object at its tile position', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4), npcObj('mom', 6, 1)] });

    expect(list).toHaveLength(2);
    expect(scene.npcs.setName).toHaveBeenCalledWith('npcs');
    expect(NPC.mock.calls[0][0]).toMatchObject({ id: 'oak', name: 'oak', type: 'npc', texture: 'oldman', x: 3, y: 4 });
  });

  test('registers each NPC as an interact tile', () => {
    const { scene } = setup({ objs: [npcObj('oak', 3, 4)] });
    expect(scene.interactTile).toHaveBeenCalledWith(
      scene.game.config.tilemap,
      expect.objectContaining({ id: 'oak', type: 'npc' }),
      0x000000,
    );
  });

  test('NPCs never have sight, whatever the map says', () => {
    setup({ objs: [npcObj('oak', 0, 0, { 'seen-character': 'player', 'seen-radius': 4 })] });

    const def = NPC.mock.calls[0][0];
    expect(def['seen-character']).toBe('');
    expect(def['seen-radius']).toBe(0);
  });

  test('map properties are copied onto the NPC config', () => {
    setup({ objs: [npcObj('oak', 0, 0, { 'script-repeatable': true })] });
    expect(NPC.mock.calls[0][0]['script-repeatable']).toBe(true);
  });

  test('movement-behavior spinner turns on spin', () => {
    setup({ objs: [npcObj('a', 0, 0, { 'movement-behavior': 'spinner' })] });
    expect(NPC.mock.calls[0][0].spin).toBe(true);
  });

  test('movement-behavior follow follows the player by default', () => {
    setup({ objs: [npcObj('a', 0, 0, { 'movement-behavior': 'follow' }), npcObj('b', 1, 0, { 'movement-behavior': 'follow', 'follow-target': 'a' })] });

    expect(NPC.mock.calls[0][0]).toMatchObject({ follow: true, 'follow-target': 'player' });
    expect(NPC.mock.calls[1][0]).toMatchObject({ follow: true, 'follow-target': 'a' });
  });

  test('skips NPCs whose only_if fails', () => {
    store.state.game.gameFlags.oak_gone = true;
    const onlyIf = { type: 'flag', key: 'oak_gone', value: false };
    const { list } = setup({ objs: [npcObj('oak', 0, 0, { only_if: onlyIf }), npcObj('mom', 1, 0)] });

    expect(list.map(n => n.config.name)).toEqual(['mom']);
  });

  test('adds the NPC to GridEngine when it is already running', () => {
    const scene = makeScene({ objs: [npcObj('oak', 0, 0)] });
    scene.ge_init = true;
    new Npcs(scene).init();

    expect(scene.gridEngine.addCharacter).toHaveBeenCalledWith({ id: 'oak' });
  });

  test('falls back to the red sprite when the texture has no sprite path', () => {
    const { list } = setup({ objs: [npcObj('oak', 0, 0)], textures: false });

    expect(list[0].setTexture).toHaveBeenCalledWith('red');
    expect(console.warn).toHaveBeenCalledWith('Interactables::npc: no sprite path for texture', 'oldman');
  });

  test('creates the spin animation for a loaded texture once', () => {
    const scene = makeScene({ objs: [npcObj('a', 0, 0)] });
    scene.anims.exists.mockImplementation(key => key === 'oldman-spin');
    new Npcs(scene).init();
    expect(scene.anims.create).not.toHaveBeenCalled();
  });
});

// ─── talking to an NPC (Z) ────────────────────────────────────────────────────

describe('NPC interact', () => {
  test('runs its script, sets the talked-to flag and faces the player', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4)] });
    const npc = list[0];

    scene.game.events.emit('interact-with-obj', tileFor(npc));

    expect(npc.look).toHaveBeenCalledWith('up');
    expect(npc.stopSpin).toHaveBeenCalledWith(true);
    expect(npc.stopMove).toHaveBeenCalledWith(true);
    expect(store.state.game.gameFlags.npc_interacted_oak).toBe(true);
    expect(ScriptRunner).toHaveBeenCalledWith(scene, SCRIPT, { owner: 'oak' });
    expect(ScriptRunner.mock.calls[0][1]).not.toBe(SCRIPT); // a copy, so the runner cannot eat the map's list
    expect(ScriptRunner._run).toHaveBeenCalledTimes(1);
  });

  test('turns back to its original direction when the script finishes', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4)] });
    const npc = list[0];
    npc._facing = 'left';

    scene.game.events.emit('interact-with-obj', tileFor(npc));
    ScriptRunner._run.mock.calls[0][0]();

    expect(npc.look).toHaveBeenLastCalledWith('left');
  });

  test('does not turn back if the NPC left GridEngine during the script', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4)] });
    const npc = list[0];
    npc._facing = 'left';

    scene.game.events.emit('interact-with-obj', tileFor(npc));
    scene.characters.delete('oak');
    ScriptRunner._run.mock.calls[0][0]();

    expect(npc.look).toHaveBeenLastCalledWith('up');
  });

  test('a non-repeatable script runs only once', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4)] });
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));

    expect(ScriptRunner._run).toHaveBeenCalledTimes(1);
    expect(list[0].stopSpin).toHaveBeenCalledTimes(1);
  });

  test('a script-repeatable script runs every time', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4, { 'script-repeatable': true })] });
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));

    expect(ScriptRunner._run).toHaveBeenCalledTimes(2);
  });

  test('a failing only_if blocks the script', () => {
    const onlyIf = { type: 'flag', key: 'got_parcel', value: true };
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4)] });
    // only_if is read from the tile at interact time, after the NPC was spawned.
    const tile = tileFor(list[0]);
    tile.obj.properties = [...tile.obj.properties, { name: 'only_if', value: onlyIf }];

    scene.game.events.emit('interact-with-obj', tile);
    expect(ScriptRunner).not.toHaveBeenCalled();
    expect(store.commit).not.toHaveBeenCalled();

    store.state.game.gameFlags.got_parcel = true;
    scene.game.events.emit('interact-with-obj', tile);
    expect(ScriptRunner).toHaveBeenCalledTimes(1);
  });

  test('an NPC with only text says it, every time', () => {
    const { scene, list } = setup({ objs: [npcObj('boy', 3, 4)] });
    const tile = tileFor(list[0]);
    tile.obj.properties = [...tile.obj.properties.filter(p => p.name !== 'script'), { name: 'text', value: 'See those ledges?' }];

    scene.game.events.emit('interact-with-obj', tile);
    scene.game.events.emit('interact-with-obj', tile);
    expect(ScriptRunner).toHaveBeenCalledWith(scene, [{ cmd: 'text', text: 'See those ledges?' }], { owner: 'boy' });
    expect(ScriptRunner._run).toHaveBeenCalledTimes(2);
    expect(list[0].look).toHaveBeenCalledWith('up');
  });

  test('an NPC with neither a script nor text warns and does nothing', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4, { script: undefined })] });
    const tile = tileFor(list[0]);
    tile.obj.properties = tile.obj.properties.filter(p => p.name !== 'script');

    scene.game.events.emit('interact-with-obj', tile);
    expect(console.warn).toHaveBeenCalledWith('[NPC] No script or text for NPC "oak"');
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('an enter-triggered NPC ignores Z', () => {
    const { scene, list } = setup({ objs: [npcObj('oak', 3, 4, { 'script-trigger': 'enter' })] });
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));

    expect(list[0].look).not.toHaveBeenCalled();
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('other object types are ignored', () => {
    const { scene } = setup({ objs: [npcObj('oak', 3, 4)] });
    scene.game.events.emit('interact-with-obj', { obj: { type: 'sign', name: 'oak' } });
    expect(ScriptRunner).not.toHaveBeenCalled();
  });
});

// ─── match-movement / mirror-move ─────────────────────────────────────────────

describe('NPC mirroring', () => {
  test('match-movement copies the player step', () => {
    const { scene, list } = setup({ objs: [npcObj('a', 0, 0, { 'movement-behavior': 'match-movement' })] });
    scene._moveStarted.next({ charId: 'player', direction: 'left' });
    expect(list[0].move).toHaveBeenCalledWith('left');
  });

  test('mirror-move steps the opposite way', () => {
    const { scene, list } = setup({ objs: [npcObj('a', 0, 0, { 'movement-behavior': 'mirror-move' })] });
    scene._moveStarted.next({ charId: 'player', direction: 'up' });
    expect(list[0].move).toHaveBeenCalledWith('down');
  });

  test('NPCs with no movement-behavior stand still', () => {
    const { scene, list } = setup({ objs: [npcObj('a', 0, 0), npcObj('b', 1, 0, { 'movement-behavior': 'none' })] });
    scene._moveStarted.next({ charId: 'player', direction: 'up' });
    list.forEach(n => expect(n.move).not.toHaveBeenCalled());
  });

  test('other characters moving are ignored when nobody mirrors them', () => {
    const { scene, list } = setup({ objs: [npcObj('a', 0, 0, { 'movement-behavior': 'match-movement' })] });
    scene._moveStarted.next({ charId: 'someone', direction: 'up' });
    expect(list[0].move).not.toHaveBeenCalled();
  });

  test('mirror-target makes an NPC copy another character instead of the player', () => {
    const { scene, list } = setup({ objs: [
      npcObj('leader', 0, 0),
      npcObj('copy', 1, 0, { 'movement-behavior': 'match-movement', 'mirror-target': 'leader' }),
    ] });
    const copy = list[1];

    scene._moveStarted.next({ charId: 'player', direction: 'up' });
    expect(copy.move).not.toHaveBeenCalled();

    scene._moveStarted.next({ charId: 'leader', direction: 'right' });
    expect(copy.move).toHaveBeenCalledWith('right');
  });

  test('an NPC not in GridEngine is not moved', () => {
    const { scene, list } = setup({ objs: [npcObj('a', 0, 0, { 'movement-behavior': 'match-movement' })] });
    scene.characters.delete('a');
    scene._moveStarted.next({ charId: 'player', direction: 'up' });
    expect(list[0].move).not.toHaveBeenCalled();
  });

  test('addToScene without an id uses the name as the id', () => {
    const { scene, npcs } = setup({ objs: [] });
    const npc = npcs.addToScene('extra', 'oldman', { x: 1, y: 1 }, { scene });
    expect(npc.config.id).toBe('extra');
  });

  test('a mirror-target NPC added later is picked up', () => {
    const { scene, npcs, list } = setup({ objs: [npcObj('leader', 0, 0)] });
    const late = npcs.addToScene('copy', 'oldman', { x: 2, y: 0 }, {
      id: 'copy', scene, 'movement-behavior': 'mirror-move', 'mirror-target': 'leader',
    });
    scene.characters.set(late.config.id, late);

    scene._moveStarted.next({ charId: 'leader', direction: 'left' });
    expect(late.move).toHaveBeenCalledWith('right');
    expect(list).toContain(late);
  });
});

// ─── script-trigger: enter ────────────────────────────────────────────────────

describe('NPC enter trigger', () => {
  test('the player stepping onto the NPC tile runs its script', () => {
    const { scene } = setup({ objs: [npcObj('ghost', 4, 2, { 'script-trigger': 'enter' })] });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 2 } });

    expect(ScriptRunner).toHaveBeenCalledWith(scene, SCRIPT, { owner: 'ghost' });
    expect(ScriptRunner._run).toHaveBeenCalledTimes(1);
  });

  test('stepping onto another tile does nothing', () => {
    const { scene } = setup({ objs: [npcObj('ghost', 4, 2, { 'script-trigger': 'enter' })] });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 3 } });
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('other characters entering the tile do nothing', () => {
    const { scene } = setup({ objs: [npcObj('ghost', 4, 2, { 'script-trigger': 'enter' })] });
    scene._moveFinished.next({ charId: 'someone', enterTile: { x: 4, y: 2 } });
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('interact-triggered NPCs do not fire on enter', () => {
    const { scene } = setup({ objs: [npcObj('oak', 4, 2)] });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 2 } });
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('a failing only_if blocks the enter script', () => {
    const onlyIf = { type: 'flag', key: 'seen_ghost', value: false };
    const { scene, list } = setup({ objs: [npcObj('ghost', 4, 2, { 'script-trigger': 'enter' })] });
    list[0].config.properties.push({ name: 'only_if', value: onlyIf });
    store.state.game.gameFlags.seen_ghost = true;

    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 2 } });
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('the enter script repeats each time the tile is entered', () => {
    const { scene } = setup({ objs: [npcObj('ghost', 4, 2, { 'script-trigger': 'enter' })] });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 2 } });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 2 } });
    expect(ScriptRunner._run).toHaveBeenCalledTimes(2);
  });
});

// ─── destroy ──────────────────────────────────────────────────────────────────

describe('NPC destroy', () => {
  test('stops listening to interact, movement and group changes', () => {
    const { scene, npcs } = setup({ objs: [npcObj('a', 0, 0)] });
    expect(scene._moveStarted.size).toBe(1);
    expect(scene._moveFinished.size).toBe(1);

    npcs.destroy();

    expect(scene.game.events.listenerCount('interact-with-obj')).toBe(0);
    expect(scene._moveStarted.size).toBe(0);
    expect(scene._moveFinished.size).toBe(0);
    expect(scene.npcs.listenerCount('add')).toBe(0);
    expect(scene.npcs.listenerCount('remove')).toBe(0);
  });
});
