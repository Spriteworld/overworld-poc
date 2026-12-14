// Root Vuex store (store/index.js): save slots in localStorage, the one-shot legacy key layout move at import,
// global options (sw_options) hydration and auto-persist, and the saveGame / loadGame / clearSave actions.
// FOV and UI scale options have their own tests (options.fov.test.js, options.uiScale.test.js).

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
    keys: () => [...m.keys()],
  };
}

/**
 * A fresh copy of the store module (it runs the legacy move and options hydration at import), plus the module
 * instances it shares: test mode, the active game definition and item definitions.
 */
function loadStore() {
  let ctx;
  jest.isolateModules(() => {
    const mod = require('./index.js');
    const itemDefs = require('../data/itemDefs.js');
    itemDefs.registerItemDefs(require('../testing/itemDefsFixture.js').default);
    ctx = {
      mod,
      store:    mod.default,
      testMode: require('../data/testMode.js'),
      gameDef:  require('../data/gameDef.js'),
    };
  });
  return ctx;
}

const SAVE_FORMAT = 2;
const put  = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const read = (key) => JSON.parse(localStorage.getItem(key));

/** A minimal current-format sw_game blob. */
const gameBlob = (over = {}) => ({ saveFormat: SAVE_FORMAT, playerName: 'Ash', currentMap: 'KantoWorld', playtime: 42, savedAt: 1000, ...over });

beforeEach(() => { global.localStorage = memoryStorage(); });
afterEach(() => {
  delete global.localStorage;
  jest.restoreAllMocks();
});

// ─── Legacy single-save key layout ────────────────────────────────────────────

describe('legacy key move at import', () => {
  test('moves unsuffixed keys into slot 1 and points the active slot at it', () => {
    put('sw_game', { playerName: 'Old' });
    put('sw_party', [{ species: 1 }]);
    put('sw_bag', { items: [] });

    loadStore();

    expect(localStorage.getItem('sw_game')).toBeNull();
    expect(localStorage.getItem('sw_party')).toBeNull();
    expect(read('sw_game_slot1')).toEqual({ playerName: 'Old' });
    expect(read('sw_party_slot1')).toEqual([{ species: 1 }]);
    expect(read('sw_bag_slot1')).toEqual({ items: [] });
    expect(localStorage.getItem('sw_active_slot')).toBe('1');
  });

  test('lifts the option fields out of the legacy game blob into sw_options', () => {
    put('sw_game', { playerName: 'Old', textSpeed: 'fast', bgmVolume: 7, alwaysRun: true, money: 500 });

    const { store } = loadStore();

    expect(read('sw_options')).toMatchObject({ textSpeed: 'fast', bgmVolume: 7, alwaysRun: true });
    expect(read('sw_options')).not.toHaveProperty('money');
    expect(store.state.game.textSpeed).toBe('fast');
    expect(store.state.game.bgmVolume).toBe(7);
    expect(store.state.game.alwaysRun).toBe(true);
  });

  test('does not overwrite options that are already saved', () => {
    put('sw_options', { textSpeed: 'instant' });
    put('sw_game', { textSpeed: 'fast' });

    loadStore();

    expect(read('sw_options').textSpeed).toBe('instant');
  });

  test('a malformed legacy blob is still moved', () => {
    localStorage.setItem('sw_game', '{not json');
    loadStore();
    expect(localStorage.getItem('sw_game_slot1')).toBe('{not json');
    expect(localStorage.getItem('sw_options')).toBeNull();
  });

  test('keeps an existing active slot', () => {
    put('sw_game', { playerName: 'Old' });
    localStorage.setItem('sw_active_slot', '3');
    loadStore();
    expect(localStorage.getItem('sw_active_slot')).toBe('3');
  });

  test('does nothing once slot 1 exists', () => {
    put('sw_game', { playerName: 'Legacy' });
    put('sw_game_slot1', gameBlob());
    loadStore();
    expect(read('sw_game')).toEqual({ playerName: 'Legacy' });
    expect(read('sw_game_slot1').playerName).toBe('Ash');
  });

  test('the moved slot has no save format, so it lists as empty', () => {
    put('sw_game', { playerName: 'Old' });
    const { mod } = loadStore();
    expect(mod.listSaves()[0]).toEqual({ slot: 1, empty: true, outdated: true });
  });
});

// ─── listSaves / getActiveSlot ────────────────────────────────────────────────

