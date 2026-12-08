// ─── UI screenshot options (npm run shots:ui; docs/Screenshots.md) ─────────
// Read from the environment so one run can be cut down:
//   SHOTS_THEMES=light,dark        window themes (default: every theme battle-pr registers, listed below)
//   SHOTS_SCALES=0.8,1,1.5 | all   UI scales (Options → UI Scale; `all` = every step the option offers)
//   SHOTS_VIEWPORTS=1920x1080,1280x720 browser window sizes (default 1920x1080)
//   SHOTS_SCREENS=bag,battle       only screens whose name contains one of these
//   SHOTS_OUT=docs/screenshots/ui  output folder (relative to the project)

/**
 * battle-pr's registered themes (`themeKeys()`; 'auto' is left out, it resolves to one of these). The overworld run
 * fails if the game registers a theme missing here, so a new theme is not silently skipped.
 */
export const ALL_THEMES = ['dark', 'light'];

/** Options → UI Scale's steps (src/utilities/uiScale.js UI_SCALES). */
export const ALL_SCALES = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5];

const list = (v) => (v ?? '').split(',').map(s => s.trim()).filter(Boolean);

export const THEMES = list(process.env.SHOTS_THEMES).length ? list(process.env.SHOTS_THEMES) : ALL_THEMES;

export const SCALES = process.env.SHOTS_SCALES === 'all'
  ? ALL_SCALES
  : (list(process.env.SHOTS_SCALES).length ? list(process.env.SHOTS_SCALES).map(Number) : [0.8, 1, 1.5]);

export const VIEWPORTS = (list(process.env.SHOTS_VIEWPORTS).length ? list(process.env.SHOTS_VIEWPORTS) : ['1920x1080'])
  .map((v) => {
    const [width, height] = v.split('x').map(Number);
    if (!(width > 0 && height > 0)) throw new Error(`SHOTS_VIEWPORTS: bad size "${v}" (use WIDTHxHEIGHT)`);
    return { width, height, name: `${width}x${height}` };
  });

export const SCREENS = list(process.env.SHOTS_SCREENS);

export const OUT_DIR = process.env.SHOTS_OUT ?? 'docs/screenshots/ui';

/** Is a screen wanted by SHOTS_SCREENS? */
export const wanted = name => SCREENS.length === 0 || SCREENS.some(s => name.includes(s));

/** Folder name for a UI scale: scale-0.8, scale-1, scale-1.5. */
export const scaleDir = s => `scale-${s}`;
