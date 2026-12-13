// game store module: per-slot game state (map, position, flags, money, playtime), global option mutations with
// clamping, and the LOAD / RESET pair that must leave the global options alone.
import game from './game.js';
import defaultFlags from '@Data/gameFlags.js';
import { getGameDef, setGameDef } from '@Data/gameDef.js';
import { FOV_MAX, FOV_MIN } from '@Utilities/fovZoom.js';
import { UI_SCALE_MIN } from '@Utilities/uiScale.js';
import { WORLD_GAME_DEFS } from '@/worlds/registry.js';

// The definition new games start from (getGameDef() falls back to the first one registered). A stand-in, so the
// test needs no world checked out.
WORLD_GAME_DEFS.test = { id: 'test', startScene: 'TestStart', startTile: { x: 2, y: 6, charLayer: 'ground' } };

const fresh = () => game.state();
const m = game.mutations;

afterEach(() => {
  jest.restoreAllMocks();
  setGameDef({});
});

// ─── Initial state ────────────────────────────────────────────────────────────

describe('initial state', () => {
  test('starts a new game at the definition\'s start scene and tile', () => {
    const s = fresh();
    const def = getGameDef();
    expect(s.currentMap).toBe(def.startScene);
    expect(s.playerTile).toEqual(def.startTile);
    expect(s.playerTile).not.toBe(def.startTile); // a copy: moving the player must not edit the def
    expect(s.money).toBe(3000);
    expect(s.activeSlot).toBe(1);
  });

  test('gets fresh 16-bit trainer and secret ids and a 32-bit seed', () => {
    const s = fresh();
    for (const id of [s.trainerId, s.secretId]) {
      expect(Number.isInteger(id)).toBe(true);
      expect(id).toBeGreaterThanOrEqual(0);
      expect(id).toBeLessThan(0x10000);
    }
    expect(s.seed).toBeGreaterThanOrEqual(0);
    expect(s.seed).toBeLessThan(0x100000000);
  });

  test('copies the default flags so one game cannot edit them for the next', () => {
    const s = fresh();
    expect(s.gameFlags).toEqual(defaultFlags);
    m.PATCH_FLAGS(s, { has_pokedex: !defaultFlags.has_pokedex });
    expect(defaultFlags.has_pokedex).not.toBe(s.gameFlags.has_pokedex);
  });
});

// ─── Playtime ─────────────────────────────────────────────────────────────────

describe('playtime', () => {
  test('the getter adds the running session to the stored seconds', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    const s = fresh();
    s.playtime = 60;
    now.mockReturnValue(25_000);
    expect(game.getters.playtime(s)).toBeCloseTo(75);
  });

  test('FLUSH_PLAYTIME moves the session into playtime and restarts the session', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(0);
    const s = fresh();
    now.mockReturnValue(4_500);
    m.FLUSH_PLAYTIME(s);
    expect(s.playtime).toBeCloseTo(4.5);
    expect(s.sessionStart).toBe(4_500);
    // Flushing again straight away adds nothing, and the getter agrees.
    m.FLUSH_PLAYTIME(s);
    expect(s.playtime).toBeCloseTo(4.5);
    expect(game.getters.playtime(s)).toBeCloseTo(4.5);
  });
});

// ─── Simple setters ───────────────────────────────────────────────────────────