describe('listSaves', () => {
  test('returns one entry per slot, empty when nothing is saved', () => {
    const { mod } = loadStore();
    expect(mod.SLOT_COUNT).toBe(3);
    expect(mod.listSaves()).toEqual([
      { slot: 1, empty: true },
      { slot: 2, empty: true },
      { slot: 3, empty: true },
    ]);
  });

  test('summarises current-format slots and flags outdated or malformed ones', () => {
    put('sw_game_slot1', gameBlob({ playtime: undefined }));
    put('sw_game_slot2', { saveFormat: 1, playerName: 'Old' });
    localStorage.setItem('sw_game_slot3', 'garbage');

    const { mod } = loadStore();
    const [one, two, three] = mod.listSaves();

    expect(one).toEqual({ slot: 1, empty: false, playerName: 'Ash', currentMap: 'KantoWorld', playtime: 0, savedAt: 1000 });
    expect(two).toEqual({ slot: 2, empty: true, outdated: true });
    expect(three).toEqual({ slot: 3, empty: true });
  });
});

describe('getActiveSlot', () => {
  test.each([
    [null, 1],
    ['2', 2],
    ['3', 3],
    ['0', 1],
    ['4', 1],
    ['abc', 1],
  ])('sw_active_slot %p reads as slot %i', (raw, expected) => {
    const { mod } = loadStore();
    if (raw != null) localStorage.setItem('sw_active_slot', raw);
    expect(mod.getActiveSlot()).toBe(expected);
  });
});

// ─── Global options ───────────────────────────────────────────────────────────

describe('global options', () => {
  test('saved options are applied when the store is created', () => {
    put('sw_options', { textSpeed: 'instant', sfxVolume: 9, autoSurf: true, windowTheme: 'dark', bogus: 1 });
    const { store } = loadStore();
    expect(store.state.game).toMatchObject({ textSpeed: 'instant', sfxVolume: 9, autoSurf: true, windowTheme: 'dark' });
    expect(store.state.game).not.toHaveProperty('bogus');
  });

  test('malformed saved options are ignored', () => {
    localStorage.setItem('sw_options', '{oops');
    const { store } = loadStore();
    expect(store.state.game.textSpeed).toBe('normal');
  });

  test.each([
    ['game/SET_TEXT_SPEED', 'fast', 'textSpeed'],
    ['game/SET_BGM_VOLUME', 11, 'bgmVolume'],
    ['game/SET_SFX_VOLUME', 4, 'sfxVolume'],
    ['game/SET_ALWAYS_RUN', true, 'alwaysRun'],
    ['game/SET_AUTO_SURF', true, 'autoSurf'],
    ['game/SET_NICKNAME_MODE', 'always', 'nicknameMode'],
    ['game/SET_BATTLE_STYLE', 'set', 'battleStyle'],
    ['game/SET_DAMAGE_NUMBERS', false, 'damageNumbers'],
    ['game/SET_WINDOW_THEME', 'light', 'windowTheme'],
  ])('%s is persisted to sw_options and survives a reload', (type, value, field) => {
    loadStore().store.commit(type, value);
    expect(read('sw_options')[field]).toBe(value);
    expect(loadStore().store.state.game[field]).toBe(value);
  });

  test('sw_options holds every option field and nothing per-slot', () => {
    loadStore().store.commit('game/SET_TEXT_SPEED', 'fast');
    expect(Object.keys(read('sw_options')).sort()).toEqual(
      ['alwaysRun', 'autoSurf', 'battleStyle', 'bgmVolume', 'damageNumbers', 'fov', 'nicknameMode', 'sfxVolume', 'textSpeed', 'uiScale', 'windowTheme'],
    );
  });

  test('non-option mutations do not write sw_options', () => {
    const { store } = loadStore();
    store.commit('game/ADD_MONEY', 100);
    store.commit('game/SET_MAP', 'Somewhere');
    expect(localStorage.getItem('sw_options')).toBeNull();
  });

  test('saveOptions writes the in-memory option fields', () => {
    const { store, mod } = loadStore();
    store.state.game.textSpeed = 'instant'; // bypass the auto-persisting mutation
    expect(localStorage.getItem('sw_options')).toBeNull();
    mod.saveOptions(store);
    expect(read('sw_options').textSpeed).toBe('instant');
  });
});

// ─── saveGame ─────────────────────────────────────────────────────────────────

