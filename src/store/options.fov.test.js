// FOV is a global option: saved to localStorage `sw_options` on every change
// and restored when the store is created (page reload).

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

describe('FOV option persistence', () => {
  beforeEach(() => { global.localStorage = memoryStorage(); });
  afterEach(() => { delete global.localStorage; });

  test('defaults to GBA with nothing saved', () => {
    expect(loadStore().state.game.fov).toBe(0);
  });

  test.each([0, 4, 10])('SET_FOV %i is written and survives a reload', (v) => {
    const a = loadStore();
    a.commit('game/SET_FOV', v);
    expect(JSON.parse(localStorage.getItem('sw_options')).fov).toBe(v);
    expect(loadStore().state.game.fov).toBe(v);
  });

  test('title-screen APPLY_OPTIONS path saves it too', () => {
    loadStore().commit('game/APPLY_OPTIONS', { fov: 3 });
    expect(loadStore().state.game.fov).toBe(3);
  });

  test('starting a new game (RESET) keeps the saved FOV', () => {
    const a = loadStore();
    a.commit('game/SET_FOV', 2);
    a.commit('game/RESET');
    expect(a.state.game.fov).toBe(2);
    expect(loadStore().state.game.fov).toBe(2);
  });

  test('older saved options without fov get the GBA default', () => {
    localStorage.setItem('sw_options', JSON.stringify({ textSpeed: 2 }));
    expect(loadStore().state.game.fov).toBe(0);
  });

  test('bad saved values fall back safely', () => {
    localStorage.setItem('sw_options', JSON.stringify({ fov: 99 }));
    expect(loadStore().state.game.fov).toBe(10);
    localStorage.setItem('sw_options', JSON.stringify({ fov: 'x' }));
    expect(loadStore().state.game.fov).toBe(0);
  });
});
