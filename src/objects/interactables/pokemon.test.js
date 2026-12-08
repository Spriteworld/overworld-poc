jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { state: { game: { gameFlags: {} } } },
}));

jest.mock('@Objects', () => ({
  Tile: { WIDTH: 32, HEIGHT: 32 },
  PkmnOverworld: jest.fn().mockImplementation(function (def) {
    this.config  = def;
    this._facing = 'down';
    this.setTexture         = jest.fn();
    this.characterDef       = jest.fn(() => ({ id: def.id }));
    this.getFacingDirection = jest.fn(() => this._facing);
    this.look               = jest.fn(dir => { this._facing = dir; });
    this.stopSpin           = jest.fn();
  }),
}));

jest.mock('../../utilities/ScriptRunner.js', () => {
  const run  = jest.fn();
  const Ctor = jest.fn(() => ({ run }));
  Ctor._run = run;
  return { __esModule: true, default: Ctor };
});

jest.mock('@Utilities/rng.js', () => ({ rng: jest.fn(() => 0.5) }));
jest.mock('@Data/dex.js', () => ({
  getDex: jest.fn(() => ({
    pokedex: {
      1:   { nat_dex_id: 1,   species: 'Bulbasaur' },
      25:  { nat_dex_id: 25,  species: 'Pikachu' },
      143: { nat_dex_id: 143, species: 'Snorlax' },
    },
  })),
}));
jest.mock('@Tileset', () => ({ __esModule: true, default: { pokemon: {}, pokemon_shiny: {} } }));

import Phaser from 'phaser';
import Pokemon from './pokemon.js';
import { PkmnOverworld } from '@Objects';
import ScriptRunner from '../../utilities/ScriptRunner.js';
import store from '../../store/index.js';
import { rng } from '@Utilities/rng.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;

function makeSubject() {
  const subs = new Set();
  return {
    subscribe(fn) { subs.add(fn); return { unsubscribe: () => subs.delete(fn) }; },
    next(v) { [...subs].forEach(fn => fn(v)); },
    get size() { return subs.size; },
  };
}

function makeGroup() {
  const g = new Phaser.Events.EventEmitter();
  const children = [];
  g.setName     = jest.fn();
  g.getChildren = () => children;
  g.add = (c) => { children.push(c); g.emit('add', g, c); };
  return g;
}

function pkmnObj(name, x, y, props = {}) {
  return {
    name, type: 'pkmn', x: x * TS, y: y * TS,
    properties: Object.entries({ texture: 143, ...props }).map(([n, value]) => ({ name: n, value })),
  };
}

function makeScene({ objs = [], textures = true } = {}) {
  const events       = new Phaser.Events.EventEmitter();
  const moveFinished = makeSubject();
  const characters   = new Map();
  const positions    = new Map();
  const player       = { getOppositeFacingDirection: jest.fn(() => 'up') };
  characters.set('player', player);
  return {
    game:    { events, config: { tilemap: {}, debug: { console: {} } } },
    config:  {},
    mapVars: {},
    totalMon: 151,
    add:     { group: () => makeGroup() },
    anims: {
      exists:               jest.fn(() => false),
      create:               jest.fn(),
      generateFrameNumbers: jest.fn(() => []),
    },
    textures:            { exists: jest.fn(() => textures) },
    findInteractions:    jest.fn(type => (type === 'pkmn' ? objs : [])),
    getPropertyFromTile: (obj, name) => obj?.properties?.find(p => p.name === name)?.value,
    interactTile:        jest.fn(),
    characters,
    gridEngine: {
      positionChangeFinished: () => moveFinished,
      getPosition:            jest.fn(id => positions.get(id)),
      addCharacter:           jest.fn(),
    },
    ge_init: false,
    _positions:    positions,
    _moveFinished: moveFinished,
  };
}

/** Init + event; each Pokémon is registered as a character at its tile. */
function setup(sceneOpts) {
  const scene  = makeScene(sceneOpts);
  const plugin = new Pokemon(scene);
  plugin.init();
  scene.pkmn.getChildren().forEach(p => {
    scene.characters.set(p.config.id, p);
    scene._positions.set(p.config.id, { x: p.config.x, y: p.config.y });
  });
  plugin.event();
  const textbox = jest.fn();
  scene.game.events.on('textbox-changedata', textbox);
  return { scene, plugin, list: scene.pkmn.getChildren(), textbox };
}

const tileFor = (p) => ({ obj: { ...p.config, type: 'pkmn' } });

