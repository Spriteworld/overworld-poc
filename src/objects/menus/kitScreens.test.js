import { PANEL, MESSAGE_H, columnLayout, gen3Caps, mapLabel, mixColor } from './kitPanel.js';
import UserScreen, { USER_ACTIONS, formatPlaytime } from './UserScreen.js';
import OptionScreen, { TABS } from './OptionScreen.js';
import { ON_TABS } from './TabCursor.js';
import OnlineScreen from './OnlineScreen.js';
import DebugScreen from './DebugScreen.js';
import store from '../../store/index.js';
import { multiplayerClient } from '@/multiplayer/Client.js';

jest.mock('@Data/gameState.js', () => ({
  gameState: { party: [], bag: {} }, getPlaytime: () => 0, saveGame: jest.fn(),
}));
jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { commit: jest.fn(), state: { game: { gameFlags: {}, textSpeed: 'normal' } } },
}));
// Client.js and protocol.js both map to __mocks__/multiplayer.js, so one factory serves both.
jest.mock('@/multiplayer/Client.js', () => ({
  multiplayerClient: { on: () => () => {}, connected: false, wsOpen: false, players: new Map(), updateProfile: jest.fn() },
  C2S: {}, S2C: {},
}));
jest.mock('@Scenes', () => ({}));
jest.mock('@/worlds/registry.js', () => ({
  WORLD_FILES: [{ maps: [{ fileName: 'a.tmj', x: 0, y: 0, width: 640, height: 640 }] }],
  WORLD_MAP_KEYS: { 'a.tmj': 'KantoPalletTown' },
  INSIDE_MAP_SCENE_KEYS: ['PalletHeroHouseF1'],
  WORLD_GAME_DEFS: {},
}));

/** A pause menu that draws nothing. */
function pauseMenu(extra = {}) {
  return {
    scene: { game: { events: { emit: jest.fn() }, config: { debug: { showFps: false, grid: { lines: true } } } } },
    _clearSubTexts: jest.fn(), reg: o => o, close: jest.fn(), _currentScreen: null, ...extra,
  };
}