describe('saveGame', () => {
  test('writes every slot key for the active slot and remembers the slot', () => {
    const { store } = loadStore();
    jest.spyOn(Date, 'now').mockReturnValue(5_000_000);
    store.commit('game/SET_ACTIVE_SLOT', 2);
    store.commit('game/SET_MAP', 'PalletTown');
    store.commit('party/LOAD', { party: [{ species: 25, level: 5, pid: 1 }], box: [{ species: 16, level: 3, pid: 2 }] });
    store.commit('bag/PICKUP', { name: 'Potion', qty: 3 });
    store.commit('pokedex/CATCH', 25);
    store.commit('overworld/COLLECT_ITEM', 'route1_potion');
    store.commit('quests/START', { id: 'some_quest' });
    store.commit('quests/TRACK', 'some_quest');

    store.dispatch('saveGame');

    const game = read('sw_game_slot2');
    expect(game).toMatchObject({ saveFormat: SAVE_FORMAT, currentMap: 'PalletTown', savedAt: 5_000_000 });
    expect(game.gameDef).toBeDefined();
    expect(read('sw_party_slot2')).toEqual([{ species: 25, level: 5, pid: 1 }]);
    expect(read('sw_box_slot2')).toEqual([{ species: 16, level: 3, pid: 2 }]);
    expect(read('sw_bag_slot2').medicine).toEqual([{ id: 'potion', label: 'Potion', quantity: 3 }]);
    expect(read('sw_pokedex_slot2')[25]).toEqual({ seen: true, caught: true });
    expect(read('sw_overworld_slot2')).toEqual({ collectedItems: ['route1_potion'] });
    expect(read('sw_quests_slot2')).toMatchObject({ byId: { some_quest: { status: 'active', stage: 0 } }, tracked: ['some_quest'] });
    expect(localStorage.getItem('sw_active_slot')).toBe('2');
    expect(localStorage.getItem('sw_game_slot1')).toBeNull();
  });

  test('global options and the transient active slot are not part of the slot save', () => {
    const { store } = loadStore();
    store.dispatch('saveGame');
    const game = read('sw_game_slot1');
    for (const k of ['textSpeed', 'bgmVolume', 'sfxVolume', 'alwaysRun', 'autoSurf', 'nicknameMode', 'battleStyle', 'damageNumbers', 'uiScale', 'fov', 'windowTheme', 'activeSlot']) {
      expect(game).not.toHaveProperty(k);
    }
  });

  test('folds the current session into the saved playtime', () => {
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    const { store } = loadStore();
    store.commit('game/LOAD', { playtime: 100 }); // sessionStart = 1_000_000
    now.mockReturnValue(1_030_000);               // 30 s later

    store.dispatch('saveGame');

    expect(read('sw_game_slot1').playtime).toBeCloseTo(130);
    expect(store.state.game.sessionStart).toBe(1_030_000);
  });

  test('is a no-op in test mode', () => {
    const { store, testMode } = loadStore();
    testMode.setTestMode(true);
    store.dispatch('saveGame');
    expect(localStorage.getItem('sw_game_slot1')).toBeNull();
    expect(localStorage.getItem('sw_active_slot')).toBeNull();
  });
});

// ─── loadGame ─────────────────────────────────────────────────────────────────

