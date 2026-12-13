/**
 * Open the Town Map (src/scenes/misc/TownMap.js) over the game. Kept apart from the scene so callers (and their
 * tests) don't load Phaser scenes. The lookups are in townMap.js.
 */
import { TOWN_MAPS } from '../worlds/registry.js';
import { townMapFor, locatePlayer } from './townMap.js';

/** The Town Map's scene key (its class name, as Preload registers scenes). */
export const TOWN_MAP_SCENE_KEY = 'TownMap';

/**
 * What the Town Map shows for the player: the world's map and their square on it.
 * @param {object[]} townMaps registered maps (TOWN_MAPS)
 * @param {{map: string, x: number, y: number}} current the scene and tile the player is on
 * @param {{map: string, x: number, y: number}|null} lastOutdoor the store's lastOutdoorLocation
 * @param {(map: string, x: number, y: number) => ({x: number, y: number}|null)} [masterTileOf]
 * @returns {{townMap: object, player: object|null}|null} null when no map covers where they are
 */
export function townMapView(townMaps, current, lastOutdoor, masterTileOf) {
  const townMap = townMapFor(townMaps, current?.map) ?? townMapFor(townMaps, lastOutdoor?.map);
  if (!townMap) return null;
  return { townMap, player: locatePlayer(townMap.data, current, lastOutdoor, masterTileOf) };
}

/**
 * Show the Town Map for where the player is. The player can't move while it is open.
 * @param {Phaser.Scene} scene a running scene (OverworldUI)
 * @param {{map: string, x: number, y: number}} current the scene and tile the player is on
 * @param {{map: string, x: number, y: number}|null} lastOutdoor the store's lastOutdoorLocation
 * @returns {Promise<boolean>} resolves when it closes; false when there was no map to show
 */
export function openTownMap(scene, current, lastOutdoor) {
  return new Promise((resolve) => {
    // A merged outdoor map (KantoWorld) says which master cell a tile is on.
    const masterTileOf = (map, x, y) => {
      try { return scene.scene.get(map)?.masterTile?.(x, y) ?? null; } catch { return null; }
    };
    const view = townMapView(TOWN_MAPS, current, lastOutdoor, masterTileOf);
    let available = false;
    try { available = !!scene.scene.get(TOWN_MAP_SCENE_KEY); } catch { /* no scene manager */ }
    if (!view || !available) { resolve(false); return; }

    const registry = scene.registry;
    const before = registry?.get('player_input');
    registry?.set('player_input', false);
    scene.scene.launch(TOWN_MAP_SCENE_KEY, {
      ...view,
      onDone: () => {
        registry?.set('player_input', before);
        resolve(true);
      },
    });
    scene.scene.bringToTop(TOWN_MAP_SCENE_KEY);
  });
}