describe('setters', () => {
  test.each([
    ['SET_MAP', 'PalletTown', 'currentMap'],
    ['SET_PLAYER_TILE', { x: 1, y: 2, charLayer: 'ground' }, 'playerTile'],
    ['SET_PLAYER_SPRITE', 'leaf', 'playerSprite'],
    ['SET_TEXT_SPEED', 'instant', 'textSpeed'],
    ['SET_BGM_VOLUME', 12, 'bgmVolume'],
    ['SET_SFX_VOLUME', 0, 'sfxVolume'],
    ['SET_ON_BIKE', true, 'onBike'],
    ['SET_ON_SURF', true, 'onSurf'],
    ['SET_ACTIVE_SLOT', 3, 'activeSlot'],
    ['SET_PLAYER_FACING', 'left', 'playerFacing'],
    ['SET_HEAL_LOCATION', { map: 'PokeCenter', x: 3, y: 4, charLayer: 'ground' }, 'healLocation'],
    ['SET_LAST_OUTDOOR_LOCATION', { map: 'Route1', x: 9, y: 9, charLayer: 'ground' }, 'lastOutdoorLocation'],
    ['SET_CLOCK_DAY', 17, 'clockDay'],
  ])('%s sets %p', (type, value, field) => {
    const s = fresh();
    m[type](s, value);
    expect(s[field]).toEqual(value);
  });

  test('SET_ALWAYS_RUN and SET_AUTO_SURF store booleans', () => {
    const s = fresh();
    m.SET_ALWAYS_RUN(s, 1);
    m.SET_AUTO_SURF(s, 'yes');
    expect(s.alwaysRun).toBe(true);
    expect(s.autoSurf).toBe(true);
    m.SET_ALWAYS_RUN(s, 0);
    m.SET_AUTO_SURF(s, undefined);
    expect(s.alwaysRun).toBe(false);
    expect(s.autoSurf).toBe(false);
  });

  test('damage numbers are on by default; SET_DAMAGE_NUMBERS stores a boolean', () => {
    const s = fresh();
    expect(s.damageNumbers).toBe(true);
    m.SET_DAMAGE_NUMBERS(s, 0);
    expect(s.damageNumbers).toBe(false);
    m.APPLY_OPTIONS(s, { damageNumbers: 1 });
    expect(s.damageNumbers).toBe(true);
  });

  test('SET_NICKNAME_MODE and SET_BATTLE_STYLE keep a known value, else the default', () => {
    const s = fresh();
    expect(s.nicknameMode).toBe('ask');
    expect(s.battleStyle).toBe('shift');
    m.SET_NICKNAME_MODE(s, 'always');
    m.SET_BATTLE_STYLE(s, 'set');
    expect(s.nicknameMode).toBe('always');
    expect(s.battleStyle).toBe('set');
    m.SET_NICKNAME_MODE(s, 'sometimes');
    m.SET_BATTLE_STYLE(s, 'swap');
    expect(s.nicknameMode).toBe('ask');
    expect(s.battleStyle).toBe('shift');
  });

  test('SET_WINDOW_THEME falls back to auto for an empty value', () => {
    const s = fresh();
    m.SET_WINDOW_THEME(s, 'dark');
    expect(s.windowTheme).toBe('dark');
    m.SET_WINDOW_THEME(s, '');
    expect(s.windowTheme).toBe('auto');
    m.SET_WINDOW_THEME(s, null);
    expect(s.windowTheme).toBe('auto');
  });

  test('SET_FOV rounds and clamps to the option range', () => {
    const s = fresh();
    m.SET_FOV(s, 3.6);
    expect(s.fov).toBe(4);
    m.SET_FOV(s, -5);
    expect(s.fov).toBe(FOV_MIN);
    m.SET_FOV(s, 50);
    expect(s.fov).toBe(FOV_MAX);
    m.SET_FOV(s, '7');
    expect(s.fov).toBe(7);
  });

  test('SET_MAP_VARIANT stores null for a missing variant', () => {
    const s = fresh();
    m.SET_MAP_VARIANT(s, 'night');
    expect(s.mapVariant).toBe('night');
    m.SET_MAP_VARIANT(s, undefined);
    expect(s.mapVariant).toBeNull();
  });
});

// ─── Flags and map variables ──────────────────────────────────────────────────

describe('flags and map variables', () => {
  test('PATCH_FLAGS merges into the existing flags', () => {
    const s = fresh();
    m.PATCH_FLAGS(s, { has_surf: true, custom_flag: 3 });
    expect(s.gameFlags.has_surf).toBe(true);
    expect(s.gameFlags.custom_flag).toBe(3);
    expect(s.gameFlags.has_bike).toBe(defaultFlags.has_bike);
  });

  test('SET_MAP_VAR keeps variables per scene', () => {
    const s = fresh();
    m.SET_MAP_VAR(s, { map: 'A', key: 'door', value: 'open' });
    m.SET_MAP_VAR(s, { map: 'A', key: 'count', value: 2 });
    m.SET_MAP_VAR(s, { map: 'B', key: 'door', value: 'shut' });
    m.SET_MAP_VAR(s, { map: 'A', key: 'count', value: 3 });
    expect(s.mapVars).toEqual({ A: { door: 'open', count: 3 }, B: { door: 'shut' } });
  });
});

