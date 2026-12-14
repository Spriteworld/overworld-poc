import { getInputManager, Action } from './InputManager.js';
import store from '../store/index.js';
import { Window } from '@spriteworld/battle';
import { currentWindowTheme } from './windowTheme.js';
import { expandText } from './textTokens.js';

const CHAR_DELAY  = { normal: 30, fast: 10, instant: 0 }; // ms per character per speed
const CLOSE_DELAY = 500;  // ms after Z before textbox-disable fires
const PAD_X       = 16;   // horizontal inner padding (authored px)
const KIT_SCALE   = 2;    // authored px per battle-pr logical px (× uiScale on screen)
const DEPTH       = Number.MAX_SAFE_INTEGER - 10;

// Hold-to-fastforward: after the player keeps CONFIRM held for this long,
// the textbox starts auto-advancing (one tick per FF_TICK_MS). Single-tap
// confirms are unaffected because the threshold is only checked while held.
// Yes/no prompts run on a separate ChoicePrompt component that listens for
// edge-triggered confirm events, so this never auto-selects a choice.
const FF_HOLD_MS = 1000;
const FF_TICK_MS = 80;

/**
 * Split `text` into pages of at most 2 lines each. A blank line ends the page (the FRLG text's `\p`),
 * so the next page starts on the top line instead of with an empty one.
 * @param {string} text - Raw text; `\n` breaks lines.
 * @param {(line: string) => string[]} wrap - Word-wraps one line to the box's width.
 * @returns {string[]} The pages, each its lines joined with `\n`; `['']` for no text.
 */
export function paginate(text, wrap) {
  const pages = [];
  let page = [];
  const flush = () => {
    if (page.length) pages.push(page.join('\n'));
    page = [];
  };
  for (const para of text.split('\n')) {
    const wrapped = wrap(para).filter(line => line.trim() !== '');
    if (!wrapped.length) {
      flush();
      continue;
    }
    for (const line of wrapped) {
      page.push(line);
      if (page.length === 2) flush();
    }
  }
  flush();
  return pages.length ? pages : [''];
}

class TextBox {
  /**
   * @param {Phaser.Scene} scene - The Phaser scene this textbox belongs to.
   * @param {object} config - Configuration options.
   * @param {number} [config.fixedWidth=500] - Inner text area width in pixels.
   * @param {number} [config.fixedHeight=65] - Inner text area height in pixels.
   * @param {number} [config.wrapWidth] - Word-wrap width; defaults to fixedWidth.
   */
  constructor(scene, config) {
    this._scene = scene;

    this._authFW = config.fixedWidth  || 500;
    this._authFH = config.fixedHeight || 65;
    const FW = this._authFW;
    const FH = this._authFH;
    const ww = config.wrapWidth   || FW;

    // Authored (unscaled) box width. reposition() multiplies it by
    // store.state.game.uiScale every call to keep the textbox in sync with
    // the user's UI-scale preference. The height follows the theme's
    // message-window padding (see _applyTheme).
    this._authBoxW = FW + PAD_X * 2;
    this._maxBoxW  = this._authBoxW;

    // Background: the window theme's message window (battle-pr Window).
    this._theme = currentWindowTheme();
    this._bg = new Window(scene, 0, 0, this._authBoxW / KIT_SCALE, 40, { theme: this._theme, role: 'message' })
      .setScrollFactor(0)
      .setDepth(DEPTH);

    // Text — wrap + fixed size are in AUTHORED units; setScale multiplies
    // both the rendered text and (via reposition) the bg dims by uiScale.
    this._textObj = scene.add.text(0, 0, '', {
      fontSize:    '20px',
      color:       '#ffffff',
      wordWrap:    { width: ww, useAdvancedWrap: false },
      maxLines:    2,
    })
      .setScrollFactor(0)
      .setDepth(DEPTH + 1)
      .setFixedSize(FW, FH);

    // "next page / done" indicator
    this._arrow = scene.add.text(0, 0, '▼', { fontSize: '14px', color: '#c8a060' })
      .setScrollFactor(0)
      .setDepth(DEPTH + 2)
      .setOrigin(1, 1)
      .setVisible(false);

    this._applyTheme();
    this.reposition();

    // State
    this._pages       = [];
    this._pageIdx     = 0;
    this._fullText    = '';
    this._charIdx     = 0;
    this._typing      = false;
    this._timer       = null;
    this._closeOnce   = null; // pending once('keydown-Z') for close

    // Input: skip or advance (driven by InputManager so mobile controls work too)
    this._keyHandler = () => {
      if (this._typing) {
        this._skipTyping();
      } else if (!this._isLastPage()) {
        this._typeNextPage();
      }
    };
    getInputManager()?.on('confirm', this._keyHandler);
    getInputManager()?.on('cancel',  this._keyHandler);

    // Hold-to-fastforward: when text speed is "instant" AND CONFIRM has been
    // held > FF_HOLD_MS, the textbox pumps itself once every FF_TICK_MS (skip
    // typing → next page → close). Gated on text speed because the feature is
    // meant for players who already opted into the no-typing-animation mode.
    // Yes/no choice prompts intercept via 'textbox-ready' and set
    // `_intercepted`; the tick bails early in that case so a held key never
    // auto-picks an option.
    this._lastFastForwardAt = 0;
    this._onSceneUpdate = () => {
      if (!this._textObj.visible || this._intercepted) return;
      if ((store.state.game.textSpeed ?? 'normal') !== 'instant') return;
      const im = getInputManager();
      if (!im) return;
      if (im.getDuration(Action.CONFIRM) < FF_HOLD_MS) return;
      const now = Date.now();
      if (now - this._lastFastForwardAt < FF_TICK_MS) return;
      this._lastFastForwardAt = now;
      this._fastForwardStep();
    };
    this._scene.events.on('update', this._onSceneUpdate);

    // Hidden by default
    this._setChildrenVisible(false);
  }

