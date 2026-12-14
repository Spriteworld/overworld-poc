jest.mock('phaser', () => {
  const actual = jest.requireActual('phaser');
  const P = actual.default ?? actual;
  return { __esModule: true, ...P, default: { ...P, Animations: { ...(P.Animations || {}), Events: { ANIMATION_COMPLETE: 'animationcomplete' } } } };
});

import Grass, { charLayerDepth } from './grass.js';
import store from '../../store/index.js';

const T = 32;
const zone = (x, y, w, h, section) => ({
  x: x * T, y: y * T, width: w * T, height: h * T,
  properties: section ? [{ name: 'section', value: section }] : [],
});

// Kanto's outdoor layers: two layers under the walking one.
const charLayer = (v) => [{ name: 'ge_charLayer', value: v }];
const LAYERS = [
  { name: 'floor' }, { name: 'water' }, { name: 'subground' },
  { name: 'ground', properties: charLayer('ground') }, { name: 'middle' }, { name: 'top', properties: charLayer('top') },
];

function makeScene(zones, water = () => false) {
  let onPos;
  const scene = {
    findInteractions: () => zones,
    getPropertyFromTile: (o, k) => o.properties.find(p => p.name === k)?.value ?? null,
    isWaterTile: water,
    anims: { exists: () => true },
    add: { sprite: jest.fn(() => ({ setOrigin() { return this; }, setDepth(d) { this.depth = d; return this; }, play: jest.fn(), once: jest.fn() })) },
    config: { tilemap: { layers: LAYERS } },
    tilemaps: Object.fromEntries(LAYERS.map((l, i) => [l.name, { depth: i }])),
    gridEngine: { getCharLayer: () => 'ground', positionChangeStarted: () => ({ subscribe: (fn) => { onPos = fn; return { unsubscribe() {} }; } }) },
  };
  const g = new Grass(scene);
  g.init();
  g.event();
  const step = (x, y) => onPos?.({ charId: 'player', enterTile: { x, y } });
  return { scene, g, step };
}

describe('grass rustle', () => {
  afterEach(() => store.commit('game/SET_ON_SURF', false));

  test('rustles in grass zones, including ones with no section', () => {
    const { scene, step } = makeScene([zone(0, 0, 2, 2, 'grass'), zone(5, 5, 1, 1)]);
    step(1, 1); step(5, 5);
    expect(scene.add.sprite).toHaveBeenCalledTimes(2);
  });

  test('never rustles in surf zones', () => {
    const { scene, g, step } = makeScene([zone(0, 0, 3, 3, 'surf')]);
    expect(g.grassTiles).toHaveLength(0);
    step(1, 1);
    expect(scene.add.sprite).not.toHaveBeenCalled();
  });

  test('a grass zone overlapping water stays quiet on the water and while surfing', () => {
    const { scene, step } = makeScene([zone(0, 0, 3, 1, 'grass')], (x) => x === 2);
    step(2, 0);
    expect(scene.add.sprite).not.toHaveBeenCalled();
    store.commit('game/SET_ON_SURF', true);
    step(0, 0);
    expect(scene.add.sprite).not.toHaveBeenCalled();
    store.commit('game/SET_ON_SURF', false);
    step(0, 0);
    expect(scene.add.sprite).toHaveBeenCalledTimes(1);
  });

  test('the rustle draws at the depth of the layer the player walks on, over its grass', () => {
    const { scene, step } = makeScene([zone(0, 0, 1, 1)]);
    step(0, 0);
    expect(scene.add.sprite.mock.results[0].value.depth).toBe(3);
  });
});

describe('charLayerDepth', () => {
  const scene = (layers) => ({ config: { tilemap: { layers } }, tilemaps: Object.fromEntries(layers.map((l, i) => [l.name, { depth: i }])) });

  test('the depth of the layer GridEngine names the char layer after', () => {
    expect(charLayerDepth(scene(LAYERS), 'ground')).toBe(3);
    expect(charLayerDepth(scene(LAYERS), 'top')).toBe(5);
  });

  test('an unknown char layer falls back to the lowest one, a map without any to 0', () => {
    expect(charLayerDepth(scene(LAYERS), 'bridge')).toBe(3);
    expect(charLayerDepth(scene([{ name: 'floor' }]), 'ground')).toBe(0);
  });
});
