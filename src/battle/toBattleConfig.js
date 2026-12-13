import { ScriptedBattle, aiItemType, MAX_TRAINER_ITEMS } from '@spriteworld/battle/engine';
import { getBattleItemEffect, getSpeciesDisplayName } from '@spriteworld/data';
import { getGameDef, battleFeatures } from '@Data/gameDef.js';
import { dexSpec, getDex } from '@Data/dex.js';
import { resolveItemId } from '@Data/itemDefs.js';
import { gameGeneration, monIsShiny } from '@Utilities/monInfo.js';
import { battleThemeSpec } from '@Utilities/windowTheme.js';
import { getBattleTheme } from '@Utilities/tiles.js';
import { rng } from '@Utilities/rng.js';
import { expandText, expandPages } from '@Utilities/textTokens.js';
import store from '../store/index.js';
import { ASSETS_BASE } from './assetsBase.js';

/**
 * The game's side of a battle-pr battle (see docs/BattleWiring.md): each builder makes the payload that
 * `battle-start` carries and OverworldUI launches BattleScene with (`SCENE_KEY`). The payload is BattleScene's
 * launch data (`battle`, `assets`, `theme`, `speed`, `volume`, `fov`) plus `meta`, the game's own notes for
 * the result handling (OverworldUI):
 *
 * - `meta.kind`: 'wild' | 'trainer' | 'script'
 * - `meta.isTrainer`: the closing-bars transition
 * - `meta.writeBack`: false when the battle is played with someone else's party (the Old Man tutorial, a
 *   `player_override`): nothing of the result is written to the save
 * - `meta.nuzlockeFlag`: the game flag a catch sets (nuzlocke: one catch per zone)
 *
 * The player's party is passed as stored (the engine copies it); the bag is the Vuex bag through battle-pr's
 * `{ list, remove }` adapter, so items used in battle leave the bag as they are used.
 */

const BAG_POCKETS = ['items', 'medicine', 'pokeballs'];

/** textSpeed option → BattleScene speed (animations and text). */
const TEXT_SPEED = { normal: 1, fast: 1.5, instant: 3 };

export { ASSETS_BASE };

// ─── Shared pieces ──────────────────────────────────────────────────────────

/**
 * The Vuex bag as a battle-pr bag: the usable pockets' counts, and `remove` takes one through `bag/USE_ITEM`.
 * @param {object} [s] - the Vuex store
 * @returns {{list: function(): Array<[string, number]>, remove: function(string): void}}
 */
export function storeBag(s = store) {
  return {
    list: () => BAG_POCKETS.flatMap(k => (s.state.bag[k] ?? []).map(e => [e.id, e.quantity])),
    remove: id => s.commit('bag/USE_ITEM', id),
  };
}

/**
 * The badges owned, as numbers 1–8: the gameDef's `badgeFlags` (badge 1 first) that are set.
 * @param {object} [flags] - the game flags
 * @param {object} [def] - the game definition
 * @returns {number[]}
 */
export function ownedBadges(flags = store.state.game.gameFlags, def = getGameDef()) {
  return (def.badgeFlags ?? []).flatMap((flag, i) => (flags?.[flag] ? [i + 1] : []));
}

/** Dex numbers registered as caught (Repeat Ball, the critical capture chance). */
export function caughtSpecies(entries = store.getters['pokedex/entries']) {
  return Object.entries(entries ?? {}).filter(([, e]) => e?.caught).map(([id]) => Number(id));
}

/**
 * The time of day for the battle (Dusk Ball, the time evolutions): TimeOverlay's flags; evening counts as night.
 * @param {object} [flags] - TimeOverlay's `time` ({morning, day, evening, night})
 * @returns {'morning'|'day'|'night'}
 */
export function timeOfDay(flags) {
  if (flags?.morning) return 'morning';
  if (flags?.evening || flags?.night) return 'night';
  return 'day';
}

/** The battle features for the world: the gameDef's `battleFeatures` plus its EXP rate. */
export function worldFeatures(def = getGameDef()) {
  return { ...battleFeatures(def), expMultiplier: def.expRateMultiplier ?? 1 };
}

/** The player's side: the stored party, the bag, badges and the Pokédex. */
export function playerSide(s = store) {
  return {
    name: s.state.game.playerName ?? 'PLAYER',
    party: s.state.party.list,
    bag: storeBag(s),
    badges: ownedBadges(s.state.game.gameFlags),
    caughtSpecies: caughtSpecies(s.getters?.['pokedex/entries'] ?? s.state.pokedex.entries),
  };
}

