/**
 * Quest objectives: pure predicates over the store's root state (docs/Quests.md "Objectives"). Each returns
 * `{ done, progress, goal }`; the tracker and the log show `progress/goal`. No Phaser and no store import: the
 * caller passes the state (and the mon-filter context), so these are tested on plain objects.
 *
 * An **auto** objective is met by playing (catching, winning, getting money); the progress plugin advances a stage
 * marked `auto: true` once all its objectives are met. A **scripted** one needs a conversation: the NPC's script
 * checks it with `if_quest ready` and calls `quest_advance`.
 */
import { bagItemCount } from '../store/modules/bag.js';
import { resolveItemId, getItemLabel } from '../data/itemDefs.js';
import { playerOt } from '../utilities/tid.js';
import { matchesMon } from './monFilter.js';
import { questStage } from './registry.js';

/** Every objective kind, and whether the progress plugin can complete it by itself. */
export const OBJECTIVE_KINDS = {
  deliver:        { auto: false },
  use_item_at:    { auto: false },
  have_item:      { auto: true },
  trade_item:     { auto: false },
  show_pokemon:   { auto: false },
  trade_pokemon:  { auto: false },
  defeat_trainer: { auto: true },
  win_battle:     { auto: false },
  catch:          { auto: true },
  see:            { auto: true },
  visit:          { auto: true },
  flag:           { auto: true },
  money:          { auto: true },
};

/** Whether the progress plugin completes this objective by itself. */
export function isAutoObjective(obj) {
  return !!OBJECTIVE_KINDS[obj?.kind]?.auto;
}

const yes = (n = 1) => ({ done: true, progress: n, goal: n });
const no  = (goal = 1, progress = 0) => ({ done: false, progress, goal });
const count = (progress, goal) => ({ done: progress >= goal, progress: Math.min(progress, goal), goal });

function itemCount(state, item) {
  const id = resolveItemId(typeof item === 'string' ? item : item?.item ?? item?.id ?? '');
  return id == null || !state?.bag ? 0 : bagItemCount(state.bag, id);
}

/** Species ids an objective names (`species`: an id or a list), or null for any species. */
function speciesList(obj) {
  if (obj.species == null) return null;
  return (Array.isArray(obj.species) ? obj.species : [obj.species]).map(Number);
}

function dexCount(state, obj, field) {
  const entries = state?.pokedex?.entries ?? {};
  const ids = speciesList(obj);
  if (ids) return count(ids.filter(id => entries[id]?.[field]).length, obj.count ?? ids.length);
  return count(Object.values(entries).filter(e => e?.[field]).length, obj.count ?? 1);
}

/**
 * The context `matchesMon` needs that a stored Pokémon doesn't carry: the player's OT, plus whatever the caller
 * adds (`isShiny`, `moveName`).
 */
export function monContext(state, extra = {}) {
  return { playerOt: playerOt(state?.game), ...extra };
}

/**
 * How far along an objective is.
 * @param {object} obj   - `{ kind, ... }`
 * @param {object} state - the store's root state (`game`, `bag`, `party`, `pokedex`, `quests`)
 * @param {object} [ctx] - for `matchesMon` (`monContext`)
 * @returns {{done: boolean, progress: number, goal: number}}
 */
export function evaluateObjective(obj, state, ctx = monContext(state)) {
  const flags = state?.game?.gameFlags ?? {};
  switch (obj?.kind) {
    case 'deliver':
    case 'have_item':
      return count(itemCount(state, obj.item), obj.qty ?? 1);
    case 'use_item_at':
      return itemCount(state, obj.item) > 0 ? yes() : no();
    case 'trade_item':
      return count(itemCount(state, obj.give?.item), obj.give?.qty ?? 1);
    case 'show_pokemon':
    case 'trade_pokemon': {
      const filter = obj.kind === 'show_pokemon' ? obj.filter : obj.want;
      return (state?.party?.list ?? []).some(m => matchesMon(m, filter, ctx)) ? yes() : no();
    }
    case 'defeat_trainer': {
      if (obj.rematch) return count(state?.quests?.trainers?.[obj.trainer]?.wins ?? 0, obj.rematch);
      return flags[`trainer_defeated_${obj.trainer}`] ? yes() : no();
    }
    case 'catch':
      return dexCount(state, obj, 'caught');
    case 'see':
      return dexCount(state, obj, 'seen');
    case 'visit':
      return flags[obj.flag] ? yes() : no();
    case 'flag':
      // eslint-disable-next-line eqeqeq
      return flags[obj.flag] == (obj.value ?? true) ? yes() : no();
    case 'money':
      return count(state?.game?.money ?? 0, obj.amount ?? 0);
    case 'win_battle':
    default:
      // Marked done only by the script that runs the battle (quest_advance).
      return no();
  }
}

/** Is a quest's requirement (`requires`, an objective) met? No requirement is always met. */
export function requirementMet(quest, state, ctx) {
  return !quest?.requires || evaluateObjective(quest.requires, state, ctx).done;
}

/**
 * Every objective of one stage, evaluated, and whether all are met (`ready`). A stage with no objectives is ready.
 * @returns {{objectives: {obj: object, auto: boolean, done: boolean, progress: number, goal: number}[], ready: boolean}}
 */
export function stageProgress(quest, index, state, ctx) {
  const objectives = (questStage(quest, index)?.objectives ?? [])
    .map(obj => ({ obj, auto: isAutoObjective(obj), ...evaluateObjective(obj, state, ctx) }));
  return { objectives, ready: objectives.every(o => o.done) };
}

/**
 * A line for the log's checklist: the objective's own `text`, else one made from its kind.
 * @param {object} obj
 * @param {(id: number) => string} [speciesName] - a species' display name, for objectives that name one
 */
export function objectiveLabel(obj, speciesName = (id) => `#${id}`) {
  if (obj?.text) return obj.text;
  // Capitals with POKé's é kept small, as the menus write it (kitPanel gen3Caps; that module needs Phaser).
  const item = (i) => getItemLabel(resolveItemId(typeof i === 'string' ? i : i?.item ?? '') ?? i).toUpperCase().replace(/É/g, 'é');
  const species = () => {
    const ids = speciesList(obj);
    return ids ? ids.map(id => speciesName(id)).join(', ') : 'POKéMON';
  };
  switch (obj?.kind) {
    case 'deliver':        return `Bring ${item(obj.item)} to ${obj.to ?? 'them'}`;
    case 'use_item_at':    return `Use ${item(obj.item)}`;
    case 'have_item':      return `Get ${obj.qty > 1 ? `${obj.qty} ` : ''}${item(obj.item)}`;
    case 'trade_item':     return `Trade ${item(obj.give?.item)} for ${item(obj.get?.item)}`;
    case 'show_pokemon':   return 'Show a POKéMON';
    case 'trade_pokemon':  return 'Trade a POKéMON';
    case 'defeat_trainer': return obj.rematch ? `Win a rematch${obj.rematch > 1 ? ` ×${obj.rematch}` : ''}` : 'Defeat a TRAINER';
    case 'win_battle':     return 'Win the battle';
    case 'catch':          return obj.species != null ? `Catch ${species()}` : `Catch ${obj.count ?? 1} POKéMON`;
    case 'see':            return obj.species != null ? `See ${species()}` : `See ${obj.count ?? 1} POKéMON`;
    case 'visit':          return 'Go there';
    case 'money':          return `Have $${(obj.amount ?? 0).toLocaleString('en-US')}`;
    default:               return obj?.kind ?? '';
  }
}