describe('loadGame', () => {
  test('a dex the old debug fill wrote into the save comes back as the species the player owns', async () => {
    const all = Object.fromEntries(Array.from({ length: 386 }, (_, i) => [i + 1, { seen: true, caught: true }]));
    put('sw_game_slot1', gameBlob({ gameFlags: { debug_fill_pokedex: false } }));
    put('sw_party_slot1', [{ species: 4 }, { species: 16 }]);
    put('sw_box_slot1', [{ species: 16 }, { species: 25 }]);
    put('sw_pokedex_slot1', all);

    const { store } = loadStore();
    await expect(store.dispatch('loadGame', 1)).resolves.toBe(true);

    expect(Object.keys(store.state.pokedex.entries).sort()).toEqual(['16', '25', '4']);
    expect(store.getters['pokedex/entries']).toBe(store.state.pokedex.entries);
    store.commit('game/PATCH_FLAGS', { debug_fill_pokedex: true });
    expect(Object.keys(store.getters['pokedex/entries'])).toHaveLength(386);
  });

  test('every Pokémon the player owns loads as caught: a starter from before gifts marked the dex', async () => {
    put('sw_game_slot1', gameBlob());
    put('sw_party_slot1', [{ species: 7 }]);
    put('sw_box_slot1', [{ species: 25 }]);
    put('sw_pokedex_slot1', { 16: { seen: true, caught: false }, 25: { seen: true, caught: false }, 19: { seen: true, caught: true } });

    const { store } = loadStore();
    await expect(store.dispatch('loadGame', 1)).resolves.toBe(true);

    expect(store.state.pokedex.entries).toEqual({
      7:  { seen: true, caught: true },
      16: { seen: true, caught: false },
      19: { seen: true, caught: true },
      25: { seen: true, caught: true },
    });
  });

  test('a saved slot round-trips into a fresh store', async () => {
    const a = loadStore().store;
    a.commit('game/SET_ACTIVE_SLOT', 3);
    a.commit('game/SET_MAP', 'ViridianCity');
    a.commit('game/SET_PLAYER_TILE', { x: 4, y: 9, charLayer: 'ground' });
    a.commit('game/PATCH_FLAGS', { has_pokedex: true });
    a.commit('game/SET_MAP_VAR', { map: 'ViridianCity', key: 'talked', value: 1 });
    a.commit('game/ADD_MONEY', 1234);
    a.commit('party/LOAD', { party: [{ species: 4, level: 7, pid: 9 }] });
    a.commit('bag/PICKUP', { name: 'Poké Ball', qty: 5 });
    a.commit('overworld/COLLECT_ITEM', 'viridian_ball');
    a.dispatch('saveGame');
    const saved = { ...a.state.game };

    const { store: b } = loadStore();
    expect(b.state.game.activeSlot).toBe(1);
    await expect(b.dispatch('loadGame', 3)).resolves.toBe(true);

    expect(b.state.game).toMatchObject({
      activeSlot: 3,
      seed: saved.seed,
      trainerId: saved.trainerId,
      secretId: saved.secretId,
      currentMap: 'ViridianCity',
      playerTile: { x: 4, y: 9, charLayer: 'ground' },
      mapVars: { ViridianCity: { talked: 1 } },
      money: 3000 + 1234,
    });
    expect(b.state.game.gameFlags.has_pokedex).toBe(true);
    expect(b.state.party.list).toEqual([{ species: 4, level: 7, pid: 9 }]);
    expect(b.state.bag.pokeballs).toEqual([{ id: 'poke_ball', label: 'Poké Ball', quantity: 5 }]);
    expect(b.state.overworld.collectedItems).toEqual(['viridian_ball']);
    expect(localStorage.getItem('sw_active_slot')).toBe('3');
  });

  test('defaults to the active slot', async () => {
    put('sw_game_slot2', gameBlob({ playerName: 'Gary' }));
    localStorage.setItem('sw_active_slot', '2');
    const { store } = loadStore();
    await expect(store.dispatch('loadGame')).resolves.toBe(true);
    expect(store.state.game.playerName).toBe('Gary');
    expect(store.state.game.activeSlot).toBe(2);
  });

  test('applies the slot\'s game definition', async () => {
    put('sw_game_slot1', gameBlob({ gameDef: { id: 'randomizer', learnsets: '4random' } }));
    const { store, gameDef } = loadStore();
    await store.dispatch('loadGame', 1);
    expect(gameDef.getGameDef()).toMatchObject({ id: 'randomizer', learnsets: '4random' });
  });

  test.each([
    ['an empty slot', null],
    ['an older save format', JSON.stringify({ saveFormat: 1, playerName: 'Old' })],
    ['a save with no format', JSON.stringify({ playerName: 'Old' })],
    ['malformed JSON', '{nope'],
  ])('returns false and loads nothing for %s', async (_label, raw) => {
    if (raw != null) localStorage.setItem('sw_game_slot1', raw);
    const { store } = loadStore();
    await expect(store.dispatch('loadGame', 1)).resolves.toBe(false);
    expect(store.state.game.playerName).toBe('Red');
    expect(localStorage.getItem('sw_active_slot')).toBeNull();
  });

  test('returns false when a sub-key is malformed', async () => {
    put('sw_game_slot1', gameBlob());
    localStorage.setItem('sw_party_slot1', '[broken');
    const { store } = loadStore();
    await expect(store.dispatch('loadGame', 1)).resolves.toBe(false);
  });

  test('tolerates missing party / bag / pokedex / overworld keys', async () => {
    put('sw_game_slot1', gameBlob());
    const { store } = loadStore();
    await expect(store.dispatch('loadGame', 1)).resolves.toBe(true);
    expect(store.state.party.list).toEqual([]);
    expect(store.state.overworld.collectedItems).toEqual([]);
    // A save from before quests: none started.
    expect(store.state.quests.byId).toEqual({});
  });

  test('loads the slot\'s quests', async () => {
    put('sw_game_slot1', gameBlob());
    put('sw_quests_slot1', { byId: { q: { status: 'done', stage: 1, times: 2 } }, tracked: [], battlesWon: 7 });
    const { store } = loadStore();
    await store.dispatch('loadGame', 1);
    expect(store.state.quests.byId.q).toEqual({ status: 'done', stage: 1, times: 2 });
    expect(store.state.quests.battlesWon).toBe(7);
  });

  test('switching slots replaces the per-slot state of the previous one', async () => {
    put('sw_game_slot1', gameBlob({
      playerName: 'One', clockDay: 5, mapVariant: 'night', money: 9999, gameFlags: { slot1_only: true },
      healLocation: { map: 'PewterPC', x: 1, y: 1 }, lastOutdoorLocation: { map: 'Pewter', x: 2, y: 2 },
    }));
    put('sw_party_slot1', [{ species: 1, pid: 1 }]);
    put('sw_overworld_slot1', { collectedItems: ['a'] });
    put('sw_quests_slot1', { byId: { q: { status: 'active', stage: 0 } } });
    put('sw_game_slot2', gameBlob({ playerName: 'Two', clockDay: null, mapVariant: null }));
    put('sw_party_slot2', [{ species: 7, pid: 2 }]);
    put('sw_overworld_slot2', { collectedItems: [] });

    const { store } = loadStore();
    await store.dispatch('loadGame', 1);
    await store.dispatch('loadGame', 2);

    expect(store.state.game).toMatchObject({ playerName: 'Two', clockDay: null, mapVariant: null, activeSlot: 2 });
    expect(store.state.party.list).toEqual([{ species: 7, pid: 2 }]);
    expect(store.state.overworld.collectedItems).toEqual([]);
    expect(store.state.quests.byId).toEqual({});
    // Fields slot 2 never set start from defaults, not from slot 1.
    expect(store.state.game.healLocation).toBeNull();
    expect(store.state.game.lastOutdoorLocation).toBeNull();
    expect(store.state.game.money).toBe(3000);
    expect(store.state.game.gameFlags.slot1_only).toBeUndefined();
  });

  test('loading a slot keeps the global options', async () => {
    put('sw_game_slot1', gameBlob());
    const { store } = loadStore();
    store.commit('game/SET_TEXT_SPEED', 'fast');
    await store.dispatch('loadGame', 1);
    expect(store.state.game.textSpeed).toBe('fast');
  });
});

