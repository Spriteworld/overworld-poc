/**
 * Days passing on the game clock (the real-world clock, as TimeOverlay's time of day). pokeemerald counts RTC
 * days and calls UpdatePartyPokerusTime with the days since it last looked; this does the same with the local
 * date. The day last counted is `game.clockDay`, saved with the slot.
 */
import store from '../store/index.js';

/** Days since 1970-01-01 in local time. */
export function localDayNumber(date = new Date()) {
  return Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000);
}

/**
 * Count the days passed since the last call and apply them (Pokérus countdown). The first call of a game only
 * records the day. A clock set back counts nothing.
 * @param {Date} [now]
 * @returns {number} the days applied
 */
export function tickClockDays(now = new Date()) {
  const today = localDayNumber(now);
  const last  = store.state.game.clockDay;
  if (last == null || today < last) {
    store.commit('game/SET_CLOCK_DAY', today);
    return 0;
  }
  const days = today - last;
  if (days <= 0) return 0;
  store.commit('party/POKERUS_DAY_TICK', { days });
  store.commit('game/SET_CLOCK_DAY', today);
  return days;
}
