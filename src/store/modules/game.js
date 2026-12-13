import { defaultGameFlags } from '@Data/gameFlags.js';
import { generateTid } from '@Utilities/tid.js';
import { getGameDef } from '@Data/gameDef.js';
import { FOV_MIN, FOV_MAX, FOV_DEFAULT } from '@Utilities/fovZoom.js';
import { clampUiScale } from '@Utilities/uiScale.js';

/** Nickname Pokémon option: 'ask' (YES / NO, the games' way), 'off' (never asked), 'always' (nuzlocke: named every time). */
export const NICKNAME_MODES = ['ask', 'off', 'always'];
/** Battle style option: 'shift' (offered a switch when a trainer's Pokémon faints) or 'set' (not). */
export const BATTLE_STYLES = ['shift', 'set'];
const oneOf = (list, v, fallback) => (list.includes(v) ? v : fallback);

const clampFov = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(FOV_MAX, Math.max(FOV_MIN, n)) : FOV_DEFAULT;
};

export default {
  namespaced: true,

  state: () => ({
    seed:         Math.floor(Math.random() * 0x100000000) >>> 0,
    trainerId:    generateTid(),
    secretId:     generateTid(), // Gen 3 secret ID: never shown; with trainerId it decides shininess
    playerName:   'Red',
    rivalName:    'Blue',
    playerSprite: 'red',
    onBike:        false,
    onSurf:        false,
    playerFacing:  'down',
    currentMap:   getGameDef().startScene,
    playerTile:   { ...getGameDef().startTile },
    gameFlags:    defaultGameFlags(),
    mapVars:      {},          // per-scene temporary variables: { [sceneName]: { [key]: value } }
    mapVariant:   null,        // variant string of the current map (passed via warp-variant)
    playtime:     0,           // accumulated seconds from previous sessions
    sessionStart: Date.now(),
    money:        3000,
    healLocation:        null,  // { map, x, y, charLayer } — set when player heals at a Pokémon Center
    lastOutdoorLocation: null, // { map, x, y, charLayer } — updated on every step on outdoor maps
    clockDay:     null,        // the clock's day number when days were last counted (utilities/clockDays.js)
    textSpeed:    'normal',    // 'normal' | 'fast' | 'instant'
    bgmVolume:    2,           // 0–20 (each step = 5%)
    sfxVolume:    2,           // 0–20 (each step = 5%)
    alwaysRun:    false,       // move at run speed without holding B (requires Running Shoes)
    autoSurf:     false,       // walking into water auto-mounts surf (requires has_surf)
    nicknameMode: 'ask',       // offer a nickname for new Pokémon: 'ask' | 'off' | 'always' (NICKNAME_MODES)
    battleStyle:  'shift',     // trainer battles: 'shift' offers a switch before their next Pokémon, 'set' doesn't
    damageNumbers: true,       // battles splash the HP lost and gained on the Pokémon
    uiScale:      1.0,         // multiplier on HUD/menu sizes — bigger value = larger UI
    fov:          FOV_DEFAULT, // overworld field of view, 0 (GBA 15x10 tiles, default) – 10 (widest)
    windowTheme:  'auto',      // battle-pr UI theme for menus, textbox and battles: 'auto' | 'light' | 'dark' (docs/MenuThemes.md)
    activeSlot:   1,           // transient — which save slot is currently loaded; not persisted
  }),

  getters: {
    playtime: (state) =>
      state.playtime + (Date.now() - state.sessionStart) / 1000,
  },

  mutations: {
    SET_MAP(state, map) {
      state.currentMap = map;
    },

    SET_PLAYER_TILE(state, tile) {
      state.playerTile = tile;
    },

    FLUSH_PLAYTIME(state) {
      state.playtime     += (Date.now() - state.sessionStart) / 1000;
      state.sessionStart  = Date.now();
    },

    SET_PLAYER_SPRITE(state, sprite) {
      state.playerSprite = sprite;
    },
    SET_TEXT_SPEED(state, speed) {
      state.textSpeed = speed;
    },
    SET_BGM_VOLUME(state, v) {
      state.bgmVolume = v;
    },
    SET_SFX_VOLUME(state, v) {
      state.sfxVolume = v;
    },
    SET_ALWAYS_RUN(state, v) {
      state.alwaysRun = !!v;
    },
    SET_AUTO_SURF(state, v) {
      state.autoSurf = !!v;
    },
    SET_NICKNAME_MODE(state, v) {
      state.nicknameMode = oneOf(NICKNAME_MODES, v, 'ask');
    },
    SET_BATTLE_STYLE(state, v) {
      state.battleStyle = oneOf(BATTLE_STYLES, v, 'shift');
    },
    SET_DAMAGE_NUMBERS(state, v) {
      state.damageNumbers = !!v;
    },
    SET_UI_SCALE(state, v) {
      state.uiScale = clampUiScale(v);
    },
    SET_FOV(state, v) {
      state.fov = clampFov(v);
    },
    SET_WINDOW_THEME(state, v) {
      state.windowTheme = v || 'auto';
    },

    SET_ON_BIKE(state, value) {
      state.onBike = value;
    },

    SET_ON_SURF(state, value) {
      state.onSurf = value;
    },

    SET_ACTIVE_SLOT(state, slot) {
      state.activeSlot = slot;
    },

    /**
     * Patch the global option fields (textSpeed, bgmVolume, sfxVolume,
     * alwaysRun, autoSurf). Called from the options loader at store init and
     * from the Options screen on change. These fields live globally — they
     * are intentionally NOT touched by per-slot LOAD / RESET.
     */
    APPLY_OPTIONS(state, opts) {
      if (opts == null) return;
      if (opts.textSpeed != null) state.textSpeed = opts.textSpeed;
      if (opts.bgmVolume != null) state.bgmVolume = opts.bgmVolume;
      if (opts.sfxVolume != null) state.sfxVolume = opts.sfxVolume;
      if (opts.alwaysRun != null) state.alwaysRun = !!opts.alwaysRun;
      if (opts.autoSurf  != null) state.autoSurf  = !!opts.autoSurf;
      if (opts.nicknameMode != null) state.nicknameMode = oneOf(NICKNAME_MODES, opts.nicknameMode, 'ask');
      if (opts.battleStyle  != null) state.battleStyle  = oneOf(BATTLE_STYLES, opts.battleStyle, 'shift');
      if (opts.damageNumbers != null) state.damageNumbers = !!opts.damageNumbers;
      if (opts.uiScale   != null) state.uiScale   = clampUiScale(opts.uiScale);
      if (opts.fov       != null) state.fov       = clampFov(opts.fov);
      if (opts.windowTheme != null) state.windowTheme = opts.windowTheme || 'auto';
    },

    SET_PLAYER_FACING(state, direction) {
      state.playerFacing = direction;
    },

    PATCH_FLAGS(state, overrides) {
      Object.assign(state.gameFlags, overrides);
    },

    SET_MAP_VAR(state, { map, key, value }) {
      if (!state.mapVars[map]) state.mapVars[map] = {};
      state.mapVars[map][key] = value;
    },

    SET_MAP_VARIANT(state, variant) {
      state.mapVariant = variant ?? null;
    },

    ADD_MONEY(state, amount) {
      const max = getGameDef().maxMoney ?? 999_999;
      state.money = Math.max(0, Math.min(max, state.money + amount));
    },

    SET_HEAL_LOCATION(state, location) {
      state.healLocation = location; // { map, x, y, charLayer }
    },

    SET_LAST_OUTDOOR_LOCATION(state, location) {
      state.lastOutdoorLocation = location; // { map, x, y, charLayer }
    },

    /** The clock's day number days were last counted to (utilities/clockDays.js). */
    SET_CLOCK_DAY(state, day) {
      state.clockDay = day;
    },

    LOAD(state, saved) {
      if (saved.seed        != null) state.seed        = saved.seed;
      // Pre-TID saves won't carry a trainerId — generate one on first load
      // and it'll get persisted on the next saveGame().
      state.trainerId = saved.trainerId ?? generateTid();
      state.secretId  = saved.secretId ?? generateTid();
      if (saved.playerName   != null) state.playerName   = saved.playerName;
      if (saved.rivalName    != null) state.rivalName    = saved.rivalName;
      if (saved.playerSprite != null) state.playerSprite = saved.playerSprite;
      if (saved.onBike        != null) state.onBike        = saved.onBike;
      if (saved.onSurf        != null) state.onSurf        = saved.onSurf;
      if (saved.playerFacing  != null) state.playerFacing  = saved.playerFacing;
      if (saved.currentMap  != null) state.currentMap  = saved.currentMap;
      if (saved.playerTile  != null) state.playerTile  = saved.playerTile;
      if (saved.gameFlags   != null) state.gameFlags   = saved.gameFlags;
      if (saved.mapVars     != null) state.mapVars     = saved.mapVars;
      if (saved.mapVariant  !== undefined) state.mapVariant = saved.mapVariant ?? null;
      if (saved.playtime     != null) state.playtime     = saved.playtime;
      if (saved.money        != null) state.money        = saved.money;
      state.healLocation        = saved.healLocation ?? null;
      state.lastOutdoorLocation = saved.lastOutdoorLocation ?? null;
      state.clockDay = saved.clockDay ?? null;
      // textSpeed / bgmVolume / sfxVolume / alwaysRun / autoSurf are global
      // options, not per-slot — loaded from sw_options at store init and
      // preserved across per-slot LOAD / RESET.
      state.sessionStart = Date.now();
    },

    RESET(state) {
      state.seed                = Math.floor(Math.random() * 0x100000000) >>> 0;
      state.trainerId           = generateTid();
      state.secretId            = generateTid();
      state.playerName          = 'Red';
      state.rivalName           = 'Blue';
      state.playerSprite        = 'red';
      state.onBike              = false;
      state.onSurf              = false;
      state.playerFacing        = 'down';
      state.currentMap          = getGameDef().startScene;
      state.playerTile          = { ...getGameDef().startTile };
      state.gameFlags           = defaultGameFlags();
      state.mapVars             = {};
      state.mapVariant          = null;
      state.playtime            = 0;
      state.sessionStart        = Date.now();
      state.money               = 3000;
      state.healLocation        = null;
      state.lastOutdoorLocation = null;
      state.clockDay            = null;
      // textSpeed / bgmVolume / sfxVolume / alwaysRun / autoSurf are global
      // options and intentionally NOT reset here. They persist across
      // new-game and slot switches.
    },
  },
};
