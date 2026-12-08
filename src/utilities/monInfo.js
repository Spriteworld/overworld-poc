/**
 * Reading the stored Pokémon (data `StoredMon`, data/docs/StoredMon.md) for menus and scripts.
 *
 * The party holds the stored shape: moves are `{id, pp, ppUps}` with max PP worked out, shininess is worked out
 * from the personality and OT IDs, gender is `'MALE'` / `'FEMALE'` / `'GENDERLESS'`, and `hp` unset means full.
 * Everything here takes the world's generation (`gameGeneration()`), as data's helpers do.
 */
import {
  GENDERS, generationForGame, isShiny, getMoveDef, maxPp, toStoredMove, pokerusState as dataPokerusState, storedStats,
} from '@spriteworld/pokemon-data';
import { getGameDef } from '@Data/gameDef.js';
import { gameRules } from '@Data/dex.js';

/**
 * The generation of the active world's game (`gameDef.game`).
 * @param {object} [def] - Defaults to the active definition.
 * @returns {number}
 */
export function gameGeneration(def = getGameDef()) {
  return generationForGame(def?.game);
}

/**
 * @param {object} mon - a stored Pokémon
 * @param {number} [generation]
 * @returns {boolean}
 */
export function monIsShiny(mon, generation = gameGeneration()) {
  return !!mon && isShiny(mon, generation);
}

/** '♂' / '♀' / '' for a stored gender. */
export function genderSymbol(mon) {
  if (mon?.gender === GENDERS.MALE) return '♂';
  if (mon?.gender === GENDERS.FEMALE) return '♀';
  return '';
}

/** Pokérus state for the summary icons: 'infected', 'cured' or null. */
export function pokerusState(mon) {
  return dataPokerusState(mon?.pokerus);
}

/**
 * The display ability, or null (Gen 1/2 Pokémon have none).
 * @param {object} mon
 * @returns {string|null}
 */
export function abilityName(mon) {
  const a = mon?.ability;
  return a ? String(a).replace(/_/g, ' ') : null;
}

/**
 * The data move definition of a stored move slot (or null for an unknown move).
 * @param {{id:number|string}} move
 * @param {number} [generation]
 */
export function moveDef(move, generation = gameGeneration()) {
  if (move == null) return null;
  return getMoveDef(typeof move === 'object' ? move.id : move, generation) ?? null;
}

/**
 * The move's name ('thunder shock'). An unknown move shows its stored id.
 * @param {{id:number|string}} move
 * @param {number} [generation]
 * @returns {string}
 */
export function moveName(move, generation = gameGeneration()) {
  return moveDef(move, generation)?.name ?? String(typeof move === 'object' ? move?.id : move);
}

/**
 * Current and max PP of a stored move slot.
 * @param {{id:number|string, pp:number, ppUps:number}} move
 * @param {number} [generation]
 * @returns {{current:number, max:number}}
 */
export function movePp(move, generation = gameGeneration()) {
  const def = moveDef(move, generation);
  const max = def ? maxPp(def.pp, move.ppUps ?? 0, generation) : (move?.pp ?? 0);
  return { current: Math.min(move?.pp ?? max, max), max };
}

/**
 * A new move slot with full PP and no PP Ups, from a move name or id.
 * @param {string|number} nameOrId
 * @param {number} [generation]
 * @returns {{id:number|string, pp:number, ppUps:number}}
 */
export function newMoveSlot(nameOrId, generation = gameGeneration()) {
  return toStoredMove({ id: nameOrId, ppUps: 0 }, generation);
}

/**
 * True when two move references are the same move (stored slots, ids or names).
 * @param {object|number|string} a
 * @param {object|number|string} b
 * @param {number} [generation]
 */
export function sameMove(a, b, generation = gameGeneration()) {
  const da = moveDef(a, generation);
  const db = moveDef(b, generation);
  if (da && db) return da.id === db.id;
  const raw = m => (typeof m === 'object' ? m?.id : m);
  return raw(a) === raw(b);
}

/**
 * The stored Pokémon's stats at its level (stored keys), or null for an unknown species. The world's
 * generation (the default) uses its dex, so changed base stats show as they are in battle.
 * @param {object} mon
 * @param {number|object} [generation]
 */
export function monStats(mon, generation = gameGeneration()) {
  const rules = typeof generation !== 'object' && generation === gameGeneration() ? gameRules() : generation;
  return mon ? storedStats({ game: getGameDef().game, ...mon }, rules) : null;
}

/**
 * `{ current, max }` HP of a stored Pokémon (`hp` unset = full). An unknown species falls back to a rough max.
 * @param {object} mon
 * @param {number} [generation]
 * @returns {{current:number, max:number}}
 */
export function monHp(mon, generation = gameGeneration()) {
  const max = monStats(mon, generation)?.hp ?? ((mon?.level ?? 1) * 3 + 10);
  const current = mon?.hp == null ? max : Math.max(0, Math.min(max, mon.hp));
  return { current, max };
}
