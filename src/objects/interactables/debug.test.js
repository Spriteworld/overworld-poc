jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { state: { game: { gameFlags: {} } } },
}));
jest.mock('@Data/debug.js', () => ({ __esModule: true, default: {} }));
jest.mock('@Objects', () => ({
  Tile: { WIDTH: 32, HEIGHT: 32 },
  ObjectTypes: {
    sign:    { name: 'sign',    color: '#ff123456' },
    trigger: { name: 'trigger', color: '#ffabcdef' },
  },
}));
jest.mock('@Utilities', () => ({
  getValue:    (obj, key, def) => obj?.[key] ?? def,
  checkOnlyIf: jest.requireActual('../../utilities/tiles.js').checkOnlyIf,
}));
jest.mock('@Utilities/safeSetPosition.js', () => ({ safeSetPosition: jest.fn() }));

import PhaserMock from 'phaser';
import Debug from './debug.js';
import store from '../../store/index.js';
import { safeSetPosition } from '@Utilities/safeSetPosition.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;

/** A chainable stand-in for any Phaser game object. */
function makeGameObject(kind, args) {
  const o = { kind, args, text: kind === 'text' ? args[2] : undefined };
  for (const fn of ['setOrigin', 'setScrollFactor', 'setDepth', 'setOutlineStyle', 'setAlpha',
    'setStrokeStyle', 'setFillStyle', 'setScale']) {
    o[fn] = jest.fn(() => o);
  }
  o.setPosition = jest.fn((x, y) => { o.x = x; o.y = y; return o; });
  o.setText     = jest.fn(t => { o.text = t; return o; });
  return o;
}

function makeScene({ debug = {}, objects = [], colliders = {}, props = {} } = {}) {
  const created = [];
  const add = {};
  for (const kind of ['text', 'grid', 'rectangle', 'polygon', 'zone', 'container']) {
    add[kind] = jest.fn((...args) => { const o = makeGameObject(kind, args); created.push(o); return o; });
  }
  const input  = new PhaserMock.Events.EventEmitter();
  const events = new PhaserMock.Events.EventEmitter();
  const registry = new Map();
  return {
    game: {
      config: { debug: { console: {}, tests: {}, ...debug } },
      canvas: {
        width: 640, height: 480,
        getBoundingClientRect: jest.fn(() => ({ left: 0, top: 0, width: 640, height: 480 })),
      },
      loop: { actualFps: 59.6 },
    },
    config: {
      variant: null,
      tilemap: {
        width: 3, height: 2, widthInPixels: 3 * TS, heightInPixels: 2 * TS,
        getObjectLayer: jest.fn(() => ({ objects })),
      },
    },
    mapVars: {},
    add,
    input,
    events,
    registry,
    cameras: {
      main: {
        zoom: 2, width: 640, height: 480, originX: 0.5, originY: 0.5,
        getWorldPoint: jest.fn((x, y) => ({ x: x + 100, y: y + 200 })),
      },
    },
    gridEngine: {
      getPosition:  jest.fn(() => ({ x: 7, y: 9 })),
      getCharLayer: jest.fn(() => 'ground'),
    },
    getPropertyFromTile: (obj, name) => obj.props?.[name],
    getTileProperties:   jest.fn((x, y) => new Map(Object.entries(colliders[`${x},${y}`] ?? {}))),
    _created: created,
    ...props,
  };
}

function setup(opts) {
  const scene = makeScene(opts);
  const plugin = new Debug(scene);
  plugin.init();
  return { scene, plugin };
}

const ofKind = (scene, kind) => scene._created.filter(o => o.kind === kind);

beforeAll(() => {
  global.Phaser = { Display: { Align: { In: { TopCenter: jest.fn(t => t) } } } };
});
afterAll(() => { delete global.Phaser; });

