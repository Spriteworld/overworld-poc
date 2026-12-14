/**
 * Trainer rematches (docs/Quests.md "Rematches"). Pure. A trainer's `trainer_defeated_<name>` flag keeps meaning
 * "first beaten", so story scripts that read it keep working; the rematch state is the quests store's
 * `trainers[name] = { armed, wins }`. An armed trainer battles again as if undefeated, with its rematch team.
 */

/** The flag set the first time a map trainer is beaten. */
export const defeatedFlag = (name) => `trainer_defeated_${name}`;

/**
 * Whether a trainer counts as beaten now: first beaten and not armed for a rematch.
 * @param {object} gameFlags
 * @param {object} trainers - the quests store's `trainers`
 * @param {string} name - the trainer object's name
 */
export function trainerBeaten(gameFlags, trainers, name) {
  return !!gameFlags?.[defeatedFlag(name)] && !trainers?.[name]?.armed;
}

/** Whether a trainer is armed for a rematch. */
export function trainerArmed(trainers, name) {
  return !!trainers?.[name]?.armed;
}

/**
 * The team list for a rematch: the trainer's `rematch-teams` entry for the rematches won so far (the last one
 * repeats), as Tiled gives it (a `rematch-team` class with a `pokemon` list). Null when the trainer has none, so the
 * first team is used again.
 * @param {Array|undefined} teams - the `rematch-teams` property
 * @param {number} wins - rematches won
 * @returns {Array|null}
 */
export function rematchTeam(teams, wins = 0) {
  const list = (Array.isArray(teams) ? teams : [])
    .map(t => t?.value ?? t)
    .filter(t => Array.isArray(t?.pokemon) && t.pokemon.length);
  if (!list.length) return null;
  return list[Math.min(Math.max(0, wins), list.length - 1)].pokemon;
}