/** The common BattleConfig fields. */
function baseConfig(scene, type) {
  const time = scene?.game?.scene?.getScene?.('TimeOverlay')?.time;
  return {
    type,
    generation: gameGeneration(),
    features: worldFeatures(),
    // The world's dex (gameDef `dex`): battle species data, level-up moves and evolutions follow it.
    dex: dexSpec(),
    seed: Math.floor(rng() * 0x100000000) >>> 0,
    field: { timeOfDay: timeOfDay(time) },
  };
}

/**
 * The battle and evolution scenes' `volume` ({music, sfx}, 0–1) from the game's options (0–20).
 * @param {object} [g] - the game store state
 * @returns {{music: number, sfx: number}}
 */
export function sceneVolume(g = store.state.game) {
  return { music: (g.bgmVolume ?? 12) / 20, sfx: (g.sfxVolume ?? 20) / 20 };
}

/**
 * EvolutionScene launch data for a stored Pokémon evolving into `into`: one builder for every evolution
 * (after a battle, Rare Candy), so they all show the nickname, use the options' volume and load from the asset base.
 * @param {object} mon - the stored Pokémon
 * @param {number} into - the species it evolves into
 * @param {function(boolean): void} onComplete - called with whether it evolved
 * @returns {object}
 */
export function evolutionPayload(mon, into, onComplete) {
  const dex = getDex();
  const nameOf = id => {
    try { return getSpeciesDisplayName(dex.getPokemonById(id)) || `#${id}`; } catch { return `#${id}`; }
  };
  return {
    fromSpecies: mon.species,
    toSpecies:   into,
    fromName:    mon.nickname || nameOf(mon.species),
    toName:      nameOf(into),
    shiny:       monIsShiny(mon),
    gender:      mon.gender ?? null,
    assets:      { basePath: ASSETS_BASE },
    volume:      sceneVolume(),
    canCancel:   true,
    onComplete,
  };
}

/**
 * Write an evolution the player let happen: the party member becomes `into` and the Pokédex marks `into` caught
 * (the games register an evolved Pokémon as owned). Every evolution (after a battle, Rare Candy) goes through here.
 * @param {number} pid - the party member's personality
 * @param {number} into - the species it evolved into
 * @param {object} [s] - the store
 */
export function commitEvolution(pid, into, s = store) {
  s.commit('party/EVOLVE', { pid, targetSpecies: into });
  s.commit('pokedex/CATCH', into);
}

/**
 * Wrap a battle (config or driver) as the `battle-start` payload.
 * @param {object} scene - the map scene (its battle-theme map setting picks the background)
 * @param {object} battle - a BattleConfig or a driver
 * @param {object} meta
 */
export function launchPayload(scene, battle, meta) {
  const g = store.state.game;
  return {
    battle,
    assets: { basePath: ASSETS_BASE, background: getBattleTheme(scene) },
    theme: battleThemeSpec(),
    speed: TEXT_SPEED[g.textSpeed] ?? 1,
    volume: sceneVolume(g),
    fov: g.fov,
    damageNumbers: g.damageNumbers !== false,
    // The battle's message box fills in the same placeholders as the overworld text box ({rival}, {player}, {e}, …).
    formatText: expandText,
    meta: { writeBack: true, nuzlockeFlag: null, ...meta },
  };
}

/** The nuzlocke flag for a zone, or null when the game isn't a nuzlocke or there's no zone. */
export function nuzlockeFlag(zone, def = getGameDef()) {
  if (def.gameMode !== 'nuzlocke' || !zone?.tableId) return null;
  return `nuzlocke_caught_${zone.tableId}_${zone.section ?? 'grass'}`;
}

// ─── Builders ───────────────────────────────────────────────────────────────

/**
 * A wild battle against one stored Pokémon.
 * @param {object} scene
 * @param {object} mon - the wild Pokémon, stored shape (buildStoredMon, with the player's OT)
 * @param {{zone?: {tableId: string, section?: string}}} [opts] - the encounter zone (nuzlocke)
 */
export function wildBattle(scene, mon, { zone } = {}) {
  const flag = nuzlockeFlag(zone);
  const zoneUsed = !!(flag && store.state.game.gameFlags[flag]);
  const config = {
    ...baseConfig(scene, 'wild'),
    player: playerSide(),
    enemy: { party: [mon] },
    ...(zoneUsed ? { options: { canCatch: false } } : {}),
  };
  return launchPayload(scene, config, { kind: 'wild', isTrainer: false, nuzlockeFlag: zoneUsed ? null : flag });
}

/**
 * The trainer's battle sprite under the assets' basePath, if the world ships one.
 * @param {string} [name] - the map's battle-texture (or overworld-texture)
 * @param {object} [known] - the sprite names shipped (Tileset.trainer); unchecked when absent
 * @returns {string|null}
 */
