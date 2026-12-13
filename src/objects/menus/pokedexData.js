/**
 * What the Pokédex screen shows, without drawing it: the list's entries and numbers, an entry's base stats, INFO
 * rows and level-up moves, and its evolution family as rows. PokedexScreen draws them with the battle UI kit; the
 * AREA page's places are in pokedexArea.js.
 */
import { getSpeciesDisplayName, getMoveDef } from '@spriteworld/data';
import { evolutionLabel } from '@Data/dex.js';

/**
 * The listed entries: the world's regional Pokédex, or every species it has once the National Dex is unlocked.
 * @param {object} dex - the world's Dex (`getDex()`)
 * @param {boolean} national
 * @returns {object[]} dex entries
 */
export function dexEntries(dex, national) {
  const ids = national ? dex.ids().sort((a, b) => a - b) : dex.regionalIds();
  return ids.map(id => dex.getEntry(id));
}

/**
 * The number an entry shows: its place in the regional Pokédex, or its national id in the National Dex.
 * @param {object} entry
 * @param {number} index - the entry's place in the list (0-based)
 * @param {boolean} national
 * @returns {string} 'No.001'
 */
export function dexNumber(entry, index, national) {
  return `No.${String(national ? entry.nat_dex_id : index + 1).padStart(3, '0')}`;
}

/** An entry's species name in capitals, or '???' for one not yet seen. */
export function dexName(entry, seen) {
  if (!seen || !entry) return '???';
  return (getSpeciesDisplayName(entry) || '???').toUpperCase();
}

// Base stats in the order the summary lists them; Generation 1 has one SPECIAL.
const STAT_ROWS = [
  { label: 'HP', key: 'HP' },
  { label: 'ATTACK', key: 'ATTACK' },
  { label: 'DEFENSE', key: 'DEFENSE' },
  { label: 'SP. ATK', key: 'SPECIAL_ATTACK' },
  { label: 'SP. DEF', key: 'SPECIAL_DEFENSE' },
  { label: 'SPEED', key: 'SPEED' },
];

/**
 * The STATS page: each base stat, then the total.
 * @param {object} entry
 * @param {number} [generation=3]
 * @returns {{rows: {label: string, value: number}[], total: number}}
 */
export function baseStatRows(entry, generation = 3) {
  const base = entry?.base_stats ?? {};
  let rows = STAT_ROWS.map(({ label, key }) => ({ label, value: base[key] ?? 0 }));
  if (generation <= 1) {
    rows = rows.filter(r => r.label !== 'SP. DEF').map(r => (r.label === 'SP. ATK' ? { label: 'SPECIAL', value: r.value } : r));
  }
  return { rows, total: rows.reduce((sum, r) => sum + r.value, 0) };
}

const words = s => String(s).replace(/_/g, ' ').toUpperCase();

/**
 * The INFO page's rows: those the entry has data for.
 * @param {object} entry
 * @returns {{label: string, value: string}[]}
 */
export function entryInfoRows(entry) {
  if (!entry) return [];
  const rows = [{ label: 'TYPE', value: (entry.types ?? []).map(words).join(' / ') || '—' }];
  if (entry.height != null) rows.push({ label: 'HEIGHT', value: `${Number(entry.height).toFixed(1)} m` });
  if (entry.weight != null) rows.push({ label: 'WEIGHT', value: `${Number(entry.weight).toFixed(1)} kg` });
  // `{ name, hidden }` each; a hidden ability isn't one a wild or traded Pokémon of the species has.
  const abilities = (entry.abilities ?? []).filter(a => a?.name && !a.hidden);
  if (abilities.length) rows.push({ label: 'ABILITY', value: abilities.map(a => words(a.name)).join(' / ') });
  if (entry.capture_rate) rows.push({ label: 'CATCH RATE', value: String(entry.capture_rate) });
  if (entry.growth) rows.push({ label: 'GROWTH', value: words(entry.growth) });
  if (entry.base_exp_yield) rows.push({ label: 'BASE EXP.', value: String(entry.base_exp_yield) });
  const eggs = (entry.egg_groups ?? []).filter(Boolean);
  if (eggs.length) rows.push({ label: 'EGG GROUP', value: eggs.map(words).join(' / ') });
  return rows;
}

/**
 * The MOVES page: the moves the species learns by levelling up in this world, in learn order.
 * @param {number} id - national dex id
 * @param {object} dex - the world's Dex (its generation picks the move data)
 * @returns {{level: number, name: string, type: string|null}[]}
 */
export function learnsetRows(id, dex) {
  return dex.getLevelUpLearnset(id).map(([level, moveId]) => {
    let def = null;
    try { def = getMoveDef(moveId, dex.generation); } catch { /* not a move the generation has */ }
    return { level, name: def?.name ? words(def.name) : '???', type: def?.type ?? null };
  });
}

/** The first species of an evolution family (walking back through the world's pre-evolutions). */
export function evolutionRoot(id, dex, seen = new Set()) {
  seen.add(id);
  const from = dex.getPreEvolutions(id).find(p => !seen.has(p));
  return from != null ? evolutionRoot(from, dex, seen) : id;
}

/**
 * The evolution family of a species as rows, depth first from its first stage: each with its depth (0 for the first
 * stage) and how it evolves from the row's parent ('Lv.16', 'Fire Stone'; null for the first stage).
 * @param {number} id - national dex id
 * @param {object} dex - the world's Dex
 * @returns {{id: number, depth: number, how: string|null}[]} one row when the species does not evolve
 */
export function evolutionRows(id, dex) {
  const rows = [];
  const seen = new Set();
  const walk = (at, depth, how) => {
    seen.add(at);
    rows.push({ id: at, depth, how });
    for (const e of dex.getEvolutions(at)) {
      if (!seen.has(e.target)) walk(e.target, depth + 1, evolutionLabel(e));
    }
  };
  walk(evolutionRoot(id, dex), 0, null);
  return rows;
}
