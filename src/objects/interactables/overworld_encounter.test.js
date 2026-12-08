jest.mock('@Objects', () => ({ Tile: { WIDTH: 32, HEIGHT: 32 } }));
jest.mock('@spriteworld/pokemon-data', () => ({
  buildStoredMon: jest.fn((species, level) => ({ species, level })),
}));
jest.mock('@Data/gameState.js', () => ({ gameState: { party: [] } }));
jest.mock('@Utilities', () => ({
  getPropertyValue: (props, name) => props?.find(p => p.name === name)?.value,
}));
jest.mock('@Utilities/monInfo.js', () => ({ monIsShiny: jest.fn(m => !!m.shiny) }));
jest.mock('@Data/gameDef.js', () => {
  const def = {};
  return {
    __def:   def,
    getGameDef: () => def,
    filterByAvailablePokemon: jest.fn(list => list),
    seededRng: jest.fn(() => () => 0),
  };
});
jest.mock('@Tileset', () => ({
  __esModule: true,
  default: {
    pokemon:       { '016': jest.fn(() => Promise.resolve('016.png')), '072': jest.fn(() => Promise.resolve('072.png')) },
    pokemon_shiny: { '016s': jest.fn(() => Promise.resolve('016s.png')) },
    ow_pokemon_dimensions:       { default: { '016': { width: 128, height: 128 }, '072': { width: 128, height: 160 } } },
    ow_pokemon_shiny_dimensions: { default: { '016s': { width: 128, height: 128 } } },
  },
}));
jest.mock('@Utilities/rng.js', () => ({ rng: jest.fn(() => 0) }));
jest.mock('@Utilities/tid.js', () => ({ playerOt: jest.fn(() => ({ name: 'RED', tid: 1 })) }));
jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { state: { game: { seed: 0 } }, commit: jest.fn() },
}));
jest.mock('../../battle/toBattleConfig.js', () => ({
  wildBattle: jest.fn((scene, mon, opts) => ({ wild: mon, ...opts })),
}));
jest.mock('@Objects/characters/Reflection.js', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(function (cfg) {
    this.parent  = cfg.parent;
    this.update  = jest.fn();
    this.destroy = jest.fn();
  }),
}));
jest.mock('@Data/dex.js', () => ({
  getDex: jest.fn(() => ({
    pokedex: {
      16: { nat_dex_id: 16, species: 'Pidgey' },
      19: { nat_dex_id: 19, species: 'Rattata' },
      72: { nat_dex_id: 72, species: 'Tentacool' },
    },
  })),
  dexSpec: jest.fn(() => 'dex-spec'),
}));

import Phaser from 'phaser';
import OverworldEncounter from './overworld_encounter.js';
import { buildStoredMon } from '@spriteworld/pokemon-data';
import { gameState } from '@Data/gameState.js';
import { __def, filterByAvailablePokemon, seededRng } from '@Data/gameDef.js';
import { rng } from '@Utilities/rng.js';
import { monIsShiny } from '@Utilities/monInfo.js';
import store from '../../store/index.js';
import { wildBattle } from '../../battle/toBattleConfig.js';
import Reflection from '@Objects/characters/Reflection.js';
import Tileset from '@Tileset';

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

/** GridEngine stand-in: character positions live in `_chars`. */
function makeGridEngine() {
  const chars    = new Map();
  const started  = makeSubject();
  const finished = makeSubject();
  return {
    _chars: chars, _started: started, _finished: finished,
    hasCharacter:    jest.fn(id => chars.has(id)),
    getPosition:     jest.fn(id => (chars.has(id) ? { ...chars.get(id) } : undefined)),
    getCharLayer:    jest.fn(() => 'ground'),
    addCharacter:    jest.fn(def => chars.set(def.id, { ...def.startPosition })),
    removeCharacter: jest.fn(id => chars.delete(id)),
    stopMovement:    jest.fn(),
    moveRandomly:    jest.fn(),
    setSpeed:        jest.fn(),
    moveTo:          jest.fn(),
    move:            jest.fn(),
    isBlocked:       jest.fn(() => false),
    positionChangeStarted:  () => started,
    positionChangeFinished: () => finished,
  };
}

function makeSprite(x, y, key) {
  const s = { x, y, active: true, texture: { key } };
  for (const fn of ['setOrigin', 'setAlpha', 'setDepth', 'play']) s[fn] = jest.fn(() => s);
  s.setTexture = jest.fn(k => { s.texture = { key: k }; return s; });
  s.getBounds  = () => ({ centerX: s.x, top: s.y - 16 });
  s.destroy    = jest.fn(() => { s.active = false; });
  return s;
}

/** An `encounter-table` fragment as Tiled stores it (class wrappers). */
function tableFragment(name, slots) {
  const wrap = list => list.map(e => ({ propertytype: 'encounterEntry', value: e }));
  const value = { name };
  for (const [slot, list] of Object.entries(slots)) value[slot] = wrap(list);
  return [{ propertytype: 'encounterTable', type: 'class', value }];
}

const PIDGEY = (min = 2, max = 4, rarity = 1) => ({ species: 'Pidgey', rarity, 'level-range-min': min, 'level-range-max': max });

