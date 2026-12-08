import { GENDERS, NATURE_ORDER } from '@spriteworld/pokemon-data';

/**
 * Reading a `trainer-pokemon` map entry (trainer teams and `start_battle` teams) into buildMon overrides.
 *
 * Tiled writes what the editor stored, and older maps hold lowercase or empty values. buildMon wants the data
 * constants (`'MALE'`, `'ADAMANT'`): any other value is a personality constraint that never matches.
 */

/** 'male' / 'M' / 'MALE' → GENDERS.MALE; '' / 'random' / unknown → undefined (rolled). */
export function tiledGender(value) {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toUpperCase();
  if (v === 'M' || v === GENDERS.MALE) return GENDERS.MALE;
  if (v === 'F' || v === GENDERS.FEMALE) return GENDERS.FEMALE;
  if (v === GENDERS.GENDERLESS) return GENDERS.GENDERLESS;
  return undefined;
}

/** 'adamant' / 'Adamant' → 'ADAMANT'; '' / 'random' / unknown → undefined (from the personality). */
export function tiledNature(value) {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toUpperCase();
  return NATURE_ORDER.includes(v) ? v : undefined;
}

/**
 * The per-entry overrides a map entry sets: nature, gender, ability, ivs, evs, shiny, Pokérus and held item.
 * Both spellings are read for the ones that have two (`isShiny`/`shiny`, `item`/`heldItem`). `forme` is not
 * read: the game does not build formes from map data.
 *
 * @param {object} spec
 * @returns {object}
 */
export function tiledMonOverrides(spec) {
  const out = {};
  const nature = tiledNature(spec.nature);
  const gender = tiledGender(spec.gender);
  if (nature !== undefined) out.nature = nature;
  if (gender !== undefined) out.gender = gender;
  if (spec.ability != null && spec.ability !== '') out.ability = spec.ability;
  if (spec.ivs != null) out.ivs = spec.ivs;
  if (spec.evs != null) out.evs = spec.evs;
  const shiny = spec.shiny ?? spec.isShiny;
  if (shiny != null) out.isShiny = !!shiny;
  if (spec.pokerus != null) out.pokerus = !!spec.pokerus;
  const item = [spec.heldItem, spec.item].find(v => typeof v === 'string' && v.trim() !== '');
  if (item) out.heldItem = item.trim();
  return out;
}
