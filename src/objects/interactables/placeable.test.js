import Placeable from './placeable.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;

/**
 * A tilemap stand-in holding tiles per layer as "x,y" → { index, properties }.
 * getTileAt(..., true) returns an index -1 tile for empty cells, like Phaser.
 */
function makeTilemap(layers = {}, objects = null) {
  const grid = {};
  for (const [layer, tiles] of Object.entries(layers)) {
    grid[layer] = new Map(Object.entries(tiles).map(([k, t]) => [k, { ...t }]));
  }
  const cell = (layer) => (grid[layer] ??= new Map());
  return {
    _grid: grid,
    getObjectLayer: jest.fn(name => (name === 'placeables' && objects ? { objects } : null)),
    getTileAt: jest.fn((x, y, nonNull, layer) => cell(layer).get(`${x},${y}`) ?? { index: -1, properties: {} }),
    removeTileAt: jest.fn((x, y, replaceWithNull, recalc, layer) => { cell(layer).delete(`${x},${y}`); }),
    putTileAt: jest.fn((index, x, y, recalc, layer) => {
      const t = { index, properties: {} };
      cell(layer).set(`${x},${y}`, t);
      return t;
    }),
  };
}

const placeable = (name, x, y, w = 1, h = 1, props = {}) => ({
  name, type: 'placeable', x: x * TS, y: y * TS, width: w * TS, height: h * TS, props,
});

function setup(layers, objects) {
  const tilemap = makeTilemap(layers, objects);
  const scene = {
    config: { tilemap },
    getPropertyFromTile: (obj, name) => obj.props?.[name],
    _tilePropsCache: { clear: jest.fn() },
  };
  const plugin = new Placeable(scene);
  plugin.init();
  return { scene, tilemap, plugin, ground: tilemap._grid.ground };
}

// A 2×1 laser door at (4,3)-(5,3) on the ground layer, plus an unrelated tile.
const DOOR_TILES = {
  ground: {
    '4,3': { index: 101, properties: { ge_collide: true } },
    '5,3': { index: 102, properties: { ge_collide: true } },
    '9,9': { index: 7,   properties: {} },
  },
};

// ─── init ─────────────────────────────────────────────────────────────────────

describe('Placeable init', () => {
  test('lifts each placeable\'s tiles off the map', () => {
    const { ground, plugin } = setup(DOOR_TILES, [placeable('laser', 4, 3, 2, 1)]);

    expect(ground.has('4,3')).toBe(false);
    expect(ground.has('5,3')).toBe(false);
    expect(ground.has('9,9')).toBe(true);
    expect(plugin._defs.get('laser')).toMatchObject({ tileX: 4, tileY: 3, w: 2, h: 1, layer: 'ground' });
    expect(plugin._defs.get('laser').tiles).toEqual([
      { dx: 0, dy: 0, index: 101, properties: { ge_collide: true } },
      { dx: 1, dy: 0, index: 102, properties: { ge_collide: true } },
    ]);
  });

  test('empty cells inside the rect are not recorded', () => {
    const { plugin } = setup(DOOR_TILES, [placeable('laser', 4, 3, 3, 1)]);
    expect(plugin._defs.get('laser').tiles).toHaveLength(2);
  });

  test('uses the layer property when set', () => {
    const { tilemap, plugin } = setup({ top: { '1,1': { index: 5, properties: {} } } }, [placeable('roof', 1, 1, 1, 1, { layer: 'top' })]);
    expect(tilemap._grid.top.has('1,1')).toBe(false);
    expect(plugin._defs.get('roof').layer).toBe('top');
  });

  test('objects of other types or without a name are skipped', () => {
    const { ground, plugin } = setup(DOOR_TILES, [
      { ...placeable('x', 4, 3), type: 'sign' },
      placeable('', 5, 3),
    ]);
    expect(plugin._defs.size).toBe(0);
    expect(ground.size).toBe(3);
  });

  test('a missing size counts as one tile', () => {
    const { plugin } = setup(DOOR_TILES, [{ name: 'one', type: 'placeable', x: 4 * TS, y: 3 * TS }]);
    expect(plugin._defs.get('one')).toMatchObject({ w: 1, h: 1 });
  });

  test('a map without a placeables layer does nothing', () => {
    const { tilemap, plugin } = setup(DOOR_TILES, null);
    expect(plugin._defs.size).toBe(0);
    expect(tilemap.removeTileAt).not.toHaveBeenCalled();
  });

  test('clears the tile property cache', () => {
    const { scene } = setup(DOOR_TILES, [placeable('laser', 4, 3, 2, 1)]);
    expect(scene._tilePropsCache.clear).toHaveBeenCalled();
  });
});

