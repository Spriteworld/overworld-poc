import { blackoutMoneyLoss, Mechanics } from '@spriteworld/data';
import { getGameDef, battleFeatures } from '@Data/gameDef.js';
import { gameGeneration } from '@Utilities/monInfo.js';
import { rng } from '@Utilities/rng.js';
import store from '../store/index.js';
import { ownedBadges } from './toBattleConfig.js';

/**
 * Write a battle-pr BattleResult back to the save (docs/BattleWiring.md, "OverworldUI"):
 *
 * - `result.party` → `party/SYNC_AFTER_BATTLE` (by `pid`: HP, status, PP, level, EXP, EVs, friendship, item,
 *   Pokérus).
 * - `result.catches` → the party, or the box when it's full, with the ball and the level met; the Pokédex's
 *   caught flag; the nuzlocke zone flag.
 * - `result.money` → `game/ADD_MONEY` (prize money and Pay Day, Amulet Coin included).
 * - a win → `quests/BATTLE_WON` (repeatable quests' `cooldown.battles`).
 * - lose / draw → the blackout: data's `blackoutMoneyLoss` (the `blackoutMoney` battle feature) and
 *   `party/RESTORE_ALL`; the caller warps to the heal location. With `meta.canLose` (start_battle `can_lose`,
 *   pokefirered's first rival battle) the party is healed and that's all: no money lost, no white-out.
 *
 * Nothing is written for a scripted result (the Old Man tutorial) or when `meta.writeBack` is false (a
 * `player_override` battle). Items need no sync: the bag adapter took them as they were used.
 *
 * @param {object|null} result - a BattleResult
 * @param {object} [meta] - the launch payload's `meta` (toBattleConfig.js)
 * @param {object} [s] - the Vuex store
 * @returns {{whiteOut: boolean, moneyLost: number, evolutions: Array<{pid: number, species: number, into: number,
 *   mon: object}>, caught: number[]}} what's left for the scene: the white-out warp, the evolutions to show and
 *   the pids of the Pokémon caught (to offer nicknames for)
 */
export function applyBattleResult(result, meta = {}, s = store) {
  const none = { whiteOut: false, moneyLost: 0, evolutions: [], caught: [] };
  if (!result || result.scripted || meta.writeBack === false) return none;

  const party = result.party ?? [];
  s.commit('party/SYNC_AFTER_BATTLE', party);

  const caught = [];
  for (const { spec, ball, metLevel } of result.catches ?? []) {
    const mon = caughtMon(spec, { ball, metLevel }, s.state.party);
    s.commit('party/ADD_CAUGHT', mon);
    caught.push(mon.pid);
    if (mon.species != null) s.commit('pokedex/CATCH', mon.species);
    if (meta.nuzlockeFlag) s.commit('game/PATCH_FLAGS', { [meta.nuzlockeFlag]: true });
  }

  if (result.money > 0) s.commit('game/ADD_MONEY', result.money);
  if (result.outcome === 'win') s.commit('quests/BATTLE_WON');

  let moneyLost = 0;
  const lost = result.outcome === 'lose' || result.outcome === 'draw';
  const whiteOut = lost && !meta.canLose;
  if (lost && !whiteOut) s.commit('party/RESTORE_ALL');
  if (whiteOut) {
    moneyLost = blackoutMoneyLoss({
      money: s.state.game.money,
      badgeCount: ownedBadges(s.state.game.gameFlags).length,
      highestLevel: Math.max(1, ...s.state.party.list.map(m => m?.level ?? 1)),
    }, worldRules());
    if (moneyLost > 0) s.commit('game/ADD_MONEY', -moneyLost);
    s.commit('party/RESTORE_ALL');
  }

  const evolutions = (result.pendingEvolutions ?? []).flatMap((e) => {
    const pid = party[e.partyIndex]?.pid;
    const mon = s.state.party.list.find(m => m?.pid === pid);
    return mon ? [{ pid, species: e.species, into: e.into, mon }] : [];
  });

  return { whiteOut, moneyLost, evolutions, caught };
}

/** The world's generation with its battle features, for data's rules. */
export function worldRules(def = getGameDef()) {
  return Mechanics.withFeatures(gameGeneration(def), battleFeatures(def));
}

/**
 * A caught Pokémon as the save keeps it: the battle's spec (the wild Pokémon, made with the player's OT) with the
 * ball it was caught in and the level it was met at; a fresh `pid` if it has none or shares one.
 * @param {object} spec
 * @param {{ball?: string, metLevel?: number}} caught
 * @param {{list: object[], box: object[]}} partyState
 * @returns {object}
 */
export function caughtMon(spec, { ball, metLevel } = {}, partyState = { list: [], box: [] }) {
  const mon = { ...spec, ...(ball ? { ball } : {}), ...(metLevel != null ? { metLevel } : {}) };
  delete mon.shiny; // worked out from the personality and the OT (data isShiny)
  const taken = new Set([...partyState.list, ...partyState.box].map(m => m?.pid));
  if (mon.pid == null || taken.has(mon.pid)) {
    let pid;
    do pid = Date.now() + Math.floor(rng() * 1000); while (taken.has(pid));
    mon.pid = pid;
  }
  return mon;
}