/** A rect encounter zone in tiles. */
const zoneObj = (x, y, w, h, props = {}) => ({ x: x * TS, y: y * TS, width: w * TS, height: h * TS, props: { 'table-id': 'route1', ...props } });

function makeScene({
  mapSettings = { 'encounter-table': tableFragment('route1', { grass: [PIDGEY()] }) },
  zones = [zoneObj(2, 2, 2, 1)],
  locations = null,
  water = new Set(),
  player = { x: 0, y: 0 },
  textures = true,
  size = { w: 10, h: 10 },
} = {}) {
  const ge = makeGridEngine();
  if (player) ge._chars.set('player', { ...player });
  const sprites = [];
  const timers  = [];
  const loadHandlers = {};
  return {
    game: { events: new Phaser.Events.EventEmitter(), config: { debug: {} } },
    config: {
      tilemap: {
        width: size.w, height: size.h,
        properties: mapSettings ? [{ name: 'map-settings', value: mapSettings }] : [],
        getObjectLayer: jest.fn(name => (name === 'maps' && locations ? { objects: locations } : null)),
        filterObjects:  jest.fn((name, fn) => (locations ?? []).filter(fn)),
      },
    },
    cameras: { main: { width: 640, height: 480 } }, // half-extents 10×8 tiles, +4 margin
    gridEngine: ge,
    findInteractions:    jest.fn(type => (type === 'encounters' ? zones : [])),
    getPropertyFromTile: (obj, name) => obj.props?.[name],
    isWaterTile:          jest.fn((x, y) => water.has(`${x},${y}`)),
    hasNonWaterCollision: jest.fn(() => false),
    add: {
      sprite: jest.fn((x, y, key) => { const s = makeSprite(x, y, key); sprites.push(s); return s; }),
    },
    anims: {
      exists:               jest.fn(() => false),
      create:               jest.fn(),
      generateFrameNumbers: jest.fn(() => []),
    },
    textures: { exists: jest.fn(() => textures) },
    load: {
      spritesheet: jest.fn(),
      once:        jest.fn((evt, fn) => { loadHandlers[evt] = fn; }),
      start:       jest.fn(),
    },
    time: {
      now: 0,
      delayedCall: jest.fn((ms, fn) => { const t = { ms, fn, remove: jest.fn() }; timers.push(t); return t; }),
    },
    _sprites: sprites,
    _timers:  timers,
    _loadHandlers: loadHandlers,
  };
}

function setup(sceneOpts, { event = true } = {}) {
  const scene  = makeScene(sceneOpts);
  const plugin = new OverworldEncounter(scene);
  plugin.init();
  if (event) plugin.event();
  const battle = jest.fn();
  scene.game.events.on('battle-start', battle);
  return { scene, plugin, ge: scene.gridEngine, battle };
}

/** Move the player in GridEngine and fire the matching step events. */
function stepPlayer(scene, x, y) {
  scene.gridEngine._chars.set('player', { x, y });
  scene.gridEngine._finished.next({ charId: 'player', enterTile: { x, y } });
}

/** Move an OW mon in GridEngine and fire its step-finished event. */
function stepMon(scene, geId, x, y) {
  scene.gridEngine._chars.set(geId, { x, y });
  scene.gridEngine._finished.next({ charId: geId, enterTile: { x, y } });
}

/** Fire the start-wander timers queued by spawning. */
const startWandering = (scene) => scene._timers.filter(t => t.ms === 0).forEach(t => t.fn());

const flush = () => new Promise(r => setImmediate(r));

