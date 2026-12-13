import Phaser from 'phaser';
import {
  Window, addText, setTextStyle, applyScreen, SCREEN_WIDTH, pokemonIcon, ensureTexture,
} from '@spriteworld/battle';
import NamingKeyboard, { BUTTONS, PAGE_LABELS, ROW_COUNT, charAt } from '@Utilities/namingKeyboard.js';
import { getInputManager, Action } from '@Utilities/InputManager.js';
import InputManager from '@Utilities/InputManager.js';
import { currentWindowTheme } from '@Utilities/windowTheme.js';
import { NAMING_SCENE_KEY } from '@Utilities/namingScreen.js';
import { ASSETS_BASE } from '../../battle/assetsBase.js';

// ─── Layout (logical px on the battle UI's 384×216 screen) ──────────────────
const HEAD = { x: 16, y: 10, w: 352, h: 56 };
const KEYS = { x: 16, y: 74, w: 272, h: 110 };
const BTNS = { x: 296, y: 74, w: 72, h: 32, gap: 7 };
const HINT_Y = 194;
const ROW_H = 24;
const KEY_W = 18;
const KEY_H = 20;
const SLOT_W = 13;
const ICON_BOX = 36;
/** Key columns' x offsets: FR's sPageColumnXPos (letters grouped ABC / DEF␣ / .) scaled from 240 px wide. */
const COLUMN_X = {
  8: [0, 20, 40, 94, 114, 134, 154, 206],
  6: [0, 38, 76, 114, 152, 190],
};
const GENDER_COLORS = { '♂': '#5890f8', '♀': '#f86058' };
const BACKDROP = 0x284058;
const HINT_COLOR = '#e8f0f8';
const REPEAT_DELAY = 400;
const REPEAT_EVERY = 80;
const DIRECTIONS = [Action.UP, Action.DOWN, Action.LEFT, Action.RIGHT];

/**
 * The naming screen (pokefirered's src/naming_screen.c): a keyboard to pick a name from, or type into. Launch it
 * over another scene with `openNamingScreen` (src/utilities/namingScreen.js), not directly. The keyboard's rules
 * (pages, cursor, the button column, the name's length) are in src/utilities/namingKeyboard.js. This scene draws
 * them and feeds them input.
 *
 * Input comes through the InputManager (gamepad, mobile buttons, keyboard), captured for as long as the screen is
 * open, so the overworld underneath (textbox, pause menu, movement) gets none of it. As FR's buttons:
 * - A: press the key or button under the cursor.
 * - B: delete the last character.
 * - START: move to OK.
 * - SELECT: next page.
 * - The d-pad moves, repeating while held.
 * On a keyboard every character key types itself (Z and X too, so they are not A and B here), and the cursor goes
 * to OK so Enter finishes. Enter is A, Backspace / Esc delete, Tab is SELECT and the arrows move.
 *
 * Launch data:
 * - `title`: the question, e.g. "PIKACHU's nickname?".
 * - `maxChars`: the longest name.
 * - `initial`: starting text (FR starts blank).
 * - `mon`: `{species, shiny?, gender?}`, for the icon and ♂/♀.
 * - `onDone(name|null)`: called after the fade-out; null when the name was left blank.
 */
export default class NamingScreen extends Phaser.Scene {
  constructor() {
    super({ key: NAMING_SCENE_KEY });
  }

  init(data = {}) {
    this._title = data.title ?? 'Name?';
    this._mon = data.mon ?? null;
    this._onDone = typeof data.onDone === 'function' ? data.onDone : () => {};
    this.keyboard = new NamingKeyboard({ maxChars: data.maxChars, initial: data.initial, page: data.page });
    // The scene instance is reused, and its last run's objects were destroyed at shutdown.
    this._backdrop = null;
    this._closing = false;
    this._held = null;
    this._repeatAt = 0;
  }

  create() {
    this.theme = currentWindowTheme();
    this.cameras.main.setRoundPixels(true);
    this._fit();
    this.scale.on('resize', this._fit, this);

    this._backdrop = this.add.rectangle(0, 0, 1, 1, BACKDROP, 1).setOrigin(0);
    this._fitBackdrop();
    this._buildHeader();
    this._buildKeys();
    this._buildButtons();
    this._hint = addText(this, SCREEN_WIDTH / 2, HINT_Y, '', this.theme, 'window', { size: 7 })
      .setOrigin(0.5, 0).setColor(HINT_COLOR);
    this.render();

    // Input: the overworld's InputManager, captured; a scene opened before any exists (tests, the title) gets its own.
    this._ownIm = getInputManager() ? null : new InputManager(this);
    this._im = getInputManager() ?? this._ownIm;
    this._release = this._im.capture({
      action: (action) => this.handleAction(action),
      key: (event) => this.handleKey(event),
    });

    this.events.once('shutdown', this._cleanup, this);
    this.cameras.main.fadeIn(200, 0, 0, 0);
  }

