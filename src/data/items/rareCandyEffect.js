import {
  EXPERIENCE_TABLES, GROWTH,
  getLevelUpEvolution, getLevelUpMoves, holdEffectOf,
} from '@spriteworld/data';
import { getGameDef } from '../gameDef.js';
import { getDex, gameRules } from '../dex.js';
import { gameGeneration, monStats, newMoveSlot, sameMove } from '@Utilities/monInfo.js';

/** The EXP table for a species' growth rate (Medium Fast when unknown). */
function expTable(species) {
  let growth = null;
  try { growth = getDex().getPokemonById(species)?.growth ?? null; } catch { /* unknown */ }
  return EXPERIENCE_TABLES[growth] ?? EXPERIENCE_TABLES[GROWTH.MEDIUM_FAST];
}

/**
 * Compute the effect of using a Rare Candy on a stored party Pokémon (data `StoredMon`).
 * Does NOT mutate the Pokémon: returns what to apply via the `party/APPLY_RARE_CANDY` mutation.
 *
 * Evolutions and level-up moves follow the world's dex (gameDef `dex`, src/data/dex.js). With a free slot the move is learned
 * (`newMoves`, stored move slots with full PP); with four moves it waits in `pendingMovesToLearn` (move ids).
 * The evolution is data's `getLevelUpEvolution`, the same check battles use: every level-up method (Tyrogue's
 * Attack/Defense, Wurmple's personality, Nincada, friendship), the generation's first/last-match rule and the
 * Everstone. Day/night friendship evolutions need `opts.timeOfDay`.
 *
 * @param {{ species: number, level: number, exp?: number, moves: Array, item?: string|null }} pokemon
 * @param {number|object} [generation] - defaults to the world's rules (generation, features and dex); a
 *   generation number other than the world's uses the plain data for that generation
 * @param {object} [opts]
 * @param {'morning'|'day'|'night'} [opts.timeOfDay] - for day/night friendship evolutions (toBattleConfig `timeOfDay`)
 * @returns {{ success: boolean, message: string, newLevel: number, newExp: number,
 *             readyToEvolve: number|null, newMoves: Array, pendingMovesToLearn: Array }}
 */
export function applyRareCandy(pokemon, generation = gameRules(), { timeOfDay } = {}) {
  // The world's dex rides on the rules object; a bare number is the world's generation or plain data.
  if (typeof generation !== 'object') generation = generation === gameGeneration() ? gameRules() : generation;
  const gen = generation?.gen ?? generation;
  const currentLevel = pokemon.level ?? 1;
  const maxLevel     = getGameDef().maxLevel ?? 100;

  if (currentLevel >= maxLevel) {
    return {
      success:             false,
      message:             `Already at level ${maxLevel}!`,
      newLevel:            currentLevel,
      newExp:              pokemon.exp ?? 0,
      readyToEvolve:       null,
      newMoves:            [],
      pendingMovesToLearn: [],
    };
  }

  const newLevel = currentLevel + 1;
  const newExp   = expTable(pokemon.species)[newLevel - 1] ?? 0;

  // Level-up evolution: the same check as after a battle (Battle.pendingEvolutions).
  const dexId = pokemon.species;
  const stats = dexId != null ? monStats({ ...pokemon, level: newLevel }, generation) : null;
  const evo = dexId == null ? null : getLevelUpEvolution(dexId, {
    level: newLevel, friendship: pokemon.friendship, attack: stats?.attack, defense: stats?.defense,
    personality: pokemon.personality, beauty: pokemon.beauty,
    holdEffect: holdEffectOf(pokemon.item, gen) ?? null, timeOfDay,
  }, generation);
  const readyToEvolve = evo?.target ?? null;

  // Level-up moves.
  const existingMoves       = pokemon.moves ?? [];
  const newMoves            = [];
  const pendingMovesToLearn = [];

  for (const moveId of dexId != null ? getLevelUpMoves(dexId, newLevel, generation) : []) {
    if (existingMoves.some(m => sameMove(m, moveId, gen))) continue;
    if (existingMoves.length + newMoves.length < 4) {
      newMoves.push(newMoveSlot(moveId, gen));
    } else {
      pendingMovesToLearn.push(moveId);
    }
  }

  return {
    success:             true,
    message:             `grew to level ${newLevel}!`,
    newLevel,
    newExp,
    readyToEvolve,
    newMoves,
    pendingMovesToLearn,
  };
}