beforeEach(() => {
  for (const k of Object.keys(__def)) delete __def[k];
  Object.assign(__def, { owEncounters: true, game: 'emerald', learnsets: 'level-up', maxIvs: false });
  gameState.party = [];
  store.state.game.seed = 0;
  store.commit.mockClear();
  buildStoredMon.mockClear();
  wildBattle.mockClear();
  Reflection.mockClear();
  seededRng.mockClear();
  filterByAvailablePokemon.mockImplementation(list => list);
  monIsShiny.mockImplementation(m => !!m.shiny);
  rng.mockReset();
  rng.mockReturnValue(0);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

// ─── init ─────────────────────────────────────────────────────────────────────

describe('OverworldEncounter init', () => {
  test('pre-builds a wild Pokémon for each chosen zone tile', () => {
    const { plugin } = setup({}, { event: false });

    expect(plugin._pending).toEqual([
      { x: 2, y: 2, texture: '016', wild: { mon: { species: 16, level: 2 }, tile: { tableId: 'route1', section: 'grass' } }, isWater: false },
      { x: 3, y: 2, texture: '016', wild: { mon: { species: 16, level: 2 }, tile: { tableId: 'route1', section: 'grass' } }, isWater: false },
    ]);
  });

  test('is off when the game definition disables OW encounters', () => {
    __def.owEncounters = false;
    const { plugin, scene } = setup({}, { event: false });
    expect(plugin._pending).toEqual([]);
    expect(scene.findInteractions).not.toHaveBeenCalled();
  });

  test('is off on maps whose map-settings set ow-encounters false', () => {
    const { plugin } = setup({ mapSettings: { 'ow-encounters': false, 'encounter-table': tableFragment('route1', { grass: [PIDGEY()] }) } }, { event: false });
    expect(plugin._pending).toEqual([]);
  });

  test('the default density is 3 %: a roll of 0.03 or more spawns nothing', () => {
    rng.mockReturnValue(0.03);
    const { plugin } = setup({}, { event: false });
    expect(plugin._pending).toEqual([]);
  });

  test('ow-encounter-rate in map-settings sets the density', () => {
    rng.mockReturnValue(0.5);
    const { plugin } = setup({ mapSettings: { 'ow-encounter-rate': 60, 'encounter-table': tableFragment('route1', { grass: [PIDGEY()] }) } }, { event: false });
    expect(plugin._pending).toHaveLength(2);
  });

  test('a location\'s own ow-encounter-rate overrides the map rate for its tiles', () => {
    rng.mockReturnValue(0.5);
    const locations = [{
      type: 'location', name: 'meadow', x: 3 * TS, y: 0, width: 2 * TS, height: 5 * TS,
      properties: [{ name: 'map-settings', value: { 'ow-encounter-rate': 100 } }],
    }];
    const { plugin } = setup({ locations }, { event: false });
    expect(plugin._pending.map(p => [p.x, p.y])).toEqual([[3, 2]]);
  });

  test('zones may use a table defined on a location', () => {
    const locations = [{
      type: 'location', name: 'cave', x: 0, y: 0, width: 10 * TS, height: 10 * TS,
      properties: [{ name: 'map-settings', value: { 'encounter-table': tableFragment('cave', { grass: [PIDGEY(7, 7)] }) } }],
    }];
    const { plugin } = setup({ mapSettings: {}, locations, zones: [zoneObj(1, 1, 1, 1, { 'table-id': 'cave' })] }, { event: false });
    expect(plugin._pending[0].wild.mon.level).toBe(7);
    expect(plugin._locations[0]).toMatchObject({ name: 'cave', tableNames: ['cave'], owEncounterRate: null });
  });

  test('zones whose table has no entry for their section spawn nothing', () => {
    const { plugin } = setup({ zones: [zoneObj(2, 2, 1, 1, { section: 'good-rod' })] }, { event: false });
    expect(plugin._pending).toEqual([]);
  });

  test('a shiny wild Pokémon gets the shiny texture', () => {
    buildStoredMon.mockImplementationOnce((species, level) => ({ species, level, shiny: true }));
    const { plugin } = setup({ zones: [zoneObj(2, 2, 1, 1)] }, { event: false });
    expect(plugin._pending[0].texture).toBe('016s');
  });
});

// ─── table parsing ────────────────────────────────────────────────────────────

describe('OverworldEncounter _parseEncounterTable', () => {
  const plugin = () => new OverworldEncounter(makeScene());

  test('null or empty input gives null', () => {
    expect(plugin()._parseEncounterTable(null)).toBeNull();
    expect(plugin()._parseEncounterTable([])).toBeNull();
    expect(plugin()._parseEncounterTable([[{ value: { grass: [] } }]])).toBeNull();
  });

  test('unwraps class wrappers into named tables of slots', () => {
    const t = plugin()._parseEncounterTable([tableFragment('route1', { grass: [PIDGEY()], surf: [{ species: 'Tentacool', rarity: 1 }] })]);
    expect(t).toEqual({
      route1: { name: 'route1', slots: { grass: [PIDGEY()], surf: [{ species: 'Tentacool', rarity: 1 }] } },
    });
  });

  test('accepts plain objects and merges tables of the same name', () => {
    const t = plugin()._parseEncounterTable([
      [{ name: 'r', grass: [PIDGEY()] }],
      [{ name: 'r', surf: [{ species: 'Tentacool', rarity: 1 }] }],
    ]);
    expect(Object.keys(t.r.slots)).toEqual(['grass', 'surf']);
  });

  test('drops entries without a species and empty slots', () => {
    const t = plugin()._parseEncounterTable([[{ name: 'r', grass: [{ rarity: 5 }, PIDGEY()], surf: [], night: [{ rarity: 1 }] }]]);
    expect(t.r.slots).toEqual({ grass: [PIDGEY()] });
  });

  test('_extractTableNames lists the names in a fragment', () => {
    const p = plugin();
    expect(p._extractTableNames([...tableFragment('a', {}), { name: 'b' }, { value: {} }])).toEqual(['a', 'b']);
    expect(p._extractTableNames('nope')).toEqual([]);
  });
});

// ─── zone tiles ───────────────────────────────────────────────────────────────

describe('OverworldEncounter _collectEncounterTiles', () => {
  const collect = (opts, table = null) => {
    const p = new OverworldEncounter(makeScene(opts));
    return p._collectEncounterTiles(table);
  };

  test('a rect zone covers every tile inside it, defaulting to grass', () => {
    expect(collect({ zones: [zoneObj(1, 2, 2, 2, { 'table-id': undefined })] })).toEqual([
      { x: 1, y: 2, tableId: null, section: 'grass' },
      { x: 1, y: 3, tableId: null, section: 'grass' },
      { x: 2, y: 2, tableId: null, section: 'grass' },
      { x: 2, y: 3, tableId: null, section: 'grass' },
    ]);
  });

  test('a polygon zone covers the tiles whose centres are inside it', () => {
    // Lower-left triangle from (1,1), its hypotenuse shifted half a tile so no
    // tile centre sits exactly on an edge: keeps the diagonal and below.
    const tri = { x: TS, y: TS, polygon: [{ x: 0, y: -16 }, { x: 0, y: 3 * TS }, { x: 3 * TS + 16, y: 3 * TS }], props: { 'table-id': 'r' } };
    const tiles = collect({ zones: [tri] }).map(t => `${t.x},${t.y}`);
    expect(tiles.sort()).toEqual(['1,1', '1,2', '1,3', '2,2', '2,3', '3,3'].sort());
  });

  test('surf zones only keep actual water tiles', () => {
    const water = new Set(['2,2']);
    const tiles = collect({ water, zones: [zoneObj(1, 2, 2, 1, { section: 'surf' })] });
    expect(tiles).toEqual([{ x: 2, y: 2, tableId: 'route1', section: 'surf' }]);
  });
});

describe('OverworldEncounter automatic surf tiles', () => {
  const SURF_TABLE = (name) => ({ [name]: { name, slots: { surf: [{ species: 'Tentacool', rarity: 1 }] } } });

  test('water with a map-level surf table becomes surf encounter tiles', () => {
    const p = new OverworldEncounter(makeScene({ zones: [], water: new Set(['5,5', '6,5']), size: { w: 8, h: 8 } }));
    p._mapTableNames = ['sea'];
    expect(p._collectEncounterTiles(SURF_TABLE('sea'))).toEqual(expect.arrayContaining([
      { x: 5, y: 5, tableId: 'sea', section: 'surf' },
      { x: 6, y: 5, tableId: 'sea', section: 'surf' },
    ]));
  });

  test('a location\'s surf table is preferred for water inside it', () => {
    const p = new OverworldEncounter(makeScene({ zones: [], water: new Set(['5,5']), size: { w: 8, h: 8 } }));
    p._mapTableNames = ['sea'];
    p._locations = [{ x: 4 * TS, y: 4 * TS, width: 3 * TS, height: 3 * TS, tableNames: ['lake'] }];
    const tiles = p._collectEncounterTiles({ ...SURF_TABLE('sea'), ...SURF_TABLE('lake') });
    expect(tiles).toEqual([{ x: 5, y: 5, tableId: 'lake', section: 'surf' }]);
  });

  test('water is skipped when no table has a surf slot', () => {
    const p = new OverworldEncounter(makeScene({ zones: [], water: new Set(['5,5']), size: { w: 8, h: 8 } }));
    p._mapTableNames = ['route1'];
    expect(p._collectEncounterTiles({ route1: { name: 'route1', slots: { grass: [PIDGEY()] } } })).toEqual([]);
  });

  test('water already in a hand-drawn surf zone is not added twice', () => {
    const p = new OverworldEncounter(makeScene({ zones: [zoneObj(5, 5, 1, 1, { section: 'surf' })], water: new Set(['5,5', '6,5']), size: { w: 8, h: 8 } }));
    p._mapTableNames = ['sea'];
    const keys = p._collectEncounterTiles(SURF_TABLE('sea')).map(t => `${t.x},${t.y}`);
    expect(keys.sort()).toEqual(['5,5', '6,5']);
  });

  test('without any table no water is scanned', () => {
    const scene = makeScene({ zones: [] });
    new OverworldEncounter(scene)._collectEncounterTiles(null);
    expect(scene.isWaterTile).not.toHaveBeenCalled();
  });
});

// ─── building the wild Pokémon ────────────────────────────────────────────────

describe('OverworldEncounter _buildWild', () => {
  const plugin = () => new OverworldEncounter(makeScene());
  const TABLE = { route1: { name: 'route1', slots: { grass: [PIDGEY(2, 4, 1), { species: 'Rattata', rarity: 3, 'level-range-min': 5 }] } } };
  const tile  = { x: 0, y: 0, tableId: 'route1', section: 'grass' };

  test('picks a species by rarity and a level in its range', () => {
    rng.mockReturnValueOnce(0.5).mockReturnValueOnce(0); // 0.5 × 4 = 2 → past Pidgey (1) into Rattata
    const wild = plugin()._buildWild(tile, TABLE);
    expect(wild).toEqual({ mon: { species: 19, level: 5 }, tile: { tableId: 'route1', section: 'grass' } });
  });

  test('the level is rolled across the whole range', () => {
    rng.mockReturnValueOnce(0).mockReturnValueOnce(0.99);
    expect(plugin()._buildWild(tile, TABLE).mon.level).toBe(4);
  });

  test('builds the Pokémon with the game settings and the player\'s OT', () => {
    plugin()._buildWild(tile, TABLE);
    expect(buildStoredMon).toHaveBeenCalledWith(16, 2, {
      rng, game: 'emerald', dex: 'dex-spec', movesMode: 'level-up', maxIvs: false, ot: { name: 'RED', tid: 1 },
    });
  });

  test('marks the species seen in the Pokédex', () => {
    plugin()._buildWild(tile, TABLE);
    expect(store.commit).toHaveBeenCalledWith('pokedex/SEE', 16);
  });

  test('an unknown species warns and falls back to a random one', () => {
    const wild = plugin()._buildWild(tile, { route1: { name: 'route1', slots: { grass: [{ species: 'Agumon', rarity: 1 }] } } });
    expect(console.warn).toHaveBeenCalledWith("[OverworldEncounter] unknown species 'agumon', falling back to random");
    expect(wild.mon.species).toBe(16);
  });

  test('no table, or no slot for the section, gives null', () => {
    expect(plugin()._buildWild({ tableId: null }, TABLE)).toBeNull();
    expect(plugin()._buildWild({ tableId: 'route1', section: 'surf' }, TABLE)).toBeNull();
  });

  test('an empty available pool gives null', () => {
    filterByAvailablePokemon.mockReturnValue([]);
    expect(plugin()._buildWild(tile, TABLE)).toBeNull();
  });

  test('a Pokémon the data package cannot build gives null', () => {
    buildStoredMon.mockReturnValueOnce(null);
    expect(plugin()._buildWild(tile, TABLE)).toBeNull();
  });

  test('random tables pick from a seeded per-zone pool at level 3–8', () => {
    __def.encounterTables = 'random';
    const wild = plugin()._buildWild(tile, null);
    expect(seededRng).toHaveBeenCalledTimes(1);
    expect([16, 19, 72]).toContain(wild.mon.species);
    expect(wild.mon.level).toBe(3);

    rng.mockReturnValue(0.99);
    expect(plugin()._buildWild(tile, null).mon.level).toBe(8);
  });

  test('the random seed combines the save seed with the zone id', () => {
    __def.encounterTables = 'random';
    plugin()._buildWild(tile, null);
    store.state.game.seed = 10;
    plugin()._buildWild(tile, null);
    plugin()._buildWild({ ...tile, tableId: 'route2' }, null);
    const [a, b, c] = seededRng.mock.calls.map(call => call[0]);
    expect(b - a).toBe(10);
    expect(c).not.toBe(b);
  });
});

// ─── spawning ─────────────────────────────────────────────────────────────────

describe('OverworldEncounter spawning', () => {
  test('nothing pending: event() subscribes to nothing', () => {
    const { ge } = setup({ zones: [] });
    expect(ge._started.size).toBe(0);
    expect(ge._finished.size).toBe(0);
  });

  test('spawns in range of the start position become GridEngine characters', () => {
    const { plugin, scene, ge } = setup();

    expect(plugin._pending).toEqual([]);
    expect(plugin._active.map(s => s.geId)).toEqual(['ow_enc_2_2', 'ow_enc_3_2']);
    // Feet on the tile's bottom edge: frame is 32 px high.
    expect(scene.add.sprite).toHaveBeenCalledWith(2 * TS + 16, 3 * TS - 16, '__DEFAULT');
    expect(scene._sprites[0].setTexture).toHaveBeenCalledWith('016', 0);
    expect(ge.addCharacter).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ow_enc_2_2',
      startPosition: { x: 2, y: 2 },
      collides: { collidesWithTiles: true, collisionGroups: [] },
      charLayer: 'ground',
    }));
    expect(plugin._behaviour.ow_enc_2_2).toMatchObject({ mode: 'neutral', origRate: 1800, origRadius: 2 });
  });

  test('they start wandering after a random delay', () => {
    const { scene, ge } = setup();
    expect(ge.moveRandomly).not.toHaveBeenCalled();
    startWandering(scene);
    expect(ge.moveRandomly).toHaveBeenCalledWith('ow_enc_2_2', 1800, 2);
  });

  test('spawns beyond the camera plus margin stay pending', () => {
    // Half-extents 10×8 + 4 margin: x up to 14, y up to 12 away.
    const { plugin } = setup({ zones: [zoneObj(14, 12, 2, 2)] });
    expect(plugin._active.map(s => s.geId)).toEqual(['ow_enc_14_12']);
    expect(plugin._pending.map(p => [p.x, p.y])).toEqual([[14, 13], [15, 12], [15, 13]]);
  });

  test('walking away despawns them back to pending; returning respawns them', () => {
    const { plugin, scene, ge } = setup();
    const [first] = scene._sprites;

    stepPlayer(scene, 30, 0);
    expect(plugin._active).toEqual([]);
    expect(ge.removeCharacter).toHaveBeenCalledWith('ow_enc_2_2');
    expect(first.destroy).toHaveBeenCalled();
    expect(plugin._pending.map(p => p.texture)).toEqual(['016', '016']);
    expect(plugin._behaviour).toEqual({});

    stepPlayer(scene, 0, 0);
    expect(plugin._active).toHaveLength(2);
  });

  test('the same wild Pokémon comes back after a despawn', () => {
    const { plugin, scene } = setup();
    const wild = plugin._active[0].wild;
    stepPlayer(scene, 30, 0);
    stepPlayer(scene, 0, 0);
    expect(plugin._active[0].wild).toBe(wild);
  });

  test('an unloaded texture is fetched before the Pokémon joins GridEngine', async () => {
    const { scene, ge } = setup({ zones: [zoneObj(2, 2, 1, 1)], textures: false });
    expect(ge.addCharacter).not.toHaveBeenCalled();

    await flush();
    expect(Tileset.pokemon['016']).toHaveBeenCalled();
    expect(scene.load.spritesheet).toHaveBeenCalledWith('016', '016.png', { frameWidth: 32, frameHeight: 32 });
    expect(scene.load.start).toHaveBeenCalled();

    scene._loadHandlers['filecomplete-spritesheet-016']();
    expect(scene._sprites[0].setAlpha).toHaveBeenLastCalledWith(1);
    expect(ge.addCharacter).toHaveBeenCalledWith(expect.objectContaining({ id: 'ow_enc_2_2' }));
  });

  test('a species with no overworld sprite warns and stays pending', () => {
    buildStoredMon.mockImplementation(() => ({ species: 19, level: 3 }));
    const { plugin, scene } = setup({ zones: [zoneObj(2, 2, 1, 1)] });
    expect(console.warn).toHaveBeenCalledWith('[OverworldEncounter] no sprite data for', '019');
    expect(plugin._pending).toHaveLength(1);
    expect(scene.add.sprite).not.toHaveBeenCalled();
  });
});

