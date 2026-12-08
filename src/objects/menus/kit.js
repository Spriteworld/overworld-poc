/**
 * battle-pr UI kit widgets (Window, Menu) placed in the pause menu's 800×600
 * authored space. battle-pr lays widgets out in logical pixels; here a widget
 * is given an authored-pixel rect, built at 1/KIT_SCALE of it and scaled back
 * up, so screens keep their authored coordinates. See docs/MenuThemes.md.
 *
 * The menus are views: screens keep the cursor and call `setIndex`, because
 * OverworldUI's InputManager (keyboard, gamepad, mobile, hold-to-repeat)
 * already drives them. `select()` and an InputController are not used.
 */
import { Window, Menu } from '@spriteworld/battle';
import { currentWindowTheme } from '@Utilities/windowTheme.js';

/** Authored pixels per battle-pr logical pixel. */
export const KIT_SCALE = 2;

/** Nominal battle-pr text size for menu rows (drawn ~15 authored px tall). */
export const KIT_TEXT_SIZE = 12;

/**
 * A themed window.
 * @param {Phaser.Scene} scene
 * @param {number} x - authored px
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {{role?: string, scale?: number, theme?: object}} [opts]
 * @returns {import('@spriteworld/battle').Window}
 */
export function kitWindow(scene, x, y, w, h, { role = 'default', scale = KIT_SCALE, theme = currentWindowTheme() } = {}) {
  const win = new Window(scene, x, y, w / scale, h / scale, { theme, role, add: false });
  return win.setScale(scale);
}

/**
 * A themed list in its own window. Rows are `{label, value?, disabled?, detail?}`;
 * `detail` is drawn right-aligned (quantities, option values).
 * @param {Phaser.Scene} scene
 * @param {number} x - authored px
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {object} opts
 * @param {object[]} opts.items
 * @param {number} [opts.index=0]
 * @param {number} [opts.rowHeight=28] - authored px
 * @param {number} [opts.textSize=KIT_TEXT_SIZE]
 * @param {number} [opts.columns=1]
 * @param {number} [opts.scale=KIT_SCALE]
 * @param {string} [opts.role='menu']
 * @param {object} [opts.theme]
 * @returns {import('@spriteworld/battle').Menu}
 */
export function kitMenu(scene, x, y, w, h, opts) {
  const {
    items, index = 0, rowHeight = 28, textSize = KIT_TEXT_SIZE, scale = KIT_SCALE,
    theme = currentWindowTheme(), ...rest
  } = opts;
  const menu = new Menu(scene, { x: 0, y: 0, width: w / scale, height: h / scale }, {
    ...rest,
    theme,
    input: null,
    cancel: false,
    rowHeight: rowHeight / scale,
    textSize,
    rows: rest.rows ?? items.length,
    items: [],
  });
  menu.setItems(items, index);
  return menu.setPosition(x, y).setScale(scale);
}
