// The UI scale option has a floor (utilities/uiScale.js UI_SCALE_MIN): smaller values, set or loaded from an
// older sw_options, are raised to it.
import { UI_SCALES, UI_SCALE_MIN, clampUiScale } from '../utilities/uiScale.js';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
}

function loadStore() {
  let store;
  jest.isolateModules(() => { store = require('./index.js').default; });
  return store;
}

describe('clampUiScale', () => {
  test('keeps the option\'s steps, raises smaller values, defaults non-numbers', () => {
    for (const s of UI_SCALES) expect(clampUiScale(s)).toBe(s);
    expect(UI_SCALE_MIN).toBe(0.8);
    expect(clampUiScale(0.5)).toBe(0.8);
    expect(clampUiScale('nope')).toBe(1);
    expect(clampUiScale(0)).toBe(1);
  });
});

describe('UI scale option', () => {
  beforeEach(() => { global.localStorage = memoryStorage(); });
  afterEach(() => { delete global.localStorage; });

  test('SET_UI_SCALE below the minimum stores the minimum', () => {
    const store = loadStore();
    store.commit('game/SET_UI_SCALE', 0.5);
    expect(store.state.game.uiScale).toBe(UI_SCALE_MIN);
  });

  test('a saved scale below the minimum loads as the minimum', () => {
    localStorage.setItem('sw_options', JSON.stringify({ uiScale: 0.5 }));
    expect(loadStore().state.game.uiScale).toBe(UI_SCALE_MIN);
  });

  test('a saved scale in range is kept', () => {
    localStorage.setItem('sw_options', JSON.stringify({ uiScale: 1.3 }));
    expect(loadStore().state.game.uiScale).toBe(1.3);
  });
});