// ─── water ────────────────────────────────────────────────────────────────────

describe('OverworldEncounter water spawns', () => {
  const waterSetup = () => {
    buildStoredMon.mockImplementation((species, level) => ({ species, level }));
    return setup({
      mapSettings: { 'encounter-table': tableFragment('sea', { surf: [{ species: 'Tentacool', rarity: 1, 'level-range-min': 20 }] }) },
      zones: [],
      water: new Set(['5,5', '6,5']),
    });
  };

  test('surf mons ignore tile collision and get a reflection', () => {
    const { plugin, ge } = waterSetup();
    expect(plugin._active.map(s => [s.geId, s.isWater])).toEqual([['ow_enc_5_5', true], ['ow_enc_6_5', true]]);
    expect(ge.addCharacter).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ow_enc_5_5', collides: { collidesWithTiles: false, collisionGroups: [] },
    }));
    expect(Reflection).toHaveBeenCalledTimes(2);
  });

  test('they wander only onto nearby water, on their own timer', () => {
    const { scene, ge } = waterSetup();
    startWandering(scene);

    expect(ge.moveRandomly).not.toHaveBeenCalled();
    expect(ge.move).toHaveBeenCalledWith('ow_enc_5_5', 'right');
    expect(ge.move).toHaveBeenCalledWith('ow_enc_6_5', 'left');
    expect(scene._timers.filter(t => t.ms === 1800)).toHaveLength(2);
  });

  test('water mons never chase', () => {
    gameState.party = [{ level: 5 }];
    const { scene, ge } = waterSetup();
    stepPlayer(scene, 4, 4);
    expect(ge.stopMovement).not.toHaveBeenCalled();
  });
});

