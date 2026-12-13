/**
 * Stored Pokémon → battle's **mon view**, the plain data its shared party widgets read (PartyScreen,
 * SummaryScreen; battle docs/SharedPartyUI.md). Everything takes the world's generation.
 */
import { EXPERIENCE_TABLES, GROWTH, getSpeciesDisplayName, heldItemName } from '@spriteworld/data';
import { getGameDef } from '@Data/gameDef.js';
import {
  gameGeneration, monIsShiny, pokerusState, abilityName, moveDef, moveName, movePp, monStats, monHp,
} from '@Utilities/monInfo.js';
import { getActiveStatus } from './helpers.js';

/** Stored statuses (data STATUS values) → the battle badges' keys. */
const STATUS_KEYS = {
  POISONED: 'POISON', BURNED: 'BURN', FROZEN: 'FREEZE', PARALYZED: 'PARALYSIS', SLEEP: 'SLEEP', TOXIC: 'TOXIC',
};

const upper = s => (s == null ? null : String(s).replace(/_/g, ' ').toUpperCase());

/** A held item's (or ball's) display name, or null. */
function itemText(id, generation) {
  if (!id) return null;
  let name = null;
  try { name = heldItemName(id, generation); } catch { /* not a held item */ }
  return upper(name || id);
}

/** EXP at the start of `level` and of the next one (null at the level cap). */
function expRange(entry, level) {
  const table = EXPERIENCE_TABLES[entry?.growth ?? GROWTH.MEDIUM_FAST] ?? EXPERIENCE_TABLES[GROWTH.MEDIUM_FAST];
  const lo = table[level - 1] ?? 0;
  const atCap = level >= (getGameDef().maxLevel ?? 100);
  return { lo, hi: atCap ? null : (table[level] ?? null) };
}

/**
 * The mon view of a stored party Pokémon.
 *
 * @param {object} mon - a stored Pokémon (data/docs/StoredMon.md)
 * @param {object} dex - a data Pokedex for the game
 * @param {number} [generation]
 * @returns {object|null} a battle MonView, null for an empty slot
 */
export function storedToMonView(mon, dex, generation = gameGeneration()) {
  if (!mon) return null;
  let entry = null;
  try { entry = dex.getPokemonById(mon.species); } catch { /* unknown species id */ }
  const speciesName = entry ? upper(getSpeciesDisplayName(entry)) : `#${mon.species}`;
  let hp = { current: 0, max: (mon.level ?? 1) * 3 + 10 };
  try { hp = monHp(mon, generation); } catch { /* invalid mon: fall back */ }
  let stats = null;
  try { stats = monStats(mon, generation); } catch { /* unknown species */ }
  const { lo, hi } = expRange(entry, mon.level ?? 1);
  const status = getActiveStatus(mon);
  const tid = mon.tid ?? mon.ot?.tid;

  return {
    name: mon.nickname || speciesName, // a nickname keeps the case it was typed in; species names are capitals
    species: mon.species,
    speciesName,
    level: mon.level ?? 1,
    gender: mon.gender === 'MALE' || mon.gender === 'FEMALE' ? mon.gender : null,
    shiny: monIsShiny(mon, generation),
    hp: hp.current,
    maxHp: hp.max,
    status: status ? (STATUS_KEYS[status] ?? status) : null,
    types: (entry?.types ?? []).map(t => String(t).toUpperCase()),
    exp: mon.exp ?? lo,
    expLevel: lo,
    expNext: hi ?? lo, // at the level cap: expLevel, as the battle gives it (the summary shows NEXT LV. 0)
    stats: stats ? { attack: stats.attack, defense: stats.defense, spAttack: stats.spAttack, spDefense: stats.spDefense,
      speed: stats.speed, ...(stats.special != null ? { special: stats.special } : {}) } : null,
    ivs: mon.ivs ?? null,
    nature: generation >= 3 ? (mon.nature ? String(mon.nature).toUpperCase() : null) : null,
    ability: generation >= 3 ? upper(abilityName(mon)) : undefined,
    item: generation >= 2 ? itemText(mon.item, generation) : undefined,
    moves: (mon.moves ?? []).filter(Boolean).map((m) => {
      const def = moveDef(m, generation);
      const pp = movePp(m, generation);
      return {
        name: upper(moveName(m, generation)),
        type: upper(def?.type) ?? 'NORMAL',
        category: def?.category ? String(def.category).toLowerCase() : 'status',
        power: def?.power ?? null,
        accuracy: def?.accuracy ?? null,
        pp: pp.current,
        maxPp: pp.max,
      };
    }),
    selectable: true,
    pokerus: pokerusState(mon),
    // The summary's ID No. and BALL rows, the same fields the battle fills from the same stored Pokémon.
    otId: tid != null ? String(tid).padStart(5, '0') : null,
    ball: itemText(mon.ball, generation),
  };
}

/**
 * The mon views of a party, slot for slot (an empty slot stays null).
 *
 * @param {object[]} party
 * @param {object} dex
 * @param {number} [generation]
 */
export function partyToMonViews(party, dex, generation = gameGeneration()) {
  return (party ?? []).slice(0, 6).map(mon => storedToMonView(mon, dex, generation));
}
