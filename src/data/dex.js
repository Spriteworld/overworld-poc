/**
 * The world's dex (data `createDex`, data/docs/Dex.md): which species the world has, in which regional
 * order, and the world's changes to their data, evolutions and level-up learnsets. The game definition's
 * `dex` holds the spec (worlds/<world>/pokedex.js); everything that looks up species, evolutions or
 * learnsets goes through here so a custom world's changes reach menus, encounters, trainers and battles.
 */
import { createDex, Mechanics, generationForGame } from '@spriteworld/pokemon-data';
import { getGameDef, battleFeatures } from '@Data/gameDef.js';

// Spec objects by the definition's `dex` object (then game), or by game when it has none: the same spec
// object comes back for the same dex, so data's createDex cache builds each Dex once.
const _specs = new WeakMap();
const _plain = new Map();

/**
 * The dex spec of a definition: its `dex`, with `game` defaulting to the definition's.
 * @param {object} [def] - Defaults to the active definition.
 * @returns {import('@spriteworld/pokemon-data').DexSpec}
 */
export function dexSpec(def = getGameDef()) {
  const own = def?.dex;
  if (!own) {
    if (!_plain.has(def?.game)) _plain.set(def?.game, def?.game ? { game: def.game } : {});
    return _plain.get(def?.game);
  }
  if (own.game) return own;
  if (!_specs.has(own)) _specs.set(own, new Map());
  const byGame = _specs.get(own);
  if (!byGame.has(def.game)) byGame.set(def.game, { ...own, game: def.game });
  return byGame.get(def.game);
}

/**
 * The world's Dex: Pokedex-compatible (`pokedex`, `getPokemonById`, `getPokemonBySpecies`) plus
 * `list()`, `has()`, `regionalNumber()`, `getEvolutions()`, `getLevelUpLearnset()`, `battleSpecies()`.
 * @param {object} [def] - Defaults to the active definition.
 */
export function getDex(def = getGameDef()) {
  return createDex(dexSpec(def));
}

// Rules by Dex, then by the battle features (JSON).
const _rules = new WeakMap();

/**
 * The world's generation object for data lookups: its generation, battle features and Dex
 * (`{gen, features, dex}`). Pass it where data takes a `generation` and the lookup should follow the world:
 * species data, evolutions, level-up moves.
 * @param {object} [def] - Defaults to the active definition.
 */
export function gameRules(def = getGameDef()) {
  const dex = getDex(def);
  const features = battleFeatures(def);
  const key = JSON.stringify(features ?? {});
  if (!_rules.has(dex)) _rules.set(dex, new Map());
  const byFeatures = _rules.get(dex);
  if (!byFeatures.has(key)) {
    const gen = dex.generation ?? generationForGame(def.game);
    let rules;
    try {
      rules = Mechanics.withFeatures(gen, features, dex);
    } catch {
      rules = Mechanics.withFeatures(gen, {}, dex);
    }
    byFeatures.set(key, rules);
  }
  return byFeatures.get(key);
}

const LEVEL_LABEL_SUFFIX = {
  LEVEL_ATK_GT_DEF: ' Atk>Def', LEVEL_ATK_EQ_DEF: ' Atk=Def', LEVEL_ATK_LT_DEF: ' Atk<Def',
  LEVEL_MALE: ' ♂', LEVEL_FEMALE: ' ♀',
};

/**
 * A short label for an evolution's condition, for menus ('Lv.16', 'Moon Stone', 'Trade King\'s Rock').
 * @param {{method:string, value?:number|string}} evo - a data Evolution
 * @returns {string}
 */
export function evolutionLabel(evo) {
  const v = evo.value;
  switch (evo.method) {
    case 'LEVEL': case 'LEVEL_SILCOON': case 'LEVEL_CASCOON': case 'LEVEL_NINJASK': case 'LEVEL_SHEDINJA':
      return `Lv.${v}`;
    case 'LEVEL_ATK_GT_DEF': case 'LEVEL_ATK_EQ_DEF': case 'LEVEL_ATK_LT_DEF': case 'LEVEL_MALE': case 'LEVEL_FEMALE':
      return `Lv.${v}${LEVEL_LABEL_SUFFIX[evo.method]}`;
    case 'FRIENDSHIP':       return 'Friendship';
    case 'FRIENDSHIP_DAY':   return 'Friendship (day)';
    case 'FRIENDSHIP_NIGHT': return 'Friendship (night)';
    case 'TRADE':            return 'Trade';
    case 'TRADE_ITEM':       return `Trade ${v}`;
    case 'ITEM': case 'ITEM_MALE': case 'ITEM_FEMALE': case 'ITEM_DAY': case 'ITEM_NIGHT':
      return String(v);
    case 'BEAUTY':           return 'Beauty';
    case 'MOVE':             return `Knows ${v}`;
    case 'AREA':             return String(v ?? 'Area');
    default:                 return v != null ? `${evo.method} ${v}` : evo.method;
  }
}