// ─── battle trigger ───────────────────────────────────────────────────────────

describe('OverworldEncounter battle', () => {
  const enter = (scene, x, y, charId = 'player') => scene.gridEngine._started.next({ charId, enterTile: { x, y } });

  test('stepping onto a wandering Pokémon starts its battle', () => {
    const { plugin, scene, battle } = setup();
    const spawn = plugin._active[0];

    enter(scene, 2, 2);
    expect(wildBattle).toHaveBeenCalledWith(scene, spawn.wild.mon, { zone: spawn.wild.tile });
    expect(battle).toHaveBeenCalledWith({ wild: spawn.wild.mon, zone: spawn.wild.tile });
    expect(plugin._behaviour.ow_enc_2_2.mode).toBe('battling');
  });

  test('the trigger follows the Pokémon\'s current position', () => {
    const { scene, ge, battle } = setup();
    ge._chars.set('ow_enc_2_2', { x: 2, y: 4 });

    enter(scene, 2, 2);
    expect(battle).not.toHaveBeenCalled();
    enter(scene, 2, 4);
    expect(battle).toHaveBeenCalledTimes(1);
  });

  test('after the battle the Pokémon is gone, whatever the result', () => {
    const { plugin, scene, ge } = setup();
    const sprite = scene._sprites[0];

    enter(scene, 2, 2);
    scene.game.events.emit('battle-complete', { result: 'flee' });

    expect(ge.removeCharacter).toHaveBeenCalledWith('ow_enc_2_2');
    expect(sprite.destroy).toHaveBeenCalled();
    expect(plugin._active.map(s => s.geId)).toEqual(['ow_enc_3_2']);
    expect(plugin._behaviour.ow_enc_2_2).toBeUndefined();
  });

  test('noEncounters, other characters and empty tiles start nothing', () => {
    const { scene, battle } = setup();
    enter(scene, 2, 2, 'npc_oak');
    enter(scene, 5, 5);
    scene.game.config.debug.noEncounters = true;
    enter(scene, 2, 2);
    expect(battle).not.toHaveBeenCalled();
  });

  test('a Pokémon already in battle does not start a second one', () => {
    const { scene, battle } = setup();
    enter(scene, 2, 2);
    enter(scene, 2, 2);
    expect(battle).toHaveBeenCalledTimes(1);
  });
});

