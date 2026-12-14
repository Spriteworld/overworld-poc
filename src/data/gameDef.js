import { WORLD_GAME_DEFS } from '@/worlds/registry.js';
import { GAMES } from '@spriteworld/data';

/**
 * @typedef {object} GameDef
 * @property {string}                id               - Unique identifier for this preset.
 * @property {string}                name             - Human-readable display name.
 * @property {string}                overworldScene   - Phaser scene key launched when no save is present.
 * @property {string}                game             - Pokémon-data game id (one of the `GAMES` constants). Drives movedex, pokedex, and move pool lookups.
 * @property {object}                [dex]            - The world's dex (data DexSpec; worlds/<world>/pokedex.js): its species,
 *   Pokédex order and changes to species data, evolutions and level-up learnsets. Read through src/data/dex.js
 *   (getDex, dexSpec, gameRules); see docs/gameDef.md and data/docs/Dex.md.
 * @property {'gen_1'|'gen_2'|'gen_3'|[number,number]|number[]} availablePokemon
 *   Species pool used for wild encounters and random learnset fallbacks.
 *   String shorthands map to nat_dex_id ranges; a two-element array is an
 *   inclusive [min, max] range; an arbitrary number array is an explicit id list.
 * @property {number}                expRateMultiplier - Experience multiplier applied to all gains (1.0 = normal).
 * @property {boolean}               deferEvolution
 *   When true, level-up evolutions are held until the battle ends.
 *   When false, the evolution sequence interrupts combat immediately.
 *   Item-triggered evolutions (Rare Candy, Evolution Stones) are always deferred
 *   regardless of this setting.
 * @property {'vanilla'|'nuzlocke'} gameMode
 *   Controls ruleset enforcement.
 *   'vanilla'        — standard rules, no restrictions.
 *   'nuzlocke'       — only the first Pokémon caught per zone may be kept;
 *                      subsequent Pokéball throws in that zone are blocked.
 * @property {'vanilla'|'random'|'4random'} learnsets
 *   Move source for wild and trainer Pokémon with no explicit moveset.
 *   'vanilla' — most recently learnable moves from the FRLG level-up learnset.
 *   'random'  — random moves from the full FRLG move pool (same count as
 *               the vanilla learnset at that level, min 1); at least 1
 *               damaging move guaranteed.
 *   '4random' — always 4 random moves from the full FRLG move pool; at least
 *               1 damaging move guaranteed.
 * @property {'vanilla'|'random'}    encounterTables
 *   'vanilla' — use the encounter table embedded in the Tiled map properties.
 *   'random'  — seeded-random table generated from the availablePokemon pool.
 * @property {number[]}               [starterMon]
 *   Ordered list of nat_dex_ids offered as starter Pokémon (e.g. in Oak's lab).
 *   Index 0/1/2 maps to pokeball1/2/3. Referenced via the `give_starter` script command.
 * @property {{id: string, qty?: number}[]} [startPcItems]
 *   Items put in the PC's item storage when a new game starts (FRLG: one Potion). `id` is an item id or display
 *   name the world's items resolve (ITEM_IDS, e.g. 'potion'); `qty` defaults to 1. `[]` starts the PC empty.
 * @property {'vanilla'|'random'}    entranceRandomizer
 *   'vanilla' — warps go to their authored destinations.
 *   'random'  — warp destinations are shuffled using a seeded RNG so the
 *               mapping is deterministic per save. Multi-tile warps (e.g.
 *               doorways) are shuffled as a group.
 * @property {boolean}               owEncounters
 *   When true, visible overworld Pokémon are spawned on encounter-zone tiles.
 *   Individual maps can still opt out via map-settings['ow-encounters'] = false.
 * @property {boolean}               infiniteTMs
 *   When true, teaching a TM does not consume it from the bag (Gen 5+ behavior).
 *   When false, TMs are single-use (Gen 1–4 behavior).
 * @property {Object.<string, boolean|number|string>} [battleFeatures]
 *   battle features: single battle rules changed without changing the
 *   generation, e.g. `{ physicalSpecialSplit: true, typeChart: 'modern',
 *   useModernCritMultiplier: true }`. Unset ones follow the generation. Passed as the
 *   battle config's `features` (battle docs/BattleFeatures.md).
 *   `catchExp` (catching awards the active battler EXP, Gen 6+) also drives the
 *   current battle engine; it replaces the old `catchingGivesExp` field.
 * @property {boolean}               maxIvs
 *   When true, every newly generated Pokémon (wild, trainer, starter, gift)
 *   is rolled with 31s across all IV slots. Does not retroactively update
 *   mons already in the save — only affects freshly built ones.
 * @property {boolean}               impassibleSpinners
 *   When true, spinner trainers cast line-of-sight in all four directions at
 *   once, so the player can never sneak past while they're turned away.
 *   When false (default), spinners only see in their current facing
 *   direction. Static (non-spinning) trainers are unaffected.
 * @property {number}                maxMoney
 *   Hard ceiling for the player's money. ADD_MONEY clamps to this value.
 *   Default: 999_999 (Gen 3 cap).
 * @property {number}                maxLevel
 *   Maximum Pokémon level. Rare Candy use, EXP gains, and level-up checks
 *   all stop at this cap. Default: 100.
 * @property {boolean}               [quests]
 *   The quest system (docs/Quests.md). true (default): the QUEST LOG, the pause-screen quest tracker, the quest
 *   banner, and every quest. false: none of that UI, and only `story` quests run, silently, because the story's
 *   own scripts drive them; side, rematch and trade quests never start. Scripts and `only_if` can test the derived
 *   `quests_enabled` flag (e.g. to hide a side-quest NPC).
 * @property {Object.<string, {label: string, gender: string}>} [playerSprites]
 *   Player characters selectable in Options → Character, keyed by sprite
 *   texture key, in cycle order. `label` is shown in the menu; `gender`
 *   ('male' | 'female') is exposed to scripts as the derived `player_gender`
 *   flag for gendered dialogue. Sprites missing from this map count as 'male'.
 */