  // ─── Public API ───────────────────────────────────────────────────────────

  /**
   * Begin displaying text, splitting it into pages and typing out the first page.
   * Accepts a plain string or an array of strings joined with newlines.
   * @param {string|string[]} text - The text to display.
   */
  start(text) {
    this._cancelPending();
    const raw = Array.isArray(text) ? text.join('\n') : text;

    const str = expandText(raw);
    this._pages   = this._paginate(str);
    this._pageIdx = 0;
    this._typeCurrentPage();
  }

  reposition() {
    const sw = this._scene.scale.width;
    const sh = this._scene.scale.height;
    const uiScale = store.state.game.uiScale ?? 1;
    const k = KIT_SCALE * uiScale; // screen px per logical px

    // The box visually grows with uiScale but stays clamped to the canvas
    // width so it doesn't run off-screen on small viewports / large scales.
    this._boxW = Math.min(this._maxBoxW * uiScale, sw - 40);
    this._boxH = this._authBoxH * uiScale;
    this._bx   = Math.floor((sw - this._boxW) / 2);
    this._by   = sh - this._boxH - 20;
    this._bg.resize(this._boxW / k, this._boxH / k).setScale(k).setPosition(this._bx, this._by);

    // Content box of the theme's message window, in screen px.
    const inner = this._bg.inner;
    const padL  = inner.x * k;
    const padR  = (this._bg.windowWidth - inner.x - inner.width) * k;
    const padY  = inner.y * k;

    // Text area in authored units (setScale handles the on-screen size).
    const availW = Math.max(40, (this._boxW - padL - padR) / uiScale);
    this._textObj.setFixedSize(availW, this._authFH);
    this._textObj.setWordWrapWidth(availW);

    // Text + arrow scale around their (x, y), so position the visible
    // top-left at the inner padding.
    this._textObj.setScale(uiScale);
    this._textObj.setPosition(this._bx + padL, this._by + padY);
    this._arrow.setScale(uiScale);
    this._arrow.setPosition(this._bx + this._boxW - padR, this._by + this._boxH - padY);
  }

  /**
   * Re-skin with a window theme (Options → Window Theme).
   * @param {object} [theme=currentWindowTheme()] resolved battle-pr theme
   */
  setTheme(theme = currentWindowTheme()) {
    this._theme = theme;
    this._bg.setTheme(theme);
    this._applyTheme();
    this.reposition();
  }

  /** Font, colours and box height from the theme's message window and text. */
  _applyTheme() {
    const theme = this._theme;
    const ts = theme.text.message ?? theme.text.window;
    this._textObj.setFontFamily(theme.font.family);
    this._textObj.setColor(ts.color);
    if (ts.shadow) this._textObj.setShadow(2, 2, ts.shadow, 0, false, true);
    else this._textObj.setShadow(0, 0, 'transparent', 0, false, false);
    this._arrow.setColor(ts.color);
    // Box height (authored) = text area + the window's top and bottom padding.
    this._bg.resize(this._authBoxW / KIT_SCALE, 40);
    this._authBoxH = this._authFH + this._bg.inner.y * 2 * KIT_SCALE;
  }

  /**
   * Show or hide the textbox and all its child objects.
   * Hiding also cancels any in-progress typing or close timers.
   * @param {boolean} visible - Whether the textbox should be visible.
   */
  setVisible(visible) {
    this._setChildrenVisible(visible);
    if (!visible) {
      this._cancelPending();
      this._typing = false;
      this._arrow.setVisible(false);
    }
  }

  /**
   * Remove all textbox game objects and detach keyboard listeners.
   * Call this when the scene shuts down.
   */
  destroy() {
    this._cancelPending();
    getInputManager()?.off('confirm', this._keyHandler);
    getInputManager()?.off('cancel',  this._keyHandler);
    if (this._onSceneUpdate) {
      this._scene.events?.off('update', this._onSceneUpdate);
      this._onSceneUpdate = null;
    }
    this._bg.destroy();
    this._textObj.destroy();
    this._arrow.destroy();
  }

