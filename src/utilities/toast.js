import { Window, addText, centreTextOn } from '@spriteworld/battle';
import store from '../store/index.js';
import { currentWindowTheme } from './windowTheme.js';
import { KIT_SCALE } from '../objects/menus/kit.js';

// Logical px (× KIT_SCALE × the UI scale on screen, as the textbox and the item-get box).
/** A toast's height (logical px). */
export const TOAST_H = 28;
const TEXT = 12;
/** How long a toast takes to fade in, and out (ms). */
export const TOAST_FADE_MS = 450;
const HOLD_MS = 1500;
/** Above everything, the textbox (MAX_SAFE_INTEGER - 10) included. */
const DEPTH = Number.MAX_SAFE_INTEGER;

/**
 * A toast's window and its one line of `msg` in `theme`, the window sized to the text, with its top-left at (0, 0)
 * in logical px: for a container to hold. The pause menu's tracker draws the location's name with it.
 * @returns {Phaser.GameObjects.GameObject[]} the window, then the text
 */
export function toastParts(scene, msg, theme) {
  const label = addText(scene, 0, 0, msg, theme, 'window', { size: TEXT, add: false });
  const box = new Window(scene, 0, 0, TOAST_H, TOAST_H, { theme, add: false });
  const padL = box.inner.x;
  const padR = box.windowWidth - box.inner.x - box.inner.width;
  box.resize(Math.ceil(padL + label.displayWidth + padR), TOAST_H);
  label.setOrigin(0, 0).setX(padL);
  centreTextOn(label, TOAST_H / 2, { scene, theme, style: 'window', size: TEXT });
  return [box, label];
}

/**
 * A notification in the top-left corner (a location's name, "Progress saved!", a pad connected): one line in a
 * window of the current window theme (Options → Window Theme), sized to what it says, that fades in, holds and fades
 * out. The theme and the UI scale are read for each message, so a change from Options shows on the next one.
 */
class Toast {
  /**
   * @param {Phaser.Scene} scene - The Phaser scene this toast belongs to.
   * @param {number} x - Left edge of the toast in screen coordinates.
   * @param {number} y - Top edge of the toast in screen coordinates.
   */
  constructor(scene, x, y) {
    this.scene = scene;
    this.ox    = x;
    this.oy    = y;

    this._tween = null;
    this._timer = null;
    /** @type {Phaser.GameObjects.Container|null} the window and its text, for the message showing */
    this._box = null;
  }

  /**
   * Display a notification message. If a message is already visible its
   * animation is cancelled and replaced with the new text immediately.
   * The toast fades in, holds for 1.5 s, then fades out automatically.
   * @param {string} msg - The text to display.
   */
  showMessage(msg) {
    this.hide();
    const { scene } = this;

    const k = KIT_SCALE * (store.state.game.uiScale ?? 1); // canvas px per logical px
    this._box = scene.add.container(this.ox, this.oy, toastParts(scene, msg, currentWindowTheme()))
      .setScale(k).setDepth(DEPTH).setScrollFactor(0).setAlpha(0);

    const shown = this._box;
    this._tween = scene.tweens.add({
      targets:  shown,
      alpha:    1,
      duration: TOAST_FADE_MS,
      onComplete: () => {
        this._timer = scene.time.delayedCall(HOLD_MS, () => {
          this._tween = scene.tweens.add({
            targets:  shown,
            alpha:    0,
            duration: TOAST_FADE_MS,
            onComplete: () => {
              if (this._box !== shown) return;
              this._tween = null; // done: nothing to stop
              this.hide();
            },
          });
        });
      },
    });
  }

  /** Take the message away now (the screenshots start without one). */
  hide() {
    this._tween?.stop();
    this._timer?.remove();
    this._tween = null;
    this._timer = null;
    this._box?.destroy();
    this._box = null;
  }
}

var toast = function (scene, x, y, _config) {
  return new Toast(scene, x, y);
};

export { toast };
