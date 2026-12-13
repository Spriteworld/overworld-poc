import { getKeybindLabel } from './InputManager.js';
import store from '../store/index.js';
import { getSpeciesDisplayName } from '@spriteworld/data';
import { getGameDef } from '../data/gameDef.js';
import { getDex } from '@Data/dex.js';

// Lazily-built nat_dex_id → display-name map.
let _speciesMap = null;
function getSpeciesName(natDexId) {
  if (!_speciesMap) {
    const dex = getDex();
    _speciesMap = {};
    for (const p of Object.values(dex.pokedex)) {
      if (p.nat_dex_id != null) _speciesMap[p.nat_dex_id] = getSpeciesDisplayName(p);
    }
  }
  return _speciesMap[Number(natDexId)] ?? `#${natDexId}`;
}

/**
 * Fill in the text placeholders: `{player}` / `{rival}` (the saved names), `{e}` / `{E}` (é / É),
 * `{species:N}` (national dex number), `{starter:N}` (the gameDef's Nth starter) and `{KEYBIND.action}`.
 * Used by the overworld text box and for trainer names and lines in battle, so both read the same.
 * @param {string} text
 * @returns {string}
 */
export function expandText(text) {
  if (typeof text !== 'string') return text;
  const starters = getGameDef()?.starterMon;
  return text
    .replace(/\{e\}/g, 'é')
    .replace(/\{E\}/g, 'É')
    .replace(/\{player\}/gi, () => store.state.game.playerName)
    .replace(/\{rival\}/gi, () => store.state.game.rivalName)
    .replace(/\{species:(\d+)\}/gi, (_, id) => getSpeciesName(id)?.toUpperCase())
    .replace(/\{starter:(\d+)\}/gi, (_, id) => getSpeciesName(starters?.[id - 1])?.toUpperCase())
    .replace(/\{KEYBIND\.([^}]+)\}/gi, (_, action) => getKeybindLabel(action.toLowerCase()));
}

/** expandText over a string or pages (an array of strings); anything else is returned as is. */
export function expandPages(text) {
  return Array.isArray(text) ? text.map(expandText) : expandText(text);
}