export function trainerSpritePath(name, known) {
  if (!name || typeof name !== 'string') return null;
  if (known && !(name in known)) return null;
  return `characters/trainer/${name}.png`;
}

/** Text from a map property: a string or pages; blank → undefined. */
function pages(text) {
  if (Array.isArray(text)) return text.filter(t => typeof t === 'string' && t.trim()).length ? text : undefined;
  return typeof text === 'string' && text.trim() ? text : undefined;
}

/**
 * @typedef {object} TrainerText - each a string or pages (one message each); blank ones are left out
 * @property {string|string[]} [start] - in battle, once both leads are out, before the first turn
 * @property {string|string[]} [midFight] - the trainer's "last Pokémon" line: `lastSwitchIn` when they have more
 *   than one Pokémon, else `lastLowHp`. An explicit `lastSwitchIn` / `lastLowHp` wins
 * @property {string|string[]} [firstDown] - when one of their Pokémon first faints (not their last)
 * @property {string|string[]} [lastSwitchIn] - as they send out their last Pokémon
 * @property {string|string[]} [lastLowHp] - when their last Pokémon falls to 1/4 HP or less
 * @property {string|string[]} [defeat] - after "Player defeated X!"
 * @property {string|string[]} [victory] - when the player loses, before the white-out
 */

/**
 * battle-pr's `enemy.text` from a trainer's lines (`midFight` resolved by team size). Each line is said at most
 * once a battle; see battle-pr `src/engine/field/trainerLines.js`.
 * @param {TrainerText} text
 * @param {number} teamSize
 * @returns {Object<string, string|string[]>}
 */
export function trainerLines(text = {}, teamSize = 1) {
  const lines = {};
  for (const key of ['start', 'firstDown', 'lastSwitchIn', 'lastLowHp', 'defeat', 'victory']) {
    if (pages(text[key])) lines[key] = pages(text[key]);
  }
  const mid = pages(text.midFight);
  const midKey = teamSize > 1 ? 'lastSwitchIn' : 'lastLowHp';
  if (mid && !lines[midKey]) lines[midKey] = mid;
  return lines;
}

/**
 * battle's `enemy.items` from a trainer's item list (Tiled `trainer-items` / start_battle `items`): up to
 * MAX_TRAINER_ITEMS (4) item ids, each used once by the AI (battle docs/AI.md "Trainer items").
 * - An entry is an `inventory-entry` (`{name, qty}`, qty copies), or a bare item name or id.
 * - Names go through data's item lookup, so `Full Restore`, `FULL_RESTORE` and `full_restore` are the same item.
 * - Items a trainer can't use in the generation (balls, revives, PP items, unknown names) are dropped with a
 *   warning, and so is anything past the fourth item.
 * @param {Array<{name: string, qty?: number}|string>|undefined} entries
 * @param {number|string} generation
 * @returns {string[]}
 */
export function trainerItems(entries, generation) {
  const out = [];
  for (const raw of Array.isArray(entries) ? entries : []) {
    const entry = raw && raw.type === 'class' && 'value' in raw ? raw.value : raw;
    const name = typeof entry === 'string' ? entry : entry?.name;
    if (typeof name !== 'string' || name.trim() === '') continue;
    const qty = typeof entry === 'string' ? 1 : Math.max(0, Math.floor(entry.qty ?? 1));
    const effect = getBattleItemEffect(name.trim(), generation);
    if (!aiItemType(effect)) {
      console.warn(`[trainerItems] a trainer can't use "${name}" in Gen ${generation}; dropped`);
      continue;
    }
    for (let i = 0; i < qty; i++) out.push(effect.id);
  }
  if (out.length > MAX_TRAINER_ITEMS) {
    console.warn(`[trainerItems] a trainer carries at most ${MAX_TRAINER_ITEMS} items; dropped ${out.slice(MAX_TRAINER_ITEMS).join(', ')}`);
  }
  return out.slice(0, MAX_TRAINER_ITEMS);
}

/**
 * A trainer battle.
 * @param {object} scene
 * @param {object} trainer
 * @param {string} trainer.name - may use placeholders, e.g. `{rival}` (textTokens.js)
 * @param {object[]} trainer.party - stored Pokémon
 * @param {string} [trainer.ai] - the AI type (aiTypes.js)
 * @param {number} [trainer.prizeMoney]
 * @param {string|null} [trainer.sprite] - a path under basePath (trainerSpritePath)
 * @param {TrainerText} [trainer.text] - the trainer's lines in battle (trainerLines)
 * @param {Array<object|string>} [trainer.items] - items the trainer's AI may use (trainerItems)
 */
