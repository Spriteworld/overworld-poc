jest.mock('phaser', () => {
  const actual = jest.requireActual('phaser');
  const P = actual.default ?? actual;
  return { __esModule: true, ...P, default: { ...P, Animations: { ...(P.Animations || {}), Events: { ANIMATION_COMPLETE: 'animationcomplete' } } } };
});

import Grass from './grass.js';
import store from '../../store/index.js';

const T = 32;
const zone = (x, y, w, h, section) => ({
  x: x * T, y: y * T, width: w * T, height: h * T,
  properties: section ? [{ name: 'section', value: section }] : [],
});

function makeScene(zones, water = () => false) {
  let onPos;
  const scene = {
    findInteractions: () => zones,
    getPropertyFromTile: (o, k) => o.properties.find(p => p.name === k)?.value ?? null,
    isWaterTile: water,
    anims: { exists: () => true },
    add: { sprite: jest.fn(() => ({ setOrigin() { return this; }, setDepth() { return this; }, play: jest.fn(), once: jest.fn() })) },
    gridEngine: { positionChangeStarted: () => ({ subscribe: (fn) => { onPos = fn; return { unsubscribe() {} }; } }) },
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
});