// ─── Money ────────────────────────────────────────────────────────────────────

describe('ADD_MONEY', () => {
  test('adds and subtracts', () => {
    const s = fresh();
    m.ADD_MONEY(s, 250);
    expect(s.money).toBe(3250);
    m.ADD_MONEY(s, -1000);
    expect(s.money).toBe(2250);
  });

  test('never goes below zero', () => {
    const s = fresh();
    m.ADD_MONEY(s, -99_999);
    expect(s.money).toBe(0);
  });

  test('is capped at the definition\'s maxMoney', () => {
    const s = fresh();
    m.ADD_MONEY(s, 10_000_000);
    expect(s.money).toBe(999_999);
    setGameDef({ maxMoney: 5000 });
    m.ADD_MONEY(s, 1);
    expect(s.money).toBe(5000);
  });

  test('defaults to the Gen 3 cap when the definition has none', () => {
    setGameDef({ maxMoney: undefined });
    const s = fresh();
    m.ADD_MONEY(s, 10_000_000);
    expect(s.money).toBe(999_999);
  });
});

// ─── APPLY_OPTIONS ────────────────────────────────────────────────────────────

describe('APPLY_OPTIONS', () => {
  test('patches only the fields given', () => {
    const s = fresh();
    m.APPLY_OPTIONS(s, { textSpeed: 'fast', sfxVolume: 0 });
    expect(s.textSpeed).toBe('fast');
    expect(s.sfxVolume).toBe(0); // 0 is a real value, not "unset"
    expect(s.bgmVolume).toBe(2);
    expect(s.windowTheme).toBe('auto');
  });

  test('coerces and clamps like the single-field setters', () => {
    const s = fresh();
    m.APPLY_OPTIONS(s, { alwaysRun: 1, autoSurf: 0, uiScale: 0.1, fov: 99, windowTheme: '' });
    expect(s.alwaysRun).toBe(true);
    expect(s.autoSurf).toBe(false);
    expect(s.uiScale).toBe(UI_SCALE_MIN);
    expect(s.fov).toBe(FOV_MAX);
    expect(s.windowTheme).toBe('auto');
  });

  test('ignores a missing patch', () => {
    const s = fresh();
    const before = { ...s };
    m.APPLY_OPTIONS(s, null);
    m.APPLY_OPTIONS(s, undefined);
    expect(s).toEqual(before);
  });
});

// ─── LOAD / RESET ─────────────────────────────────────────────────────────────

const OPTION_PATCH = { textSpeed: 'instant', bgmVolume: 9, sfxVolume: 8, alwaysRun: true, autoSurf: true, nicknameMode: 'off', battleStyle: 'set', uiScale: 1.3, fov: 5, windowTheme: 'dark' };