  // ─── Input ─────────────────────────────────────────────────────────────────

  /** An InputManager action (any device). */
  handleAction(action) {
    if (this._closing) return;
    const kb = this.keyboard;
    switch (action) {
      case Action.UP: case Action.DOWN: case Action.LEFT: case Action.RIGHT:
        kb.move(action);
        this._held = action;
        this._repeatAt = this.game.loop.time + REPEAT_DELAY; // update()'s clock, not the scene's
        break;
      case Action.CONFIRM:
        if (kb.press() === 'ok') { this.finish(); return; }
        break;
      case Action.CANCEL:
        kb.backspace();
        break;
      case Action.MENU:
        kb.toOk();
        break;
      case Action.USE_ITEM:
        kb.swapPage();
        break;
      default:
        return;
    }
    this.render();
  }

  /**
   * A raw keydown, before it maps to an action. Characters type, and Backspace, Tab and Enter do their jobs here
   * (Enter would also send MENU). Arrows, Esc and the rest go on to become actions.
   * @param {KeyboardEvent} event
   * @returns {boolean} whether it was used
   */
  handleKey(event) {
    if (this._closing || event.ctrlKey || event.metaKey || event.altKey) return false;
    const kb = this.keyboard;
    if (event.key === 'Backspace') kb.backspace();
    else if (event.key === 'Tab') { if (event.repeat) return true; kb.swapPage(); }
    else if (event.key === 'Enter') {
      if (event.repeat) return true;
      if (kb.press() === 'ok') { event.preventDefault?.(); this.finish(); return true; }
    } else if (!kb.type(event.key)) return false;
    event.preventDefault?.();
    this.render();
    return true;
  }

  update(time) {
    if (this._closing || !this._held) return;
    if (!this._im.isDown(this._held)) {
      this._held = DIRECTIONS.find(d => this._im.isDown(d)) ?? null;
      this._repeatAt = time + REPEAT_DELAY;
      return;
    }
    if (time < this._repeatAt) return;
    this._repeatAt = time + REPEAT_EVERY;
    this.keyboard.move(this._held);
    this.render();
  }

  /** OK: fade out, close, then hand the name back. */
  finish() {
    if (this._closing) return;
    this._closing = true;
    const name = this.keyboard.result();
    this._release?.();
    this._release = null;
    this.cameras.main.once('camerafadeoutcomplete', () => {
      const done = this._onDone;
      this.scene.stop();
      done(name);
    });
    this.cameras.main.fadeOut(200, 0, 0, 0);
  }

  _cleanup() {
    this._release?.();
    this._release = null;
    this._ownIm?.destroy();
    this._ownIm = null;
    this.scale.off('resize', this._fit, this);
  }

  // ─── Layout ────────────────────────────────────────────────────────────────

  _fit() {
    this._view = applyScreen(this.cameras.main, this.scale.width, this.scale.height).view;
    if (this._backdrop) this._fitBackdrop();
  }

  _fitBackdrop() {
    const v = this._view;
    this._backdrop.setPosition(v.x - 1, v.y - 1).setSize(v.width + 2, v.height + 2);
  }

  _buildHeader() {
    const theme = this.theme;
    this._head = new Window(this, HEAD.x, HEAD.y, HEAD.w, HEAD.h, { theme });
    const inner = this._head.inner;
    let textX = inner.x;
    if (this._mon?.species) {
      const cx = inner.x + ICON_BOX / 2;
      const cy = HEAD.h / 2;
      const tex = pokemonIcon(this._mon.species, { shiny: !!this._mon.shiny });
      const show = () => {
        if (!this.sys.isActive() || !this._head?.active) return;
        const img = this.add.image(cx, cy, tex.key);
        img.setScale(ICON_BOX / Math.max(img.width, img.height, 1));
        this._head.add(img);
      };
      if (ensureTexture(this, tex, { basePath: ASSETS_BASE, done: show })) show();
      textX += ICON_BOX + 6;
    }
    this._titleText = addText(this, textX, inner.y, this._title, theme, 'window', { size: 10, add: false });
    this._head.add(this._titleText);

    // The entry: a slot per character, an underline under each, the next one marked.
    const slotsY = HEAD.h - inner.y - 18;
    this._slots = [];
    for (let i = 0; i < this.keyboard.maxChars; i++) {
      const x = textX + i * SLOT_W;
      const line = this.add.rectangle(x + 1, slotsY + 16, SLOT_W - 3, 1, 0x000000, 1).setOrigin(0);
      const text = addText(this, x + (SLOT_W - 1) / 2, slotsY, '', theme, 'window', { size: 12, add: false })
        .setOrigin(0.5, 0);
      this._head.add([line, text]);
      this._slots.push({ line, text });
    }
    const lineColor = Phaser.Display.Color.HexStringToColor(theme.text.window.color).color;
    for (const s of this._slots) s.line.setFillStyle(lineColor, 0.6);
    this._caret = this.add.rectangle(0, slotsY + 15, SLOT_W - 3, 2, lineColor, 1).setOrigin(0);
    this._head.add(this._caret);
    this.tweens.add({ targets: this._caret, alpha: 0.15, duration: 400, yoyo: true, repeat: -1 });

    const gender = this._mon?.gender;
    const symbol = gender === '♂' || gender === '♀' ? gender : null;
    if (symbol) {
      const gx = textX + this.keyboard.maxChars * SLOT_W + 4;
      const g = addText(this, gx, slotsY, symbol, theme, 'window', { size: 12, add: false });
      g.setColor(GENDER_COLORS[symbol]);
      this._head.add(g);
    }
  }

