/**
 * The UI scale option (Options → UI Scale, and the title screen's options): a
 * multiplier on the textbox, the prompts, the toast and the pause menu.
 *
 * Below 0.8 the Gen3 font is too small to read on a normal window (at 0.5 its
 * capitals are about 8 px tall at 1280×720), so 0.8 is the smallest step. A
 * saved value below it is raised to it when the options are loaded.
 */

/** Options → UI Scale's steps. */
export const UI_SCALES = [0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0];

export const UI_SCALE_MIN = UI_SCALES[0];
export const UI_SCALE_DEFAULT = 1.0;

/**
 * A stored UI scale: a number no smaller than UI_SCALE_MIN (non-numbers mean
 * UI_SCALE_DEFAULT).
 * @param {*} v
 * @returns {number}
 */
export function clampUiScale(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.max(UI_SCALE_MIN, n) : UI_SCALE_DEFAULT;
}