describe('kitPanel', () => {
  test('the column layout fills the panel: the left column and the list side by side over the message box', () => {
    const L = columnLayout(PANEL);
    expect(L.message).toEqual({ x: PANEL.x, y: PANEL.y + PANEL.height - MESSAGE_H, width: PANEL.width, height: MESSAGE_H });
    expect(L.card.y).toBeGreaterThan(L.pager.y + L.pager.height);
    expect(L.hints.y).toBeGreaterThan(L.card.y + L.card.height);
    expect(L.hints.y + L.hints.height).toBeLessThan(L.message.y);
    expect(L.list.x).toBeGreaterThan(L.pager.x + L.pager.width);
    // The windows reach the message box's edges.
    expect(L.pager.x).toBe(L.message.x);
    expect(L.pager.y).toBe(PANEL.y);
    expect(L.list.x + L.list.width).toBe(L.message.x + L.message.width);
    expect(L.list.y + L.list.height).toBe(L.hints.y + L.hints.height);
  });

  test('mixColor moves a colour part of the way to another', () => {
    expect(mixColor(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(mixColor(0x000000, 0xffffff, 1)).toBe(0xffffff);
    expect(mixColor(0xe0e8f0, 0x404040, 0.5)).toBe(0x909498);
  });

  test('gen3Caps keeps POKé small; mapLabel splits scene keys into words', () => {
    expect(gen3Caps('Pokémon')).toBe('POKéMON');
    expect(mapLabel('KantoPalletTown')).toBe('KANTO PALLET TOWN');
    expect(mapLabel('Route1')).toBe('ROUTE 1');
    expect(mapLabel('PalletHeroHouseF1')).toBe('PALLET HERO HOUSE F1');
    expect(mapLabel(null)).toBe('—');
  });
});

describe('UserScreen', () => {
  test('▲▼ wrap through the names to change', () => {
    const user = new UserScreen(pauseMenu());
    user.build = jest.fn();
    user.nav(-1);
    expect(user.cursor).toBe(USER_ACTIONS.length - 1);
    user.nav(1);
    expect(user.cursor).toBe(0);
    expect(USER_ACTIONS.every(a => a.help)).toBe(true);
  });

  test('play time reads H:MM:SS', () => {
    expect(formatPlaytime(0)).toBe('0:00:00');
    expect(formatPlaytime(3725.9)).toBe('1:02:05');
  });
});

describe('OptionScreen', () => {
  beforeEach(() => { store.state.game.gameFlags = {}; store.commit.mockClear(); });

  const tabKeys = opts => opts._visibleOptions().map(o => o.key);

  test('opens on the first tab with the cursor on the tab strip', () => {
    const opts = new OptionScreen(pauseMenu());
    opts.build = jest.fn();
    opts.tabs.tab = 2;
    opts.tabs.cursor = 1;
    opts.reset();
    expect(opts.tabs.tab).toBe(0);
    expect(opts.tabs.cursor).toBe(ON_TABS);
    expect(TABS.map(t => gen3Caps(t.label))).toEqual(['GAME', 'BATTLE', 'GRAPHICS', 'SOUND']);
    expect(TABS.every(t => t.help && t.options.every(o => o.help))).toBe(true);
  });

  test('◄► on the tab strip change the tab, wrapping, and change no option', () => {
    const opts = new OptionScreen(pauseMenu());
    opts.build = jest.fn();
    opts.reset();
    opts.cycle(1);
    expect(opts.tabs.tab).toBe(1);
    expect(tabKeys(opts)).toEqual(['battleStyle', 'damageNumbers']);
    opts.cycle(-1);
    opts.cycle(-1);
    expect(opts.tabs.tab).toBe(TABS.length - 1);
    expect(tabKeys(opts)).toEqual(['bgmVolume', 'sfxVolume']);
    expect(opts.tabs.cursor).toBe(ON_TABS);
    expect(store.commit).not.toHaveBeenCalled();
  });

  test('▲▼ go through the tab\'s options and round by the tab strip; A on the strip goes in', () => {
    const opts = new OptionScreen(pauseMenu());
    opts.build = jest.fn();
    opts.reset();
    opts.tabs.tab = 1;
    opts.nav(1);
    expect(opts.tabs.cursor).toBe(0);
    opts.nav(1);
    expect(opts.tabs.cursor).toBe(1);
    opts.nav(1);
    expect(opts.tabs.cursor).toBe(ON_TABS);
    opts.nav(-1);
    expect(opts.tabs.cursor).toBe(1);
    opts.nav(-1);
    opts.nav(-1);
    expect(opts.tabs.cursor).toBe(ON_TABS);
    opts.confirm();
    expect(opts.tabs.cursor).toBe(0);
  });

  test('options not yet earned are left out of their tab', () => {
    const opts = new OptionScreen(pauseMenu());
    opts.build = jest.fn();
    opts.reset();
    expect(tabKeys(opts)).not.toContain('alwaysRun');
    store.state.game.gameFlags = { has_running_shoes: true };
    expect(tabKeys(opts)).toContain('alwaysRun');
    expect(tabKeys(opts)).not.toContain('autoSurf');
  });

  test('◄► change the cursor option', () => {
    const opts = new OptionScreen(pauseMenu());
    opts.build = jest.fn();
    opts.reset();
    opts.tabs.cursor = tabKeys(opts).indexOf('textSpeed');
    opts.cycle(1);
    expect(store.commit).toHaveBeenCalledWith('game/SET_TEXT_SPEED', 'fast');
  });

  test('Damage Numbers turns off and on', () => {
    const opts = new OptionScreen(pauseMenu());
    opts.build = jest.fn();
    opts.reset();
    opts.tabs.tab = 1;
    opts.tabs.cursor = tabKeys(opts).indexOf('damageNumbers');
    store.state.game.damageNumbers = true;
    expect(opts._getValue('damageNumbers')).toBe('On');
    opts.cycle(1);
    expect(store.commit).toHaveBeenCalledWith('game/SET_DAMAGE_NUMBERS', false);
    store.state.game.damageNumbers = false;
    expect(opts._getValue('damageNumbers')).toBe('Off');
    opts.confirm();
    expect(store.commit).toHaveBeenLastCalledWith('game/SET_DAMAGE_NUMBERS', true);
  });
});

describe('OnlineScreen', () => {
  test('the choices offline, and ▲▼ wrap through them', () => {
    const online = new OnlineScreen(pauseMenu());
    online.build = jest.fn();
    expect(online._status()).toBe('offline');
    expect(online._options().map(o => o.key)).toEqual(['join-global', 'create-room']);
    online.nav(1); online.nav(1);
    expect(online._cursor).toBe(0);
    online._connecting = true;
    expect(online._status()).toBe('connecting');
  });

  test('online it offers to disconnect', () => {
    multiplayerClient.connected = true;
    try {
      const online = new OnlineScreen(pauseMenu());
      expect(online._status()).toBe('online');
      expect(online._options().map(o => o.key)).toContain('disconnect');
    } finally {
      multiplayerClient.connected = false;
    }
  });
});

describe('DebugScreen', () => {
  function debug() {
    const screen = new DebugScreen(pauseMenu());
    screen._render = jest.fn();
    screen.build();
    return screen;
  }

  test('WARP lists the world spots and the maps of their own', () => {
    const screen = debug();
    expect(screen._items.map(i => i.label)).toEqual(['Test', 'KantoPalletTown', 'PalletHeroHouseF1']);
    expect(screen._items[1]).toMatchObject({ type: 'warp-world', tileX: 10, tileY: 10 });
  });

  test('opens on the tab strip; ▲▼ wrap through it, A goes into the tab', () => {
    const screen = debug();
    expect(screen.tabs.cursor).toBe(ON_TABS);
    screen.nav(-1);
    expect(screen.tabs.cursor).toBe(2);
    screen.nav(1);
    expect(screen.tabs.cursor).toBe(ON_TABS);
    screen.confirm();
    expect(screen.tabs.cursor).toBe(0);
  });

  test('◄► change the tab from the list too, on its first entry', () => {
    const screen = debug();
    screen.nav(-1);
    screen.tabNav(1);
    expect(screen.tabs.tab).toBe(1);
    expect(screen.tabs.cursor).toBe(0);
    expect(screen._items.map(i => i.key)).toEqual(['showFps', 'grid.lines']);
    screen.tabNav(-1);
    screen.tabNav(-1);
    expect(screen.tabs.tab).toBe(2);
  });

  test('Z switches a debug setting and marks the map for a reload', () => {
    const screen = debug();
    const setItem = jest.fn();
    globalThis.localStorage = { setItem };
    try {
      screen.tabNav(1);
      screen.confirm(); // into the tab
      screen.confirm();
    } finally {
      delete globalThis.localStorage;
    }
    expect(screen._menu.scene.game.config.debug.showFps).toBe(true);
    expect(setItem).toHaveBeenCalledWith('spriteworld_debug', expect.stringContaining('"showFps":true'));
    expect(screen._dirty).toBe(true);
  });
});