// ─── chase and flee ───────────────────────────────────────────────────────────

describe('OverworldEncounter chase', () => {
  /** One Pokémon at (2,2) of `monLevel`, lead of `leadLevel`. */
  const chaseSetup = (monLevel = 15, leadLevel = 10) => {
    gameState.party = [{ level: leadLevel }];
    return setup({
      mapSettings: { 'encounter-table': tableFragment('route1', { grass: [PIDGEY(monLevel, monLevel)] }) },
      zones: [zoneObj(2, 2, 1, 1)],
    });
  };
  const ID = 'ow_enc_2_2';

  test('a Pokémon 3+ levels above the lead notices the player, shows ! and gives chase', () => {
    const { scene, ge, plugin } = chaseSetup();
    stepPlayer(scene, 1, 0);

    expect(plugin._behaviour[ID]).toMatchObject({ mode: 'chase', stepsLeft: 5 });
    expect(ge.stopMovement).toHaveBeenCalledWith(ID);
    expect(scene.anims.create).toHaveBeenCalledWith(expect.objectContaining({ key: 'trainer-spotted' }));
    const exclaim = scene._sprites[1];
    expect(exclaim.play).toHaveBeenCalledWith('trainer-spotted');
    expect(ge.moveTo).not.toHaveBeenCalled();

    const exclaimTimer = scene._timers.find(t => t.ms === 700);
    exclaimTimer.fn();
    expect(exclaim.destroy).toHaveBeenCalled();
    expect(ge.setSpeed).toHaveBeenCalledWith(ID, 6);
    expect(ge.moveTo).toHaveBeenCalledWith(ID, { x: 1, y: 0 }, { noPathFoundStrategy: 'CLOSEST_REACHABLE', pathBlockedStrategy: 'WAIT' });
  });

  test('the chaser catching up next to the player starts the battle', () => {
    const { scene, battle } = chaseSetup();
    stepPlayer(scene, 1, 0);
    scene._timers.find(t => t.ms === 700).fn();

    stepMon(scene, ID, 1, 1);
    expect(battle).toHaveBeenCalledTimes(1);
  });

  test('a chaser already next to the player when ! ends battles at once', () => {
    const { scene, battle, ge } = chaseSetup();
    stepPlayer(scene, 2, 1);
    scene._timers.find(t => t.ms === 700).fn();
    expect(ge.moveTo).not.toHaveBeenCalled();
    expect(battle).toHaveBeenCalledTimes(1);
  });

  test('it gives up after 5 tiles, slows down and wanders again with a cooldown', () => {
    const { scene, ge, plugin } = chaseSetup();
    stepPlayer(scene, 1, 0);
    scene._timers.find(t => t.ms === 700).fn();
    ge._chars.set('player', { x: 9, y: 9 });

    for (let y = 3; y <= 7; y++) stepMon(scene, ID, 2, y);
    expect(ge.moveTo).toHaveBeenCalledTimes(5); // first target + 4 re-targets
    expect(plugin._behaviour[ID]).toMatchObject({ mode: 'neutral', cooldownLeft: 5 });
    expect(ge.setSpeed).toHaveBeenLastCalledWith(ID, 3);
    expect(ge.moveRandomly).toHaveBeenLastCalledWith(ID, 1800, 2);
  });

  test('it gives up after 8 seconds', () => {
    const { scene, plugin } = chaseSetup();
    stepPlayer(scene, 1, 0);
    scene.time.now = 8001;
    plugin._behaviour[ID].lastMoveAt = 8000;
    stepPlayer(scene, 1, 1);
    expect(plugin._behaviour[ID].mode).toBe('neutral');
  });

  test('it gives up when it has not moved for 1.5 seconds, clearing the !', () => {
    const { scene, plugin } = chaseSetup();
    stepPlayer(scene, 1, 0);
    const exclaim = scene._sprites[1];
    const timer   = scene._timers.find(t => t.ms === 700);

    scene.time.now = 1501;
    stepPlayer(scene, 1, 1);
    expect(plugin._behaviour[ID].mode).toBe('neutral');
    expect(timer.remove).toHaveBeenCalledWith(false);
    expect(exclaim.destroy).toHaveBeenCalled();
  });

  test('after giving up it cannot react again for 5 player steps', () => {
    const { scene, plugin, ge } = chaseSetup();
    stepPlayer(scene, 1, 0);
    plugin._endReaction(plugin._active[0]);
    ge.stopMovement.mockClear();

    for (let i = 0; i < 4; i++) stepPlayer(scene, 1, i % 2);
    expect(plugin._behaviour[ID].mode).toBe('neutral');
    stepPlayer(scene, 1, 0);
    expect(plugin._behaviour[ID].mode).toBe('chase');
  });

  test('no reaction without a lead, out of range, on a failed roll, or at similar levels', () => {
    const run = (monLevel, leadLevel, playerAt, roll = 0) => {
      rng.mockReturnValue(0);
      const { scene, plugin } = chaseSetup(monLevel, leadLevel);
      if (leadLevel == null) gameState.party = [];
      rng.mockReturnValue(roll);
      stepPlayer(scene, ...playerAt);
      return plugin._behaviour[ID].mode;
    };
    expect(run(15, null, [1, 0])).toBe('neutral');
    expect(run(15, 10, [8, 2])).toBe('neutral');      // 6 tiles away
    expect(run(15, 10, [1, 0], 0.25)).toBe('neutral'); // 25 % roll fails
    expect(run(12, 10, [1, 0])).toBe('neutral');      // only 2 levels apart
  });

  test('the per-frame check battles a chaser that ends up next to the player', () => {
    const { scene, plugin, ge, battle } = chaseSetup();
    stepPlayer(scene, 1, 0);
    ge._chars.set(ID, { x: 1, y: 1 });
    plugin.update();
    expect(battle).toHaveBeenCalledTimes(1);
  });

  test('with noEncounters a chaser that catches up just stops chasing', () => {
    const { scene, plugin, ge, battle } = chaseSetup();
    stepPlayer(scene, 1, 0);
    scene.game.config.debug.noEncounters = true;
    ge._chars.set(ID, { x: 1, y: 1 });
    plugin.update();
    expect(battle).not.toHaveBeenCalled();
    expect(plugin._behaviour[ID].mode).toBe('neutral');
  });

  test('update keeps the ! pinned above the moving Pokémon', () => {
    const { scene, plugin } = chaseSetup();
    stepPlayer(scene, 1, 0);
    const [mon, exclaim] = scene._sprites;
    mon.x = 123; mon.y = 200;
    plugin.update();
    expect([exclaim.x, exclaim.y]).toEqual([123, 200 - 16 - 2]);
  });
});