  _buildKeys() {
    this._keysWin = new Window(this, KEYS.x, KEYS.y, KEYS.w, KEYS.h, { theme: this.theme });
    const inner = this._keysWin.inner;
    this._keyOrigin = { x: inner.x + 6, y: inner.y + (inner.height - ROW_COUNT * ROW_H) / 2 + 2 };
    const highlight = this.theme.colors?.highlight ?? 0xd0d8e0;
    this._keyCursor = this.add.rectangle(0, 0, KEY_W, KEY_H, highlight, 1).setOrigin(0);
    this._keysWin.add(this._keyCursor);
    /** One text per key slot (8 per row, the widest page); pages fill them in. */
    this._keyTexts = [];
    for (let y = 0; y < ROW_COUNT; y++) {
      for (let x = 0; x < 8; x++) {
        const t = addText(this, 0, 0, '', this.theme, 'window', { size: 12, add: false }).setOrigin(0.5, 0);
        this._keysWin.add(t);
        this._keyTexts.push(t);
      }
    }
  }

  _buildButtons() {
    this._buttons = BUTTONS.map((kind, i) => {
      const y = BTNS.y + i * (BTNS.h + BTNS.gap);
      const win = new Window(this, BTNS.x, y, BTNS.w, BTNS.h, { theme: this.theme });
      const fill = this.add.rectangle(3, 3, BTNS.w - 6, BTNS.h - 6, this.theme.colors?.highlight ?? 0xd0d8e0, 1)
        .setOrigin(0).setVisible(false);
      const label = addText(this, BTNS.w / 2, BTNS.h / 2, '', this.theme, 'window', { size: 10, add: false })
        .setOrigin(0.5, 0.5);
      win.add([fill, label]);
      return { kind, win, fill, label };
    });
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  /** Redraw everything from the keyboard's state. */
  render() {
    const kb = this.keyboard;
    const theme = this.theme;

    // The entry.
    const chars = kb.chars;
    this._slots.forEach((s, i) => s.text.setText(chars[i] ?? ''));
    const next = Math.min(chars.length, kb.maxChars - 1);
    this._caret.setX(this._slots[next].line.x).setVisible(!kb.full);

    // The keys on this page.
    const cols = kb.columns;
    const xs = COLUMN_X[cols] ?? COLUMN_X[8];
    const { x: ox, y: oy } = this._keyOrigin;
    for (let y = 0; y < ROW_COUNT; y++) {
      for (let x = 0; x < 8; x++) {
        const t = this._keyTexts[y * 8 + x];
        if (x >= cols) { t.setVisible(false); continue; }
        const selected = !kb.onButtons && kb.x === x && kb.y === y;
        t.setVisible(true)
          .setPosition(ox + xs[x] + KEY_W / 2, oy + y * ROW_H + 2)
          .setText(charAt(kb.page, x, y));
        if (t.getData('selected') !== selected) {
          setTextStyle(t, theme, selected && theme.text.windowSelected ? 'windowSelected' : 'window');
          t.setData('selected', selected);
        }
      }
    }
    this._keyCursor.setVisible(!kb.onButtons);
    if (!kb.onButtons) this._keyCursor.setPosition(ox + xs[kb.x], oy + kb.y * ROW_H);

    // The buttons.
    const labels = { page: PAGE_LABELS[kb.nextPage], back: 'BACK', ok: 'OK' };
    for (const b of this._buttons) {
      const on = kb.onButtons && BUTTONS[kb.y] === b.kind;
      b.fill.setVisible(on);
      b.label.setText(labels[b.kind]);
    }

    this._hint.setText(this._im?._inputMode === 'controller'
      ? 'A  select    B  delete    SELECT  page    START  OK'
      : 'Type a name, or ←↑↓→ and Enter    Backspace  delete    Tab  page');
  }
}