// ─── clearSave ────────────────────────────────────────────────────────────────

describe('clearSave', () => {
  const fillSlot = (slot) => {
    for (const base of ['sw_game', 'sw_party', 'sw_box', 'sw_bag', 'sw_pokedex', 'sw_overworld', 'sw_quests']) {
      localStorage.setItem(`${base}_slot${slot}`, '{}');
    }
  };

  test('with a slot removes only that slot', () => {
    fillSlot(1);
    fillSlot(2);
    put('sw_options', { textSpeed: 'fast' });
    localStorage.setItem('sw_active_slot', '2');

    loadStore().store.dispatch('clearSave', 2);

    expect(localStorage.keys().filter(k => k.endsWith('_slot2'))).toEqual([]);
    expect(localStorage.keys().filter(k => k.endsWith('_slot1'))).toHaveLength(7);
    expect(localStorage.getItem('sw_active_slot')).toBe('2');
    expect(read('sw_options')).toEqual({ textSpeed: 'fast' });
  });

  test('with no slot removes every slot, legacy blobs and the active slot, but keeps options', () => {
    fillSlot(1);
    fillSlot(2);
    fillSlot(3);
    put('sw_options', { textSpeed: 'fast' });
    const { store } = loadStore();
    // Legacy keys written after import so the legacy move does not consume them.
    localStorage.setItem('sw_game', '{}');
    localStorage.setItem('sw_pokedex', '{}');
    localStorage.setItem('spriteworld_save', '{}');
    localStorage.setItem('sw_active_slot', '3');

    store.dispatch('clearSave');

    expect(localStorage.keys()).toEqual(['sw_options']);
  });

  test('resets the in-memory state of every module', () => {
    const { store } = loadStore();
    store.commit('game/SET_MAP', 'Elsewhere');
    store.commit('game/ADD_MONEY', 500);
    store.commit('party/LOAD', { party: [{ species: 1 }] });
    store.commit('bag/PICKUP', { name: 'Potion' });
    store.commit('overworld/COLLECT_ITEM', 'x');
    store.commit('quests/START', { id: 'q' });
    store.state.pokedex.entries = { 999: { seen: true, caught: false } };

    store.dispatch('clearSave', 1);

    expect(store.state.game.money).toBe(3000);
    expect(store.state.game.currentMap).not.toBe('Elsewhere');
    expect(store.state.party.list).toEqual([]);
    expect(store.state.bag.medicine).toEqual([]);
    expect(store.state.overworld.collectedItems).toEqual([]);
    expect(store.state.pokedex.entries[999]).toBeUndefined();
    expect(store.state.quests.byId).toEqual({});
  });
});