beforeEach(() => {
  store.state.game.gameFlags = {};
  PkmnOverworld.mockClear();
  ScriptRunner.mockClear();
  ScriptRunner._run.mockClear();
  rng.mockClear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ─── init / addToScene ────────────────────────────────────────────────────────

describe('Pokemon init', () => {
  test('creates one overworld Pokémon per object, textured by its padded dex number', () => {
    const { scene, list } = setup({ objs: [pkmnObj('snorlax', 3, 4), pkmnObj('pika', 6, 1, { texture: 25 })] });

    expect(list).toHaveLength(2);
    expect(scene.pkmn.setName).toHaveBeenCalledWith('pkmn');
    expect(PkmnOverworld.mock.calls[0][0]).toMatchObject({
      id: 'snorlax', texture: '143', x: 3, y: 4, 'char-layer': 'ground', 'reflect-offset-y': 5,
    });
    expect(PkmnOverworld.mock.calls[1][0].texture).toBe('025');
  });

  test('registers each Pokémon as a red interact tile', () => {
    const { scene } = setup({ objs: [pkmnObj('snorlax', 3, 4)] });
    expect(scene.interactTile).toHaveBeenCalledWith(scene.game.config.tilemap, expect.objectContaining({ id: 'snorlax' }), 0xff0000);
  });

  test('a species name resolves through the dex', () => {
    setup({ objs: [pkmnObj('a', 0, 0, { texture: 'pikachu' })] });
    expect(PkmnOverworld.mock.calls[0][0].texture).toBe('025');
  });

  test('an unknown species name warns', () => {
    setup({ objs: [pkmnObj('a', 0, 0, { texture: 'Missingno' })] });
    expect(console.warn).toHaveBeenCalledWith('Interactables::pokemon: unknown species', 'Missingno');
  });

  test('RNG picks a random dex number from the scene total', () => {
    rng.mockReturnValueOnce(0.1);
    setup({ objs: [pkmnObj('a', 0, 0, { texture: 'RNG' })] });
    expect(PkmnOverworld.mock.calls[0][0].texture).toBe('015'); // floor(0.1 * 151)
  });

  test('shiny appends s to the texture', () => {
    setup({ objs: [pkmnObj('a', 0, 0, { shiny: true })] });
    expect(PkmnOverworld.mock.calls[0][0].texture).toBe('143s');
  });

  test('skips Pokémon whose only_if fails', () => {
    store.state.game.gameFlags.snorlax_woken = true;
    const onlyIf = { type: 'flag', key: 'snorlax_woken', value: false };
    const { list } = setup({ objs: [pkmnObj('snorlax', 0, 0, { only_if: onlyIf }), pkmnObj('pika', 1, 0)] });
    expect(list.map(p => p.config.id)).toEqual(['pika']);
  });

  test('addToScene without a name gets a pkmn_ id', () => {
    const { plugin } = setup({ objs: [] });
    const p = plugin.addToScene(null, 1, { x: 0, y: 0 }, {});
    expect(p.config.id).toBe('pkmn_001');
  });

  test('adds the Pokémon to GridEngine when it is already running', () => {
    const scene = makeScene({ objs: [pkmnObj('snorlax', 0, 0)] });
    scene.ge_init = true;
    new Pokemon(scene).init();
    expect(scene.gridEngine.addCharacter).toHaveBeenCalledWith({ id: 'snorlax' });
  });

  test('falls back to the red sprite when there is no sprite data', () => {
    const { list } = setup({ objs: [pkmnObj('snorlax', 0, 0)], textures: false });
    expect(list[0].setTexture).toHaveBeenCalledWith('red');
    expect(console.warn).toHaveBeenCalledWith('Interactables::pokemon: missing sprite data for', '143');
  });
});

// ─── interact ─────────────────────────────────────────────────────────────────

describe('Pokemon interact', () => {
  test('Z faces the player, shows the text and turns back when it closes', () => {
    const { scene, list, textbox } = setup({ objs: [pkmnObj('pika', 0, 0, { text: 'Pika pika!' })] });
    const p = list[0];
    p._facing = 'left';

    scene.game.events.emit('interact-with-obj', tileFor(p));
    expect(p.look).toHaveBeenCalledWith('up');
    expect(p.stopSpin).toHaveBeenCalledWith(true);
    expect(textbox).toHaveBeenCalledWith('Pika pika!', expect.objectContaining({ id: 'pika' }));

    scene.game.events.emit('textbox-disable');
    expect(p.look).toHaveBeenLastCalledWith('left');
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('text then script: the script runs when the text closes, then it turns back', () => {
    const script = [{ cmd: 'battle' }];
    const { scene, list } = setup({ objs: [pkmnObj('snorlax', 0, 0, { text: 'Zzz', script })] });
    const p = list[0];
    p._facing = 'right';

    scene.game.events.emit('interact-with-obj', tileFor(p));
    expect(ScriptRunner).not.toHaveBeenCalled();

    scene.game.events.emit('textbox-disable');
    expect(ScriptRunner).toHaveBeenCalledWith(scene, script);
    ScriptRunner._run.mock.calls[0][0]();
    expect(p.look).toHaveBeenLastCalledWith('right');
  });

  test('a script without text runs at once', () => {
    const script = [{ cmd: 'text', text: 'It is asleep.' }];
    const { scene, list } = setup({ objs: [pkmnObj('snorlax', 0, 0, { script })] });
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));

    expect(ScriptRunner).toHaveBeenCalledWith(scene, script);
    expect(ScriptRunner.mock.calls[0][1]).not.toBe(script);
  });

  test('a script given as a JSON string is parsed', () => {
    const { scene, list } = setup({ objs: [pkmnObj('snorlax', 0, 0, { script: '[{"cmd":"wait"}]' })] });
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));
    expect(ScriptRunner).toHaveBeenCalledWith(scene, [{ cmd: 'wait' }]);
  });

  test('invalid script JSON warns and turns the Pokémon back', () => {
    const { scene, list } = setup({ objs: [pkmnObj('snorlax', 0, 0, { script: '[nope' })] });
    const p = list[0];
    p._facing = 'left';

    scene.game.events.emit('interact-with-obj', tileFor(p));
    expect(ScriptRunner).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith('[Interactables::pokemon] Invalid script JSON for "snorlax":', expect.any(String));
    expect(p.look).toHaveBeenLastCalledWith('left');
  });

  test('no text and no script: it only turns to the player', () => {
    const { scene, list, textbox } = setup({ objs: [pkmnObj('pika', 0, 0)] });
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));

    expect(list[0].look).toHaveBeenCalledWith('up');
    expect(textbox).not.toHaveBeenCalled();
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('a failing only_if blocks the text', () => {
    const { scene, list, textbox } = setup({ objs: [pkmnObj('pika', 0, 0, { text: 'Pika!' })] });
    const tile = tileFor(list[0]);
    tile.obj.properties = [...tile.obj.properties, { name: 'only_if', value: { type: 'flag', key: 'met_pika', value: true } }];

    scene.game.events.emit('interact-with-obj', tile);
    expect(textbox).not.toHaveBeenCalled();
  });

  test('an enter-triggered Pokémon ignores Z', () => {
    const { scene, list } = setup({ objs: [pkmnObj('pika', 0, 0, { text: 'Pika!', 'script-trigger': 'enter' })] });
    scene.game.events.emit('interact-with-obj', tileFor(list[0]));
    expect(list[0].look).not.toHaveBeenCalled();
  });

  test('other object types are ignored', () => {
    const { scene, textbox } = setup({ objs: [pkmnObj('pika', 0, 0, { text: 'Pika!' })] });
    scene.game.events.emit('interact-with-obj', { obj: { type: 'npc', id: 'pika' } });
    expect(textbox).not.toHaveBeenCalled();
  });
});

