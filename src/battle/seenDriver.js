import { Battle } from '@spriteworld/battle/engine';
import store from '../store/index.js';

/**
 * The Pokédex's seen flags come from the battle itself: each Pokémon the other side sends out (a `switch:in` event
 * on side 1), wild or a trainer's, is marked seen as the scene plays it, as in the games. A trainer's Pokémon the
 * battle never reaches stays unseen.
 */

/** The enemy side's index in engine events (`SIDE.ENEMY`). */
const ENEMY_SIDE = 1;

/**
 * The species the other side sent out in `events`, by national dex number, in order.
 * @param {Array<object>} [events] - engine events
 * @returns {number[]}
 */
export function enemySpecies(events = []) {
  return events
    .filter(e => e?.type === 'switch:in' && e.side === ENEMY_SIDE && e.species != null)
    .map(e => Number(e.species));
}

/**
 * Wrap a battle (a BattleConfig or a driver) as a BattleScene driver that reports each species the other side sends
 * out. Everything else goes straight to the battle: `start`, `submit`, `getState`, `ended`, `bags`, `result` and
 * `log` (the engine's event log, which the e2e tests read).
 * @param {object} battle - a BattleConfig or a driver (`start` / `submit` / `getState`)
 * @param {function(number): void} onSeen - called with each national dex number, once per send-out
 * @returns {object} the driver
 */
export function seenDriver(battle, onSeen) {
  const inner = typeof battle?.start === 'function' && typeof battle?.submit === 'function' ? battle : new Battle(battle);
  const watch = out => {
    for (const id of enemySpecies(out?.events)) onSeen(id);
    return out;
  };
  return {
    start: () => watch(inner.start()),
    submit: response => watch(inner.submit(response)),
    getState: () => inner.getState(),
    get ended() { return inner.ended; },
    get bags() { return inner.bags; },
    get result() { return inner.result; },
    get log() { return inner.log; },
  };
}

/**
 * The `battle-start` payload with its battle marking the Pokédex: `pokedex/SEE` for each Pokémon the other side
 * sends out. Left as it is when nothing of the battle is written back: a scripted battle (the Old Man tutorial) or
 * `meta.writeBack` false (a stand-in player), as applyBattleResult does.
 * @param {object} payload - the `battle-start` payload (toBattleConfig.js launchPayload)
 * @param {object} [s] - the Vuex store
 * @returns {object} BattleScene's launch data
 */
export function withPokedexSeen(payload, s = store) {
  const battle = payload?.battle;
  if (!battle || payload.meta?.writeBack === false) return payload;
  if (typeof battle.getState === 'function' && battle.getState()?.scripted) return payload;
  return { ...payload, battle: seenDriver(battle, id => s.commit('pokedex/SEE', id)) };
}