describe('OverworldEncounter flee', () => {
  const fleeSetup = () => {
    gameState.party = [{ level: 20 }];
    return setup({
      mapSettings: { 'encounter-table': tableFragment('route1', { grass: [PIDGEY(5, 5)] }) },
      zones: [zoneObj(2, 2, 1, 1)],
    });
  };
  const ID = 'ow_enc_2_2';

  test('a Pokémon 3+ levels below the lead runs straight away from the player', () => {
    const { scene, ge, plugin } = fleeSetup();
    stepPlayer(scene, 1, 2);

    expect(plugin._behaviour[ID]).toMatchObject({ mode: 'flee', stepsLeft: 4 });
    expect(ge.setSpeed).toHaveBeenCalledWith(ID, 5);
    expect(ge.moveTo).toHaveBeenCalledWith(ID, { x: 6, y: 2 }, { noPathFoundStrategy: 'CLOSEST_REACHABLE', pathBlockedStrategy: 'STOP' });
    expect(scene.anims.create).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'trainer-spotted' })); // no !
  });

  test('it runs as far as it can before a wall, or along the other axis', () => {
    const { scene, ge } = fleeSetup();
    ge.isBlocked.mockImplementation(t => t.y === 2 && t.x > 3);
    stepPlayer(scene, 1, 2);
    expect(ge.moveTo).toHaveBeenLastCalledWith(ID, { x: 3, y: 2 }, expect.any(Object));
  });

  test('fully boxed in, it keeps wandering', () => {
    const { scene, ge, plugin } = fleeSetup();
    ge.isBlocked.mockReturnValue(true);
    stepPlayer(scene, 1, 2);
    expect(plugin._behaviour[ID].mode).toBe('neutral');
    expect(ge.moveTo).not.toHaveBeenCalled();
  });

  test('after 4 tiles it wanders again', () => {
    const { scene, plugin } = fleeSetup();
    stepPlayer(scene, 1, 2);
    for (let x = 3; x <= 5; x++) stepMon(scene, ID, x, 2);
    expect(plugin._behaviour[ID].mode).toBe('flee');
    stepMon(scene, ID, 6, 2);
    expect(plugin._behaviour[ID]).toMatchObject({ mode: 'neutral', cooldownLeft: 5 });
  });
});

