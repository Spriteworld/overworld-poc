import { Menu, Window, addText, inkBounds } from '@spriteworld/battle';
import { getInputManager, Action } from './InputManager.js';
import { currentWindowTheme } from './windowTheme.js';
import store from '../store/index.js';

const DEPTH     = Number.MAX_SAFE_INTEGER - 9;   // above textbox (MAX - 10)
const MIN_W     = 48;   // logical px (battle-pr units)
const ROW_H     = 10;   // logical px
const TEXT_SIZE = 12;
const KIT_SCALE = 2;    // screen px per logical px, × uiScale
const GAP       = 3;    // logical px between the prompt and the textbox (scales with the UI)
const MARGIN    = 4;    // logical px kept clear of the screen edges

/**
 * Renders a small choice menu (YES/NO or arbitrary options) in the given scene:
 * a battle-pr Menu in the window theme (Options → Window Theme). Positioned
 * just above the textbox, flush with its right edge.
 *
 * Follows the UI scale option (Options → UI Scale): the window is drawn at
 * KIT_SCALE × uiScale like the textbox, and it re-lays itself out when the
 * scale or the window size changes while it is open. It is kept on screen
 * however large the scale is.
 *
 * Navigation (OverworldUI's InputManager, so keyboard, gamepad and mobile work):
 *   ▲/▼    move cursor
 *   Z      confirm selection
 *   X      cancel (selects last option — treated as "no")
 *
 * Long lists scroll: pass `opts.maxRows` to cap the visible rows.
 *
 * @param {Phaser.Scene} scene    - The scene to render in (typically OverworldUI).
 * @param {(string|{label: string, detail?: string})[]} choices - Choice labels, e.g. ['YES', 'NO'];
 *   an object adds a right-aligned `detail` (e.g. a level).
 * @param {Function}     onChoice - Called with the selected index after selection.
 * @param {{maxRows?: number}} [opts]
 */
export default class ChoicePrompt {
  constructor(scene, choices, onChoice, opts = {}) {
    const items = choices.map(c => (typeof c === 'string' ? { label: c } : c));
    const rows  = Math.max(1, Math.min(items.length, opts.maxRows ?? items.length));
    this._scene    = scene;
    this._choices  = items;
    this._cursor   = 0;
    this._onChoice = onChoice;

    const theme = currentWindowTheme();

    // Size the window from the theme's padding and the longest label.
    const probeWin = new Window(scene, 0, 0, 100, 100, { theme, role: 'menu', add: false });
    const inner = probeWin.inner;
    const padX = 100 - inner.width;
    const padY = 100 - inner.height;
    probeWin.destroy();
    const measure = (str) => {
      if (!str) return 0;
      const t = addText(scene, 0, 0, str, theme, 'window', { size: TEXT_SIZE, add: false });
      const w = t.displayWidth;
      t.destroy();
      return w;
    };
    const textW = Math.max(...items.map(({ label, detail }) => measure(label) + (detail ? measure(detail) + 12 : 0)));
    this._w = Math.max(MIN_W, Math.ceil(textW + padX + 16));
    // Each row's text starts below the top of its row (the font's space above
    // capitals) but reaches its bottom, so the frame's padding alone leaves more
    // room above the first row than below the last. Add the difference at the
    // bottom, measured on these labels (a descender needs the room, YES/NO don't).
    const allText = items.map(({ label, detail }) => `${label ?? ''}${detail ?? ''}`).join('');
    let ink = null;
    if (allText) {
      const probe = addText(scene, 0, 0, allText, theme, 'window', { size: TEXT_SIZE, add: false });
      ink = inkBounds(probe);
      probe.destroy();
    }
    const balance = ink ? Math.max(0, Math.round(ink.top + ink.bottom - ROW_H)) : 0;
    this._h = rows * ROW_H + padY + balance;

    this._menu = new Menu(scene, { x: 0, y: 0, width: this._w, height: this._h }, {
      theme, input: null, cancel: false, role: 'menu', rowHeight: ROW_H, textSize: TEXT_SIZE,
      rows, items,
    });
    this._menu.setScrollFactor(0).setDepth(DEPTH);
    this.layout();

    // Re-lay out on a UI scale change or a window resize. OverworldUI
    // registers its own handlers (which reposition the textbox) when it is
    // created, before any prompt exists, so they run first and this reads
    // the textbox's new place.
    this._layoutCb = () => this.layout();
    scene.scale?.on('resize', this._layoutCb);
    scene.game?.events.on('ui-scale-change', this._layoutCb);
    scene._activeChoicePrompt = this; // read by e2e/ui.spec.js

    // Input handlers
    this._upCb   = () => this._move(-1);
    this._downCb = () => this._move(1);
    this._okCb   = () => this._confirm();
    this._noCb   = () => this._cancel();

    const im = getInputManager();
    im?.on(Action.UP,      this._upCb);
    im?.on(Action.DOWN,    this._downCb);
    im?.on(Action.CONFIRM, this._okCb);
    im?.on(Action.CANCEL,  this._noCb);
  }

  /**
   * Scale and place the window: just above the textbox, flush with its right
   * edge. The textbox is centred and capped in width, so on a wide screen its
   * right edge is well inside the screen's. Without a textbox, the bottom-right
   * corner of the screen. Clamped so it never leaves the screen.
   */
  layout() {
    const scene = this._scene;
    const k  = KIT_SCALE * (store.state.game.uiScale ?? 1);
    const sw = scene.scale.width;
    const sh = scene.scale.height;
    const tb = scene.textbox;
    const hasBox = Number.isFinite(tb?._bx) && Number.isFinite(tb?._boxW) && Number.isFinite(tb?._by);
    const right  = hasBox ? tb._bx + tb._boxW : sw - 20;
    const bottom = hasBox ? tb._by : sh - 113;
    const pw = this._w * k;
    const ph = this._h * k;
    const m  = MARGIN * k;
    const x = Math.max(m, Math.min(right - pw, sw - m - pw));
    const y = Math.max(m, bottom - GAP * k - ph);
    this._menu.setScale(k).setPosition(Math.round(x), Math.round(y));
  }

  /** On-screen bounds of the window, in screen px. */
  getBounds() {
    const k = this._menu.scaleX;
    return { x: this._menu.x, y: this._menu.y, width: this._w * k, height: this._h * k };
  }

  // ─── Private ──────────────────────────────────────────────────────────────

  _render() {
    this._menu.setIndex(this._cursor);
  }

  _move(dir) {
    this._cursor = (this._cursor + dir + this._choices.length) % this._choices.length;
    this._render();
  }

  _confirm() {
    const idx = this._cursor;
    this._destroy();
    this._onChoice(idx);
  }

  _cancel() {
    // Cancel (X) always selects the last option — treat as "no".
    const idx = this._choices.length - 1;
    this._destroy();
    this._onChoice(idx);
  }

  _destroy() {
    const im = getInputManager();
    im?.off(Action.UP,      this._upCb);
    im?.off(Action.DOWN,    this._downCb);
    im?.off(Action.CONFIRM, this._okCb);
    im?.off(Action.CANCEL,  this._noCb);
    this._scene.scale?.off('resize', this._layoutCb);
    this._scene.game?.events.off('ui-scale-change', this._layoutCb);
    if (this._scene._activeChoicePrompt === this) this._scene._activeChoicePrompt = null;
    this._menu.destroy();
  }
}