beforeEach(() => {
  store.state.game.gameFlags = {};
  safeSetPosition.mockClear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

// ─── init: overlays ───────────────────────────────────────────────────────────

describe('Debug init', () => {
  test('with every flag off it adds nothing to the scene', () => {
    const { scene } = setup();
    expect(scene._created).toEqual([]);
  });

  test('grid draws a tile grid over the whole map', () => {
    const { scene } = setup({ debug: { grid: true } });
    expect(scene.add.grid).toHaveBeenCalledWith(0, 0, 3 * TS, 2 * TS, TS, TS);
  });

  test('outlineColliders marks every tile with a ge_collide* property', () => {
    const { scene } = setup({
      debug: { tests: { outlineColliders: true } },
      colliders: { '0,0': { ge_collide: true }, '2,1': { ge_collide_left: true }, '1,0': { other: true } },
    });
    expect(scene.add.rectangle.mock.calls).toEqual([
      [0, 0, TS, TS],
      [2 * TS, 1 * TS, TS, TS],
    ]);
  });

  test('playerCoords and fps create their text overlays', () => {
    const { plugin } = setup({ debug: { playerCoords: true, fps: true } });
    expect(plugin._coordsText.setOrigin).toHaveBeenCalledWith(1, 1);
    expect(plugin._fpsText.setOrigin).toHaveBeenCalledWith(1, 0);
    expect(plugin._fpsText.text).toBe('fps —');
  });
});

// ─── init: object labels ──────────────────────────────────────────────────────

describe('Debug object labels', () => {
  const obj = (name, type, extra = {}) => ({ name, type, x: 64, y: 32, width: 32, height: 32, ...extra });

  test('labels each visible object, coloured by its type', () => {
    const { scene } = setup({ debug: { objects: true }, objects: [obj('s1', 'sign'), obj('hidden', 'sign', { visible: false }), obj('x', 'unknown')] });
    const texts = ofKind(scene, 'text');

    expect(texts.map(t => t.text)).toEqual(['s1', 'x']);
    expect(texts[0].args[3]).toMatchObject({ backgroundColor: '#123456', color: '#000' });
    expect(texts[1].args[3]).toMatchObject({ backgroundColor: '#000', color: '#fff' });
    expect(scene.add.rectangle).toHaveBeenCalledWith(64, 32, 32, 32);
  });

  test('polygon objects are outlined as polygons', () => {
    const poly = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    const { scene } = setup({ debug: { objects: true }, objects: [obj('p', 'sign', { polygon: poly })] });
    expect(scene.add.polygon).toHaveBeenCalledWith(64, 32, poly);
    expect(scene.add.rectangle).not.toHaveBeenCalled();
  });

  test('layer transitions show their two layers', () => {
    const { scene } = setup({ debug: { objects: true }, objects: [
      obj('bridge', 'layerTransition', { props: { from: 'ground', to: 'bridge' } }),
      obj('half', 'layerTransition', { props: { from: 'ground' } }),
    ] });
    expect(ofKind(scene, 'text').map(t => t.text)).toEqual(['bridge\nground ↔ bridge', 'half\nground ↔ ?']);
  });

  test('triggers show whether their only_if passes, and update as flags change', () => {
    const onlyIf = { type: 'flag', key: 'got_parcel', value: true };
    const { scene, plugin } = setup({ debug: { objects: true }, objects: [obj('t1', 'trigger', { props: { only_if: onlyIf } })] });
    const [label] = ofKind(scene, 'text');

    expect(label.text).toBe('t1\n[only_if] flag got_parcel eq (true)\n→ ✗ fail  [got_parcel = false]');

    store.state.game.gameFlags.got_parcel = true;
    plugin.update();
    expect(label.text).toBe('t1\n[only_if] flag got_parcel eq (true)\n→ ✓ pass  [got_parcel = true]');
  });

  test('variable only_ifs read the map variables', () => {
    const onlyIf = { type: 'variable', key: 'step', value: 2, comparison: 'gte' };
    const { scene } = setup({
      debug: { objects: true },
      objects: [obj('t', 'on-interact', { props: { only_if: onlyIf } })],
      props: { mapVars: { step: 3 } },
    });
    expect(ofKind(scene, 'text')[0].text).toBe('t\n[only_if] variable step gte (2)\n→ ✓ pass  [step = 3]');
  });

  test('triggers without an only_if get a plain label', () => {
    const { scene, plugin } = setup({ debug: { objects: true }, objects: [obj('t', 'trigger')] });
    expect(ofKind(scene, 'text')[0].text).toBe('t');
    expect(plugin._onlyIfEntries).toEqual([]);
  });

  test('debugObject labels a single object with the given value', () => {
    const { scene, plugin } = setup();
    plugin.debugObject(obj('s', 'sign'), 'oak');
    expect(ofKind(scene, 'text')[0].text).toBe('oak');
    expect(scene.add.container).toHaveBeenCalled();
  });
});

// ─── update ───────────────────────────────────────────────────────────────────

describe('Debug update', () => {
  test('coords text shows the player tile and layer, pinned to the bottom-right corner', () => {
    const { plugin } = setup({ debug: { playerCoords: true } });
    plugin.update();

    expect(plugin._coordsText.text).toBe('7, 9 @ground');
    // Camera zoom 2 around its centre (320,240): canvas (634,474) → world (477,357).
    expect(plugin._coordsText.setPosition).toHaveBeenCalledWith(477, 357);
    expect(plugin._coordsText.setScale).toHaveBeenCalledWith(0.5);
  });

  test('coords text adds the map variant when playerVariant is on', () => {
    const { scene, plugin } = setup({ debug: { playerCoords: true, playerVariant: true } });
    scene.config.variant = 'night';
    scene.gridEngine.getCharLayer.mockReturnValue(null);
    plugin.update();
    expect(plugin._coordsText.text).toBe('7, 9 [night]');
  });

  test('fps text shows the rounded frame rate, pinned to the top-right corner', () => {
    const { plugin } = setup({ debug: { fps: true } });
    plugin.update();
    expect(plugin._fpsText.text).toBe('fps 60');
    expect(plugin._fpsText.setPosition).toHaveBeenCalledWith(477, 123);
  });

  test('update with no overlays is a no-op', () => {
    const { scene, plugin } = setup();
    expect(() => plugin.update()).not.toThrow();
    expect(scene.gridEngine.getPosition).not.toHaveBeenCalled();
  });
});

// ─── click to move ────────────────────────────────────────────────────────────

describe('Debug click-to-move', () => {
  const click = (scene, clientX, clientY, button = 0) =>
    scene.input.emit('pointerdown', { button, event: { clientX, clientY } });

  test('a left click teleports the player to the clicked tile', () => {
    const { scene } = setup({ debug: { clickToMove: true } });
    click(scene, 60, 40);

    expect(scene.cameras.main.getWorldPoint).toHaveBeenCalledWith(60, 40);
    // World point (160, 240) → tile (5, 7).
    expect(safeSetPosition).toHaveBeenCalledWith(scene, 'player', { x: 5, y: 7 }, 'ground', { sweepIndex: false });
  });

  test('does nothing when the flag is off, for other buttons, or while input is locked', () => {
    const { scene } = setup({ debug: { clickToMove: false } });
    click(scene, 60, 40);
    scene.game.config.debug.clickToMove = true;
    click(scene, 60, 40, 2);
    scene.registry.set('player_input', false);
    click(scene, 60, 40);
    expect(safeSetPosition).not.toHaveBeenCalled();
  });

  test('allows for letterbox bars and canvas scaling', () => {
    const { scene } = setup({ debug: { clickToMove: true } });
    // A 1280×1280 box around a 4:3 canvas: 1280×960 content, 160 px bars top and bottom.
    scene.game.canvas.getBoundingClientRect.mockReturnValue({ left: 10, top: 20, width: 1280, height: 1280 });
    click(scene, 10 + 640, 20 + 160 + 480);
    expect(scene.cameras.main.getWorldPoint).toHaveBeenCalledWith(320, 240);
  });

  test('allows for pillarbox bars', () => {
    const { scene } = setup({ debug: { clickToMove: true } });
    // A 1280×480 box: 640×480 content, 320 px bars left and right.
    scene.game.canvas.getBoundingClientRect.mockReturnValue({ left: 0, top: 0, width: 1280, height: 480 });
    click(scene, 320 + 100, 50);
    expect(scene.cameras.main.getWorldPoint).toHaveBeenCalledWith(100, 50);
  });

  test('clicks on the bars are ignored', () => {
    const { scene } = setup({ debug: { clickToMove: true } });
    scene.game.canvas.getBoundingClientRect.mockReturnValue({ left: 0, top: 0, width: 1280, height: 480 });
    click(scene, 100, 50);
    expect(safeSetPosition).not.toHaveBeenCalled();
  });

  test('the listener is removed when the scene shuts down', () => {
    const { scene } = setup({ debug: { clickToMove: true } });
    scene.events.emit('shutdown');
    click(scene, 60, 40);
    expect(safeSetPosition).not.toHaveBeenCalled();
    expect(scene.input.listenerCount('pointerdown')).toBe(0);
  });
});
