// A small, controlled theme registry in place of battle-pr's.
jest.mock('@spriteworld/battle', () => {
  const mockThemes = {
    dark:  { key: 'dark', label: 'Dark' },
    gen3:  { key: 'gen3', label: 'FireRed' },
    plain: { key: 'plain' }, // no label
  };
  return {
    themeKeys:    jest.fn(() => Object.keys(mockThemes)),
    getTheme:     jest.fn((key) => {
      if (!mockThemes[key]) throw new RangeError(`Unknown theme ${key}`);
      return mockThemes[key];
    }),
    resolveTheme: jest.fn((key, { generation }) => ({ resolvedFrom: key, generation })),
  };
});
jest.mock('../store/index.js', () => ({ __esModule: true, default: { state: { game: {} } } }));
jest.mock('../data/gameDef.js', () => ({ getGameDef: jest.fn(() => ({ generation: 3 })) }));

import { resolveTheme } from '@spriteworld/battle';
import store from '../store/index.js';
import { getGameDef } from '../data/gameDef.js';
import {
  TEXT_STYLE, TEXT_STYLE_BOLD, TEXT_STYLE_BODY, TEXT_STYLE_HINT, TEXT_STYLE_SM, UI_COLORS,
} from '../objects/common/constants.js';
import {
  WINDOW_THEME_DEFAULT, windowThemeChoices, windowThemeLabel, windowThemeKey, battleThemeSpec,
  currentWindowTheme, applyMenuTheme,
} from './windowTheme.js';

beforeEach(() => {
  store.state.game = {};
  getGameDef.mockReturnValue({ generation: 3 });
  resolveTheme.mockClear();
});

// ─── Choices and labels ───────────────────────────────────────────────────────

describe('windowThemeChoices', () => {
  test('is "auto" followed by every registered theme', () => {
    expect(WINDOW_THEME_DEFAULT).toBe('auto');
    expect(windowThemeChoices()).toEqual(['auto', 'dark', 'gen3', 'plain']);
  });
});

describe('windowThemeLabel', () => {
  test('"auto" reads Auto', () => {
    expect(windowThemeLabel('auto')).toBe('Auto');
  });

  test('a theme shows its label, or its key when it has none', () => {
    expect(windowThemeLabel('gen3')).toBe('FireRed');
    expect(windowThemeLabel('plain')).toBe('plain');
  });

  test('an unknown key shows the key rather than throwing', () => {
    expect(windowThemeLabel('removed-theme')).toBe('removed-theme');
  });
});

// ─── Stored key ───────────────────────────────────────────────────────────────

describe('windowThemeKey / battleThemeSpec', () => {
  test('is the stored theme when it is a known choice', () => {
    store.state.game.windowTheme = 'gen3';
    expect(windowThemeKey()).toBe('gen3');
    expect(battleThemeSpec()).toBe('gen3');
  });

  test('falls back to "auto" when unset or unknown', () => {
    expect(windowThemeKey()).toBe('auto');
    store.state.game.windowTheme = 'deleted';
    expect(windowThemeKey()).toBe('auto');
    expect(battleThemeSpec()).toBe('auto');
  });
});

// ─── currentWindowTheme ───────────────────────────────────────────────────────

describe('currentWindowTheme', () => {
  test('resolves the stored key by the game\'s generation', () => {
    store.state.game.windowTheme = 'dark';
    getGameDef.mockReturnValue({ generation: 1 });
    expect(currentWindowTheme()).toEqual({ resolvedFrom: 'dark', generation: 1 });
  });

  test('defaults to generation 3 when the game def has none', () => {
    store.state.game.windowTheme = 'plain';
    getGameDef.mockReturnValue({});
    expect(currentWindowTheme()).toEqual({ resolvedFrom: 'plain', generation: 3 });
  });

  test('caches the theme until the key or the generation changes', () => {
    store.state.game.windowTheme = 'gen3';
    getGameDef.mockReturnValue({ generation: 2 });
    const first = currentWindowTheme();
    expect(currentWindowTheme()).toBe(first);
    expect(resolveTheme).toHaveBeenCalledTimes(1);

    store.state.game.windowTheme = 'dark';
    expect(currentWindowTheme()).toEqual({ resolvedFrom: 'dark', generation: 2 });

    getGameDef.mockReturnValue({ generation: 3 });
    expect(currentWindowTheme()).toEqual({ resolvedFrom: 'dark', generation: 3 });
    expect(resolveTheme).toHaveBeenCalledTimes(3);
  });
});

// ─── applyMenuTheme ───────────────────────────────────────────────────────────

describe('applyMenuTheme', () => {
  const BODY_STYLES = [TEXT_STYLE, TEXT_STYLE_BOLD, TEXT_STYLE_BODY, TEXT_STYLE_SM];
  const NO_SHADOW = { offsetX: 0, offsetY: 0, color: '#000000', blur: 0, stroke: false, fill: false };

  test('recolours every shared text style and UI_COLORS in place, and returns the theme', () => {
    const theme = {
      text: {
        window:         { color: '#f8f8f8', shadow: '#686868' },
        windowDim:      { color: '#a0a0a0', shadow: null },
        windowSelected: { color: '#ffd000' },
      },
    };
    expect(applyMenuTheme(theme)).toBe(theme);

    for (const style of BODY_STYLES) {
      expect(style.color).toBe('#f8f8f8');
      expect(style.shadow).toEqual({ offsetX: 1, offsetY: 1, color: '#686868', blur: 0, stroke: false, fill: true });
    }
    expect(TEXT_STYLE_HINT.color).toBe('#a0a0a0');
    expect(TEXT_STYLE_HINT.shadow).toEqual(NO_SHADOW);
    expect(UI_COLORS).toEqual({ text: '#f8f8f8', dim: '#a0a0a0', selected: '#ffd000', line: 0xf8f8f8, rule: 0xa0a0a0 });
  });

  test('a theme without dim or selected colours uses the window text colour for both', () => {
    applyMenuTheme({ text: { window: { color: '#181818' } } });

    expect(BODY_STYLES.every(s => s.color === '#181818')).toBe(true);
    expect(TEXT_STYLE.shadow).toEqual(NO_SHADOW);
    expect(TEXT_STYLE_HINT.color).toBe('#181818');
    expect(UI_COLORS).toMatchObject({ dim: '#181818', selected: '#181818', line: 0x181818, rule: 0x181818 });
  });

  test('keeps the styles\' fonts and sizes', () => {
    applyMenuTheme({ text: { window: { color: '#123456' } } });
    expect(TEXT_STYLE).toMatchObject({ fontFamily: 'Gen3', fontSize: '14px' });
    expect(TEXT_STYLE_SM.fontSize).toBe('11px');
  });

  test('with no argument it applies the current window theme', () => {
    resolveTheme.mockReturnValueOnce({ text: { window: { color: '#00ff00' } } });
    store.state.game.windowTheme = 'plain';
    getGameDef.mockReturnValue({ generation: 9 }); // a key/generation pair not cached yet
    applyMenuTheme();
    expect(UI_COLORS.text).toBe('#00ff00');
  });
});
