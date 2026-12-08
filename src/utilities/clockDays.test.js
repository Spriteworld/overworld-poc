import store from '../store/index.js';
import { tickClockDays, localDayNumber } from './clockDays.js';

describe('clock days (Pokérus countdown)', () => {
  beforeEach(() => {
    store.commit('party/RESET');
    store.commit('game/SET_CLOCK_DAY', null);
    store.commit('party/ADD_POKEMON', { natDexId: 25, level: 5 });
    store.state.party.list[0].pokerus = { strain: 3, days: 3 };
  });

  test('the first check only records the day', () => {
    const now = new Date(2026, 11, 3, 12);
    expect(tickClockDays(now)).toBe(0);
    expect(store.state.game.clockDay).toBe(localDayNumber(now));
    expect(store.state.party.list[0].pokerus).toEqual({ strain: 3, days: 3 });
  });

  test('days passed count the Pokérus down, and a long gap cures it', () => {
    tickClockDays(new Date(2026, 11, 3, 23));
    expect(tickClockDays(new Date(2026, 11, 4, 1))).toBe(1);
    expect(store.state.party.list[0].pokerus).toEqual({ strain: 3, days: 2 });
    expect(tickClockDays(new Date(2026, 11, 20))).toBe(16);
    expect(store.state.party.list[0].pokerus.days).toBe(0);
  });

  test('a clock set back counts nothing', () => {
    tickClockDays(new Date(2026, 11, 3));
    expect(tickClockDays(new Date(2026, 11, 1))).toBe(0);
    expect(store.state.party.list[0].pokerus).toEqual({ strain: 3, days: 3 });
  });
});
