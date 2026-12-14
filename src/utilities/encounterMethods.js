/**
 * How a wild Pokémon is met, as the pause screen's WILD POKéMON window and the Pokédex's AREA page name it: each
 * encounter-table slot (src/utilities/encounterTables.js) belongs to one method, and the methods have one order.
 */

/** The methods, in the order they show, each with the table slots it covers. */
export const ENCOUNTER_METHODS = Object.freeze([
  { key: 'grass',      label: 'GRASS',      slots: ['grass'] },
  { key: 'cave',       label: 'CAVE',       slots: ['cave'] },
  { key: 'water',      label: 'WATER',      slots: ['surf'] },
  { key: 'fishing',    label: 'FISHING',    slots: ['old-rod', 'good-rod', 'super-rod'] },
  { key: 'rock-smash', label: 'ROCK SMASH', slots: ['rock-smash'] },
  { key: 'headbutt',   label: 'HEADBUTT',   slots: ['headbutt'] },
]);

/**
 * A table slot's method. A slot no method lists is a method of its own, named after it ('sweet-scent' →
 * SWEET SCENT).
 * @param {string} slot
 * @returns {{key: string, label: string}}
 */
export function encounterMethod(slot) {
  const known = ENCOUNTER_METHODS.find(m => m.slots.includes(slot));
  return known
    ? { key: known.key, label: known.label }
    : { key: String(slot), label: String(slot).replace(/-/g, ' ').toUpperCase() };
}

/** Sorts methods into ENCOUNTER_METHODS order, others after it by name. */
export function byEncounterMethod(a, b) {
  const rank = (m) => {
    const i = ENCOUNTER_METHODS.findIndex(k => k.key === m.key);
    return i < 0 ? ENCOUNTER_METHODS.length : i;
  };
  return rank(a) - rank(b) || (rank(a) === ENCOUNTER_METHODS.length ? a.label.localeCompare(b.label) : 0);
}
