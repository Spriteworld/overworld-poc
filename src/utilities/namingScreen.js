/**
 * Open the naming screen (src/scenes/misc/NamingScreen.js) over a scene and wait for the name. Kept apart from
 * the scene so callers (and their tests) don't load Phaser scenes to ask for a name.
 */

/** The naming screen's scene key (its class name, as Preload registers scenes). */
export const NAMING_SCENE_KEY = 'NamingScreen';

/** Whether the game has the naming screen (a scene manager without it, e.g. in tests, can't open it). */
export function namingScreenAvailable(scene) {
  try {
    return !!scene?.scene?.get?.(NAMING_SCENE_KEY);
  } catch {
    return false;
  }
}

/**
 * Show the naming screen and resolve with the name: null when it was left blank (keep what was there), or when
 * the game has no naming screen. The player can't move while it is open, and gets back what they had after.
 * @param {Phaser.Scene} scene - any running scene (OverworldUI, a menu's scene)
 * @param {{title: string, maxChars?: number, initial?: string, page?: string,
 *   mon?: {species: number, shiny?: boolean, gender?: string}}} opts
 *   `mon.gender` is the symbol ('♂' / '♀' / ''), as `genderSymbol` gives it.
 * @returns {Promise<string|null>} what was typed (sanitize it before keeping it)
 */
export function openNamingScreen(scene, opts) {
  return new Promise((resolve) => {
    if (!namingScreenAvailable(scene)) { resolve(null); return; }
    const registry = scene.registry;
    const before = registry?.get('player_input');
    registry?.set('player_input', false);
    scene.scene.launch(NAMING_SCENE_KEY, {
      ...opts,
      onDone: (name) => {
        registry?.set('player_input', before);
        resolve(name);
      },
    });
    scene.scene.bringToTop(NAMING_SCENE_KEY);
  });
}
