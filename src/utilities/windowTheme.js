/**
 * The window theme: battle-pr's UI theme (see battle-pr docs/UI.md) chosen in
 * Options → Window Theme. It styles the pause menu, the textbox, the YES/NO
 * prompt and battles. See docs/MenuThemes.md.
 */
import { resolveTheme, themeKeys, getTheme } from '@spriteworld/battle';
import store from '../store/index.js';
import { getGameDef } from '../data/gameDef.js';
import {
  TEXT_STYLE, TEXT_STYLE_BOLD, TEXT_STYLE_BODY, TEXT_STYLE_HINT, TEXT_STYLE_SM, UI_COLORS,
} from '../objects/common/constants.js';

export const WINDOW_THEME_DEFAULT = 'auto';

/** @returns {string[]} the option's cycle: 'auto' then every registered theme */
export function windowThemeChoices() {
  return [WINDOW_THEME_DEFAULT, ...themeKeys()];
}

/** @returns {string} the label shown in Options */
export function windowThemeLabel(key) {
  if (key === WINDOW_THEME_DEFAULT) return 'Auto';
  try { return getTheme(key).label ?? key; } catch { return key; }
}

/** @returns {string} the stored theme key ('auto' when unset or unknown) */
export function windowThemeKey() {
  const key = store.state.game.windowTheme;
  return key && windowThemeChoices().includes(key) ? key : WINDOW_THEME_DEFAULT;
}

/**
 * The launch `theme` for a battle: the stored key, so 'auto' resolves by the
 * battle's own generation.
 * @returns {string}
 */
export function battleThemeSpec() {
  return windowThemeKey();
}

let _cache = { key: null, generation: null, theme: null };

/**
 * The resolved theme for the overworld UI ('auto' → the game's generation).
 * @returns {import('@spriteworld/battle').Theme}
 */
export function currentWindowTheme() {
  const key = windowThemeKey();
  const generation = getGameDef()?.generation ?? 3;
  if (_cache.key !== key || _cache.generation !== generation) {
    _cache = { key, generation, theme: resolveTheme(key, { generation }) };
  }
  return _cache.theme;
}

const cssToNumber = (css) => parseInt(String(css).replace('#', ''), 16);

/** Phaser text shadow config for a theme text style, `size` = font px. */
function shadowFor(ts, size) {
  if (!ts?.shadow) return { offsetX: 0, offsetY: 0, color: '#000000', blur: 0, stroke: false, fill: false };
  const d = Math.max(1, Math.round(size / 12));
  return { offsetX: d, offsetY: d, color: ts.shadow, blur: 0, stroke: false, fill: true };
}

/**
 * Recolour the menu's shared text styles and `UI_COLORS` (objects/common/constants.js)
 * in place from a theme. Screens rebuild their text from these, so call it
 * before a rebuild.
 * @param {import('@spriteworld/battle').Theme} [theme=currentWindowTheme()]
 * @returns {import('@spriteworld/battle').Theme}
 */
export function applyMenuTheme(theme = currentWindowTheme()) {
  const text = theme.text.window;
  const dim  = theme.text.windowDim ?? text;
  for (const style of [TEXT_STYLE, TEXT_STYLE_BOLD, TEXT_STYLE_BODY, TEXT_STYLE_SM]) {
    style.color  = text.color;
    style.shadow = shadowFor(text, parseInt(style.fontSize, 10));
  }
  TEXT_STYLE_HINT.color  = dim.color;
  TEXT_STYLE_HINT.shadow = shadowFor(dim, parseInt(TEXT_STYLE_HINT.fontSize, 10));
  UI_COLORS.text = text.color;
  UI_COLORS.dim  = dim.color;
  UI_COLORS.selected = (theme.text.windowSelected ?? text).color;
  UI_COLORS.line = cssToNumber(text.color);
  UI_COLORS.rule = cssToNumber(dim.color);
  return theme;
}