export function trainerBattle(scene, { name, party, ai = 'trainer', prizeMoney = 0, sprite = null, text = {}, items = [] }) {
  // The name and lines take the text box's placeholders ({rival}, {player}, {e}, …: textTokens.js).
  const lines = Object.fromEntries(Object.entries(trainerLines(text, party.length)).map(([k, v]) => [k, expandPages(v)]));
  const config = {
    ...baseConfig(scene, 'trainer'),
    // The Battle Style option: SHIFT offers a switch before the trainer's next Pokémon.
    options: { battleStyle: store.state.game.battleStyle === 'set' ? 'set' : 'shift' },
    player: playerSide(),
    enemy: {
      name: expandText(name), party, ai, trainerClass: ai, prizeMoney,
      ...(sprite ? { sprite } : {}),
      ...(Object.keys(lines).length ? { text: lines } : {}),
    },
  };
  const bag = trainerItems(items, config.generation);
  if (bag.length) config.enemy.items = bag;
  return launchPayload(scene, config, { kind: 'trainer', isTrainer: true });
}

/**
 * A `start_battle` script battle. With a `player` the battle is played with that party and bag and nothing is
 * written back; with `tutorial` it plays itself (ScriptedBattle: the Old Man's catch) and nothing is written back.
 * @param {object} scene
 * @param {object} opts
 * @param {'wild'|'trainer'} opts.type
 * @param {object} opts.enemy - `{ party, ai? }`, plus the trainerBattle fields for a trainer
 * @param {{name?: string, party?: object[], bag?: Object.<string, number>}} [opts.player] - a stand-in player
 * @param {boolean} [opts.tutorial] - play the battle from `script`
 * @param {boolean} [opts.alwaysCatch] - every ball catches (the tutorial's `force_catch`)
 * @param {boolean} [opts.canLose] - a loss isn't a white-out (`can_lose`): no white-out text, and
 *   applyBattleResult heals the party instead of charging money and warping
 * @param {Array<object>} [opts.script] - ScriptedBattle entries (tutorial)
 */
export function scriptBattle(scene, { type = 'wild', enemy, player = null, tutorial = false, alwaysCatch = false, canLose = false, script = [] }) {
  let payload;
  if (type === 'trainer') {
    payload = trainerBattle(scene, enemy);
  } else {
    const wild = { party: enemy.party.slice(0, 1), ...(enemy.ai ? { ai: enemy.ai } : {}) };
    payload = launchPayload(scene, { ...baseConfig(scene, 'wild'), player: playerSide(), enemy: wild }, { kind: 'wild', isTrainer: false });
  }
  const config = payload.battle;
  if (player) {
    config.player = {
      name: player.name ?? 'PLAYER',
      party: player.party?.length ? player.party : store.state.party.list.map(m => ({ ...m })),
      bag: { ...(player.bag ?? {}) },
    };
  }
  if (alwaysCatch) config.options = { ...config.options, alwaysCatch: true };
  if (canLose) config.options = { ...config.options, whiteOut: false };
  if (tutorial) {
    config.options = { ...config.options, exp: false, pokerus: false };
    payload.battle = new ScriptedBattle(config, { script });
  }
  payload.meta = { ...payload.meta, kind: 'script', writeBack: !player && !tutorial, ...(canLose ? { canLose: true } : {}) };
  return payload;
}

/** An item name as an id when the item isn't registered: 'Poké Ball' → 'poke_ball'. */
function itemIdOf(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

/**
 * A script's `scripted_actions` entry as a ScriptedBattle entry: `use_item` (a ball, or an item on slot 0's
 * Pokémon), `fight` / `move` (a move index); anything else passes as a command.
 * @param {object} action
 * @returns {object}
 */
export function scriptAction(action) {
  if (action?.type === 'use_item') {
    const name = action.itemName ?? action.item ?? '';
    const id = resolveItemId(name) ?? (name ? itemIdOf(name) : 'poke_ball');
    return /_ball$/.test(id) ? { type: 'ball', slot: 0, item: id } : { type: 'item', slot: 0, item: id };
  }
  if (action?.type === 'fight' || action?.type === 'move') {
    return { type: 'fight', slot: 0, moveIndex: action.moveIndex ?? action.index ?? 0 };
  }
  return action;
}

// ─── Results ────────────────────────────────────────────────────────────────

/** BattleResult outcome → the word scripts and trainers compare (`battle_result`: won, lost, run, caught). */
const LEGACY_OUTCOME = { win: 'won', lose: 'lost', draw: 'lost', run: 'run', fled: 'run', caught: 'caught' };

/**
 * @param {object|null} result - a BattleResult
 * @returns {string|null}
 */
export function legacyOutcome(result) {
  return LEGACY_OUTCOME[result?.outcome] ?? null;
}