// ─── show / hide / moveTo ─────────────────────────────────────────────────────

describe('Placeable show / hide / moveTo', () => {
  const door = () => setup(DOOR_TILES, [placeable('laser', 4, 3, 2, 1)]);

  test('show puts the tiles back with their properties', () => {
    const { plugin, ground } = door();
    plugin.show('laser');

    expect(ground.get('4,3')).toEqual({ index: 101, properties: { ge_collide: true } });
    expect(ground.get('5,3')).toEqual({ index: 102, properties: { ge_collide: true } });
  });

  test('shown tiles get their own copy of the properties', () => {
    const { plugin, ground } = door();
    plugin.show('laser');
    ground.get('4,3').properties.ge_collide = false;
    expect(plugin._defs.get('laser').tiles[0].properties.ge_collide).toBe(true);
  });

  test('show at another position places the tiles there', () => {
    const { plugin, ground } = door();
    plugin.show('laser', 10, 2);
    expect(ground.get('10,2')?.index).toBe(101);
    expect(ground.get('11,2')?.index).toBe(102);
    expect(ground.has('4,3')).toBe(false);
  });

  test('show twice does nothing the second time', () => {
    const { plugin, tilemap } = door();
    plugin.show('laser');
    plugin.show('laser', 10, 2);
    expect(tilemap.putTileAt).toHaveBeenCalledTimes(2);
  });

  test('show of an unknown name does nothing', () => {
    const { plugin, tilemap } = door();
    plugin.show('nope');
    expect(tilemap.putTileAt).not.toHaveBeenCalled();
  });

  test('hide removes the shown tiles', () => {
    const { plugin, ground } = door();
    plugin.show('laser', 10, 2);
    plugin.hide('laser');
    expect(ground.has('10,2')).toBe(false);
    expect(ground.has('11,2')).toBe(false);
    expect(ground.has('9,9')).toBe(true);
  });

  test('hide of a placeable that is not shown does nothing', () => {
    const { plugin, tilemap } = door();
    tilemap.removeTileAt.mockClear();
    plugin.hide('laser');
    expect(tilemap.removeTileAt).not.toHaveBeenCalled();
  });

  test('moveTo moves a shown placeable', () => {
    const { plugin, ground } = door();
    plugin.show('laser');
    plugin.moveTo('laser', 1, 1);
    expect(ground.has('4,3')).toBe(false);
    expect(ground.get('1,1')?.index).toBe(101);
    expect(ground.get('2,1')?.index).toBe(102);
  });

  test('moveTo shows a hidden placeable at the new position', () => {
    const { plugin, ground } = door();
    plugin.moveTo('laser', 1, 1);
    expect(ground.get('1,1')?.index).toBe(101);
  });

  test('show and hide clear the tile property cache', () => {
    const { plugin, scene } = door();
    scene._tilePropsCache.clear.mockClear();
    plugin.show('laser');
    plugin.hide('laser');
    expect(scene._tilePropsCache.clear).toHaveBeenCalledTimes(2);
  });

  test('destroy forgets every placeable', () => {
    const { plugin, tilemap } = door();
    plugin.destroy();
    plugin.show('laser');
    expect(tilemap.putTileAt).not.toHaveBeenCalled();
  });
});