describe('LOAD', () => {
  test('copies the saved per-slot fields', () => {
    const saved = {
      seed: 1234, trainerId: 111, secretId: 222, playerName: 'Ash', rivalName: 'Gary', playerSprite: 'leaf',
      onBike: true, onSurf: false, playerFacing: 'up', currentMap: 'Route1',
      playerTile: { x: 5, y: 6, charLayer: 'ground' }, gameFlags: { has_pokedex: true },
      mapVars: { Route1: { a: 1 } }, mapVariant: 'night', playtime: 99, money: 777,
      healLocation: { map: 'PC', x: 1, y: 1 }, lastOutdoorLocation: { map: 'Route1', x: 2, y: 2 }, clockDay: 4,
    };
    const s = fresh();
    m.LOAD(s, saved);
    expect(s).toMatchObject(saved);
  });

  test('restarts the session clock', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1);
    const s = fresh();
    now.mockReturnValue(777);
    m.LOAD(s, {});
    expect(s.sessionStart).toBe(777);
  });

  test('leaves the global options alone', () => {
    const s = fresh();
    m.APPLY_OPTIONS(s, OPTION_PATCH);
    m.LOAD(s, { textSpeed: 'normal', bgmVolume: 0, fov: 0, windowTheme: 'light', playerName: 'Ash' });
    expect(s).toMatchObject(OPTION_PATCH);
    expect(s.playerName).toBe('Ash');
  });

  test('keeps current values for fields the save lacks', () => {
    const s = fresh();
    m.SET_MAP(s, 'Kept');
    m.LOAD(s, { playerName: 'Ash' });
    expect(s.currentMap).toBe('Kept');
  });

  test('a save without trainer ids gets new ones', () => {
    const s = fresh();
    m.LOAD(s, {});
    expect(s.trainerId).toBeGreaterThanOrEqual(0);
    expect(s.trainerId).toBeLessThan(0x10000);
    expect(s.secretId).toBeGreaterThanOrEqual(0);
  });

  test('clockDay and mapVariant follow the save, including null', () => {
    const s = fresh();
    m.SET_CLOCK_DAY(s, 3);
    m.SET_MAP_VARIANT(s, 'night');
    m.LOAD(s, { mapVariant: null });
    expect(s.clockDay).toBeNull();
    expect(s.mapVariant).toBeNull();
  });

  test('healLocation and lastOutdoorLocation follow the save, including null', () => {
    const s = fresh();
    m.SET_HEAL_LOCATION(s, { map: 'PewterPC', x: 1, y: 1 });
    m.SET_LAST_OUTDOOR_LOCATION(s, { map: 'Pewter', x: 2, y: 2 });
    m.LOAD(s, { healLocation: null });
    expect(s.healLocation).toBeNull();
    expect(s.lastOutdoorLocation).toBeNull();
  });

  test('a mapVariant missing from the save keeps the current one', () => {
    const s = fresh();
    m.SET_MAP_VARIANT(s, 'night');
    m.LOAD(s, {});
    expect(s.mapVariant).toBe('night');
  });
});

describe('RESET', () => {
  test('returns every per-slot field to a new game', () => {
    const s = fresh();
    m.LOAD(s, {
      playerName: 'Ash', playerSprite: 'leaf', onBike: true, onSurf: true, playerFacing: 'up',
      currentMap: 'Route1', playerTile: { x: 9, y: 9 }, gameFlags: { x: 1 }, mapVars: { a: { b: 1 } },
      mapVariant: 'night', playtime: 500, money: 1, healLocation: {}, lastOutdoorLocation: {}, clockDay: 9,
    });

    m.RESET(s);

    const def = getGameDef();
    expect(s).toMatchObject({
      playerName: 'Red', rivalName: 'Blue', playerSprite: 'red', onBike: false, onSurf: false, playerFacing: 'down',
      currentMap: def.startScene, playerTile: def.startTile, gameFlags: defaultFlags, mapVars: {},
      mapVariant: null, playtime: 0, money: 3000, healLocation: null, lastOutdoorLocation: null, clockDay: null,
    });
  });

  test('rolls new ids and seed', () => {
    const rand = jest.spyOn(Math, 'random');
    const s = fresh();
    rand.mockReturnValue(0.5);
    m.RESET(s);
    expect(s.seed).toBe(0x80000000);
    expect(s.trainerId).toBe(0x8000);
    expect(s.secretId).toBe(0x8000);
  });

  test('leaves the global options and the active slot alone', () => {
    const s = fresh();
    m.APPLY_OPTIONS(s, OPTION_PATCH);
    m.SET_ACTIVE_SLOT(s, 2);
    m.RESET(s);
    expect(s).toMatchObject(OPTION_PATCH);
    expect(s.activeSlot).toBe(2);
  });

  test('uses the start scene of the active definition', () => {
    setGameDef({ startScene: 'CustomStart', startTile: { x: 1, y: 1, charLayer: 'ground' } });
    const s = fresh();
    m.SET_MAP(s, 'Elsewhere');
    m.RESET(s);
    expect(s.currentMap).toBe('CustomStart');
    expect(s.playerTile).toEqual({ x: 1, y: 1, charLayer: 'ground' });
  });
});
