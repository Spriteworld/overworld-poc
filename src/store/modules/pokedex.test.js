// pokedex store module: seen / caught entries by national dex id. The save's debug_fill_pokedex flag shows all 386
// species through the `entries` getter without touching the real entries.
import pokedex, { ALL_CAUGHT, isDebugFill } from './pokedex.js';

jest.mock('@Data/party.js', () => ({
  defaultParty: [{ species: 1 }, { species: 4 }],
}));

const m = pokedex.mutations;
const shown = (state, fill) => pokedex.getters.entries(state, {}, { game: { gameFlags: { debug_fill_pokedex: fill } } });

describe('the real dex', () => {
  const fresh = () => pokedex.state();

  test('starts with the default party marked caught', () => {
    expect(fresh().entries).toEqual({
      1: { seen: true, caught: true },
      4: { seen: true, caught: true },
    });
  });

  test('SEE adds a seen, uncaught entry', () => {
    const s = fresh();
    m.SEE(s, 16);
    expect(s.entries[16]).toEqual({ seen: true, caught: false });
  });

  test('SEE never un-catches a caught species', () => {
    const s = fresh();
    m.CATCH(s, 25);
    m.SEE(s, 25);
    expect(s.entries[25]).toEqual({ seen: true, caught: true });
  });

  test('SEE marks an existing unseen entry seen', () => {
    const s = fresh();
    s.entries[30] = { seen: false, caught: false };
    m.SEE(s, 30);
    expect(s.entries[30]).toEqual({ seen: true, caught: false });
  });

  test('CATCH marks a species seen and caught', () => {
    const s = fresh();
    m.SEE(s, 19);
    m.CATCH(s, 19);
    m.CATCH(s, 150);
    expect(s.entries[19]).toEqual({ seen: true, caught: true });
    expect(s.entries[150]).toEqual({ seen: true, caught: true });
  });

  test('LOAD applies the saved entries', () => {
    const s = fresh();
    m.LOAD(s, { pokedex: { 25: { seen: true, caught: false }, 1: { seen: true, caught: true } } });
    expect(s.entries[25]).toEqual({ seen: true, caught: false });
    expect(s.entries[1]).toEqual({ seen: true, caught: true });
  });

  test('LOAD replaces the current entries instead of merging', () => {
    const s = fresh();
    m.CATCH(s, 150);
    m.LOAD(s, { pokedex: { 25: { seen: true, caught: false } } });
    expect(s.entries).toEqual({ 25: { seen: true, caught: false } });
  });

  test('LOAD without saved entries changes nothing', () => {
    const s = fresh();
    const before = JSON.parse(JSON.stringify(s.entries));
    m.LOAD(s, {});
    expect(s.entries).toEqual(before);
  });

  test('RESET goes back to the default party entries', () => {
    const s = fresh();
    m.CATCH(s, 25);
    m.SEE(s, 26);
    m.RESET(s);
    expect(Object.keys(s.entries).sort()).toEqual(['1', '4']);
  });

  test('each game gets its own entries object', () => {
    const a = fresh();
    m.CATCH(a, 99);
    expect(fresh().entries[99]).toBeUndefined();
  });
});

describe('debug_fill_pokedex', () => {
  const fresh = () => pokedex.state();

  test('on, the dex shows all 386 species caught', () => {
    const entries = shown(fresh(), true);
    expect(Object.keys(entries)).toHaveLength(386);
    expect(entries[1]).toEqual({ seen: true, caught: true });
    expect(entries[386]).toEqual({ seen: true, caught: true });
    expect(entries[387]).toBeUndefined();
  });

  test('the real entries are kept and saved underneath, and show again when it is switched off', () => {
    const s = fresh();
    m.CATCH(s, 25);
    expect(shown(s, true)).toBe(ALL_CAUGHT);
    expect(Object.keys(s.entries).sort()).toEqual(['1', '25', '4']);
    expect(shown(s, false)).toBe(s.entries);
  });

  test('LOAD and RESET never fill the real entries', () => {
    const s = fresh();
    m.LOAD(s, { pokedex: { 25: { seen: true, caught: false } } });
    expect(s.entries).toEqual({ 25: { seen: true, caught: false } });
    m.RESET(s);
    expect(Object.keys(s.entries)).toHaveLength(2);
  });

  test('a save filled by the old debug fill is recognised, and REBUILD keeps what the player owns', () => {
    expect(isDebugFill({ ...ALL_CAUGHT })).toBe(true);
    expect(isDebugFill({ ...ALL_CAUGHT, 151: { seen: true, caught: false } })).toBe(false);
    expect(isDebugFill({ 1: { seen: true, caught: true } })).toBe(false);
    const s = fresh();
    m.REBUILD(s, [4, 25]);
    expect(s.entries).toEqual({ 4: { seen: true, caught: true }, 25: { seen: true, caught: true } });
  });
});