// ─── script-trigger: enter ────────────────────────────────────────────────────

describe('Pokemon enter trigger', () => {
  const SCRIPT = [{ cmd: 'cry' }];

  test('the player stepping onto its tile runs the script', () => {
    const { scene } = setup({ objs: [pkmnObj('zubat', 4, 2, { 'script-trigger': 'enter', script: SCRIPT })] });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 2 } });

    expect(ScriptRunner).toHaveBeenCalledWith(scene, SCRIPT);
    expect(ScriptRunner._run).toHaveBeenCalledTimes(1);
  });

  test('another tile, another character or a failing only_if does nothing', () => {
    const onlyIf = { type: 'flag', key: 'zubats_gone', value: false };
    const { scene } = setup({ objs: [
      pkmnObj('zubat', 4, 2, { 'script-trigger': 'enter', script: SCRIPT }),
      pkmnObj('gated', 6, 2, { 'script-trigger': 'enter', script: SCRIPT, only_if: onlyIf }),
    ] });
    store.state.game.gameFlags.zubats_gone = true;

    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 3 } });
    scene._moveFinished.next({ charId: 'someone', enterTile: { x: 4, y: 2 } });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 6, y: 2 } });
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('interact-triggered Pokémon do not fire on enter', () => {
    const { scene } = setup({ objs: [pkmnObj('pika', 4, 2, { script: SCRIPT })] });
    scene._moveFinished.next({ charId: 'player', enterTile: { x: 4, y: 2 } });
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('an enter-triggered Pokémon added later is picked up', () => {
    const { scene, plugin } = setup({ objs: [] });
    const p = plugin.addToScene('late', 1, { x: 7, y: 7 }, {
      properties: [{ name: 'script-trigger', value: 'enter' }, { name: 'script', value: SCRIPT }],
    });
    scene._positions.set(p.config.id, { x: 7, y: 7 });

    scene._moveFinished.next({ charId: 'player', enterTile: { x: 7, y: 7 } });
    expect(ScriptRunner).toHaveBeenCalledTimes(1);
  });
});

// ─── destroy ──────────────────────────────────────────────────────────────────

describe('Pokemon destroy', () => {
  test('stops listening to interact, movement and group changes', () => {
    const { scene, plugin } = setup({ objs: [pkmnObj('pika', 0, 0)] });
    plugin.destroy();

    expect(scene.game.events.listenerCount('interact-with-obj')).toBe(0);
    expect(scene._moveFinished.size).toBe(0);
    expect(scene.pkmn.listenerCount('add')).toBe(0);
    expect(scene.pkmn.listenerCount('remove')).toBe(0);
  });
});