let _active = null;

function getDefaultDef() {
  return WORLD_GAME_DEFS.kanto ?? Object.values(WORLD_GAME_DEFS)[0] ?? { game: GAMES.POKEMON_FIRE_RED };
}

/** Generation nat_dex_id ranges (inclusive). */
export const GEN_RANGES = {
  gen_1: [1,   151],
  gen_2: [152, 251],
  gen_3: [252, 386],
};

/** Returns the currently active game definition. */
export function getGameDef() { return _active ?? getDefaultDef(); }

/**
 * Replaces the active game definition.  Merges over the default kanto preset
 * so partial overrides are safe; `battleFeatures` is merged key by key.
 * A legacy `catchingGivesExp` (older saves) becomes `battleFeatures.catchExp`.
 * @param {object} def
 */
export function setGameDef(def = {}) {
  const base = getDefaultDef();
  const { catchingGivesExp, ...rest } = def;
  const features = { ...(base.battleFeatures ?? {}), ...(rest.battleFeatures ?? {}) };
  if (catchingGivesExp !== undefined && rest.battleFeatures?.catchExp == null) features.catchExp = !!catchingGivesExp;
  _active = { ...base, ...rest, battleFeatures: features };
}

/**
 * The battle features for a battle config (`features`): the def's
 * `battleFeatures`.
 * @param {object} [def] - Defaults to the active definition.
 * @returns {Object.<string, boolean|number|string>}
 */
export function battleFeatures(def = getGameDef()) {
  return { ...(def.battleFeatures ?? {}) };
}

/** Where a white-out goes when the game has no heal location yet: the engine's last resort. */
const FALLBACK_HEAL_LOCATION = { map: 'KantoWorld', x: 74, y: 287, charLayer: 'ground' };

/**
 * The heal location before the player has one of their own (`defaultHealLocation`, e.g. home in front of Mom),
 * as `{ map, x, y, charLayer }`. White-outs, teleport_to_pokecenter and escape_rope fall back to it.
 * @param {object} [def] - Defaults to the active definition.
 * @returns {{map: string, x: number, y: number, charLayer: string}}
 */
export function defaultHealLocation(def = getGameDef()) {
  return def.defaultHealLocation ?? FALLBACK_HEAL_LOCATION;
}

/**
 * The new-game PC items (`startPcItems`) as `{ id, qty }` with `qty` ≥ 1; entries without an id are dropped.
 * @param {object} [def] - Defaults to the active definition.
 * @returns {{id: string, qty: number}[]}
 */
export function startPcItems(def = getGameDef()) {
  return (def.startPcItems ?? [])
    .filter(e => e?.id)
    .map(({ id, qty }) => ({ id, qty: Math.max(1, Math.floor(qty ?? 1)) }));
}

/**
 * Whether the definition has the quest system on (`quests`, default true).
 * @param {object} [def] - Defaults to the active definition.
 * @returns {boolean}
 */
export function questsEnabled(def = getGameDef()) {
  return def?.quests !== false;
}

/**
 * The player characters the definition offers (`playerSprites`).
 * @param {object} [def] - Defaults to the active definition.
 * @returns {Object.<string, {label: string, gender: string}>}
 */
export function playerSprites(def = getGameDef()) {
  return def.playerSprites ?? {};
}

/**
 * The gender of a player sprite per the definition's `playerSprites`.
 * Unknown sprites default to 'male'.
 * @param {string} sprite - Player sprite texture key.
 * @param {object} [def]  - Defaults to the active definition.
 * @returns {string}
 */
export function playerGender(sprite, def = getGameDef()) {
  return playerSprites(def)[sprite]?.gender ?? 'male';
}

/**
 * Filters a full species array to only those allowed by the definition's
 * availablePokemon spec.
 *
 * @param {object[]} allSpecies - Full Pokédex entry array (objects with nat_dex_id).
 * @param {string|number[]} [spec]  - Defaults to _active.availablePokemon.
 * @returns {object[]}
 */
export function filterByAvailablePokemon(allSpecies, spec = getGameDef().availablePokemon) {
  if (typeof spec === 'string' && GEN_RANGES[spec]) {
    const [min, max] = GEN_RANGES[spec];
    return allSpecies.filter(p => p.nat_dex_id >= min && p.nat_dex_id <= max);
  }
  if (Array.isArray(spec) && spec.length === 2 && typeof spec[0] === 'number' && typeof spec[1] === 'number') {
    const [min, max] = spec;
    return allSpecies.filter(p => p.nat_dex_id >= min && p.nat_dex_id <= max);
  }
  if (Array.isArray(spec)) {
    const ids = new Set(spec);
    return allSpecies.filter(p => ids.has(p.nat_dex_id));
  }
  return allSpecies;
}

/**
 * Lightweight seeded LCG PRNG.  The same seed always produces the same sequence.
 * @param {number} seed
 * @returns {() => number}  Values in [0, 1).
 */
export function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}