  /**
   * One step of hold-to-fastforward: skip the current typing animation,
   * advance to the next page, or invoke the pending close listener if we
   * are sitting on the final page waiting for the player.
   */
  _fastForwardStep() {
    if (this._typing) {
      this._skipTyping();
    } else if (!this._isLastPage()) {
      this._typeNextPage();
    } else if (this._closeOnce) {
      this._closeOnce();
    }
  }

  // ─── Internal ─────────────────────────────────────────────────────────────

  /**
   * Set visibility on background, text, and arrow objects.
   * The arrow is always hidden when visibility is false.
   * @param {boolean} v - Desired visibility state.
   */
  _setChildrenVisible(v) {
    this._bg.setVisible(v);
    this._textObj.setVisible(v);
    if (!v) {
      this._arrow.setVisible(false);
    }
  }

  /**
   * Split `text` into pages of at most 2 wrapped lines each (`paginate`).
   * @param {string} text - Raw text to paginate.
   * @returns {string[]} Array of page strings, one entry per two-line page.
   */
  _paginate(text) {
    return paginate(text, line => this._textObj.getWrappedText(line));
  }

  /**
   * Begin character-by-character typing of the current page.
   * Resets the timer and clears existing text before starting.
   */
  _typeCurrentPage() {
    this._fullText = this._pages[this._pageIdx];
    this._charIdx  = 0;
    this._typing   = true;
    this._arrow.setVisible(false);
    this._textObj.setText('');

    if (this._timer) {
      this._timer.remove();
      this._timer = null;
    }

    const speed = store.state.game.textSpeed ?? 'normal';
    const delay = CHAR_DELAY[speed] ?? CHAR_DELAY.normal;

    if (delay === 0) {
      // Instant — reveal the whole page immediately.
      this._skipTyping();
      return;
    }

    this._timer = this._scene.time.addEvent({
      delay,
      repeat:   this._fullText.length - 1,
      callback: () => {
        this._charIdx++;
        this._textObj.setText(this._fullText.slice(0, this._charIdx));
        if (this._charIdx >= this._fullText.length) {
          this._onComplete();
        }
      },
    });
  }

  /**
   * Immediately reveal the full current page, skipping the typing animation.
   */
  _skipTyping() {
    if (this._timer) {
      this._timer.remove();
      this._timer = null;
    }
    this._textObj.setText(this._fullText);
    this._charIdx = this._fullText.length;
    this._typing  = false;
    this._onComplete();
  }

  /**
   * Advance to the next page and begin typing it.
   */
  _typeNextPage() {
    this._cancelPending();
    this._pageIdx++;
    this._typeCurrentPage();
  }

  /**
   * Returns true when the current page is the last one.
   * @returns {boolean}
   */
  _isLastPage() {
    return this._pageIdx >= this._pages.length - 1;
  }

  /**
   * Called when a page finishes typing. Shows the arrow indicator and,
   * on the last page, registers a one-shot Z listener to close the textbox.
   */
  _onComplete() {
    this._typing = false;
    this._arrow.setVisible(true);

    if (this._isLastPage()) {
      // Allow external code (e.g. yes_no script command) to intercept and suppress
      // the auto-close by emitting 'textbox-intercept' synchronously in response
      // to 'textbox-ready'.
      this._intercepted = false;
      const interceptHandler = () => { this._intercepted = true; };
      this._scene.game.events.once('textbox-intercept', interceptHandler);
      this._scene.game.events.emit('textbox-ready');
      // Clean up the intercept listener if nobody used it.
      this._scene.game.events.off('textbox-intercept', interceptHandler);
      if (this._intercepted) return;

      // Register a one-shot close listener on both confirm and cancel
      this._closeOnce = () => {
        const im = getInputManager();
        im?.off('confirm', this._closeOnce);
        im?.off('cancel',  this._closeOnce);
        this._closeOnce = null;
        this._scene.time.delayedCall(CLOSE_DELAY, () => {
          this._scene.game.events.emit('textbox-disable');
        });
      };
      const im = getInputManager();
      im?.on('confirm', this._closeOnce);
      im?.on('cancel',  this._closeOnce);
    }
  }

  /**
   * Cancel any in-flight typing timer and pending close listener.
   */
  _cancelPending() {
    if (this._timer) {
      this._timer.remove();
      this._timer = null;
    }
    if (this._closeOnce) {
      const im = getInputManager();
      im?.off('confirm', this._closeOnce);
      im?.off('cancel',  this._closeOnce);
      this._closeOnce = null;
    }
  }
}

var textBox = function (scene, x, y, config) {
  return new TextBox(scene, config || {});
};

export { textBox };
