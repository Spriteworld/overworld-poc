/**
 * Compatibility shim for Phaser code.
 *
 * All game state now lives in Vuex modules (src/store/modules/).
 * This shim re-exposes the relevant slices under a flat `gameState` object
 * so existing Phaser imports need no changes.
 *
 *   import { gameState } from '@Data/gameState.js'
 *   gameState.party      → store.state.party.list   (same array reference)
 *   gameState.pokedex    → store.getters['pokedex/entries'] (all caught while debug_fill_pokedex is on)
 *   gameState.currentMap → store.state.game.currentMap  (writable)
 *   etc.
 */
import store from '../store/index.js';

export const gameState = Object.defineProperties({}, {
  game: {
    get: () => store.state.game,
    enumerable: true,
  },
  currentMap:  {
    get: () => store.state.game.currentMap,
    set: (v) => { store.state.game.currentMap = v; },
    enumerable: true,
  },
  playerTile: {
    get: () => store.state.game.playerTile,
    set: (v) => { store.commit('game/SET_PLAYER_TILE', v); },
    enumerable: true,
  },
  gameFlags: {
    get: () => store.state.game.gameFlags,
    enumerable: true
  },
  party: {
    get: () => store.state.party.list,
    enumerable: true
  },
  bag: { 
    get: () => store.state.bag, 
    enumerable: true 
  },
  pokedex: { 
    get: () => store.getters['pokedex/entries'],
    enumerable: true 
  },
});

/** Total playtime in seconds including the current unsaved session. */
export function getPlaytime() {
  return store.getters['game/playtime'];
}

/** Persist current state to localStorage. */
export function saveGame() {
  return store.dispatch('saveGame');
}

/**
 * Scene start data for the game the store holds (after loadGame): the saved
 * tile, and the map variant that was active when it was saved (a warp-variant
 * such as the lab's `oak_gives_mon`, which the map's scripts branch on with
 * `if_variant`). Without the variant, GameMap.init would also overwrite the
 * saved one with null. Used by every path that continues a save.
 * @returns {{ playerLocation: object, variant?: string }}
 */
export function savedStartParams() {
  const tile = store.state.game.playerTile;
  const playerLocation = (tile && (tile.x || tile.y))
    ? { x: tile.x, y: tile.y, charLayer: tile.charLayer }
    : {};
  const params = { playerLocation };
  if (store.state.game.mapVariant) params.variant = store.state.game.mapVariant;
  return params;
}

/** Load state from localStorage into the store. */
export function loadGame() {
  return store.dispatch('loadGame');
}
