import { defaultParty } from '@Data/party.js';

/** How many species the dex has (Gen 3's national dex). */
export const DEX_SIZE = 386;

/** Every species seen and caught: what the dex shows while the `debug_fill_pokedex` flag is on. */
export const ALL_CAUGHT = Object.freeze(
  Object.fromEntries(
    Array.from({ length: DEX_SIZE }, (_, i) => [i + 1, Object.freeze({ seen: true, caught: true })])
  )
);

function defaultEntries() {
  const entries = {};
  defaultParty.forEach(p => { entries[p.species] = { seen: true, caught: true }; });
  return entries;
}

/**
 * Whether saved entries are the debug fill rather than progress: every species caught. Saves made while the fill
 * was written into the dex (before it became a view) hold this, and nobody catches all 386 in play.
 */
export function isDebugFill(entries) {
  if (!entries) return false;
  for (let id = 1; id <= DEX_SIZE; id++) if (!entries[id]?.caught) return false;
  return true;
}

/**
 * The Pokédex: seen / caught by national dex id. `entries` is the player's real progress and is what gets saved;
 * read the dex through the `entries` getter, which shows every species while the save's `debug_fill_pokedex` flag
 * is on (DEBUG → FLAGS), so switching the flag off shows the real dex again at once.
 */
export default {
  namespaced: true,

  state: () => ({
    entries: defaultEntries(), // nat_dex_id → { seen: bool, caught: bool }
  }),

  getters: {
    /** The dex as the game shows it: the real entries, or every species while the fill flag is on. */
    entries(state, _getters, rootState) {
      return rootState?.game?.gameFlags?.debug_fill_pokedex ? ALL_CAUGHT : state.entries;
    },
  },

  mutations: {
    SEE(state, natDexId) {
      if (!state.entries[natDexId]) {
        state.entries[natDexId] = { seen: true, caught: false };
      } else {
        state.entries[natDexId].seen = true;
      }
    },

    CATCH(state, natDexId) {
      state.entries[natDexId] = { seen: true, caught: true };
    },

    LOAD(state, saved) {
      // Replace, never merge: entries from another slot must not leak in.
      if (saved.pokedex) state.entries = { ...saved.pokedex };
    },

    /** The dex rebuilt as the given species caught (a save whose dex was overwritten by the debug fill). */
    REBUILD(state, species) {
      state.entries = Object.fromEntries(species.map(id => [id, { seen: true, caught: true }]));
    },

    RESET(state) {
      state.entries = defaultEntries();
    },
  },
};