// ─── overlap nudge and per-frame collision ────────────────────────────────────

describe('OverworldEncounter overlap and collision', () => {
  test('a Pokémon landing on another one steps off to a free tile', () => {
    const { scene, ge } = setup();
    // Only the tile below (2,3) is free.
    ge.isBlocked.mockImplementation(t => !(t.x === 2 && t.y === 3));
    stepMon(scene, 'ow_enc_3_2', 2, 2);
    expect(ge.move).toHaveBeenCalledWith('ow_enc_3_2', 'down');
  });

  test('no overlap, no nudge', () => {
    const { scene, ge } = setup();
    stepMon(scene, 'ow_enc_3_2', 3, 3);
    expect(ge.move).not.toHaveBeenCalled();
  });

  test('a wandering Pokémon battles only by landing on the player\'s tile', () => {
    const { plugin, ge, battle } = setup();
    ge._chars.set('player', { x: 2, y: 3 });
    plugin.update();
    expect(battle).not.toHaveBeenCalled();

    ge._chars.set('player', { x: 2, y: 2 });
    plugin.update();
    expect(battle).toHaveBeenCalledTimes(1);
  });
});

// ─── destroy ──────────────────────────────────────────────────────────────────

describe('OverworldEncounter destroy', () => {
  test('unsubscribes and clears pending timers and ! sprites', () => {
    gameState.party = [{ level: 10 }];
    const { scene, plugin, ge } = setup({
      mapSettings: { 'encounter-table': tableFragment('route1', { grass: [PIDGEY(15, 15)] }) },
      zones: [zoneObj(2, 2, 1, 1)],
    });
    stepPlayer(scene, 1, 0);
    const exclaim = scene._sprites[1];
    const timers  = [...scene._timers];

    plugin.destroy();

    expect(ge._started.size).toBe(0);
    expect(ge._finished.size).toBe(0);
    expect(exclaim.destroy).toHaveBeenCalled();
    timers.forEach(t => expect(t.remove).toHaveBeenCalledWith(false));
    expect(plugin._behaviour).toEqual({});
  });

  test('destroy before event() is safe', () => {
    expect(() => new OverworldEncounter(makeScene()).destroy()).not.toThrow();
  });
});
