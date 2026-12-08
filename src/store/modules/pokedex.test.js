// pokedex store module: seen / caught entries by national dex id. The debug_fill_pokedex flag (data/gameFlags.js)
// fills the dex with all 386 species; both modes are tested by toggling the flag on the shared defaults object.
import defaultFlags from '@Data/gameFlags.js';
import pokedex from './pokedex.js';

jest.mock('@Data/party.js', () => ({
  defaultParty: [{ species: 1 }, { species: 4 }],
}));

const m = pokedex.mutations;
const originalFill = defaultFlags.debug_fill_pokedex;

/** Run the module with debug_fill_pokedex set to `fill`. */
const withFill = (fill) => {
  beforeEach(() => { defaultFlags.debug_fill_pokedex = fill; });
  afterEach(() => { defaultFlags.debug_fill_pokedex = originalFill; });
};

describe('normal dex (debug_fill_pokedex off)', () => {
  withFill(false);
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

describe('debug-filled dex (debug_fill_pokedex on)', () => {
  withFill(true);
  const fresh = () => pokedex.state();

  test('starts with all 386 species caught', () => {
    const { entries } = fresh();
    expect(Object.keys(entries)).toHaveLength(386);
    expect(entries[1]).toEqual({ seen: true, caught: true });
    expect(entries[386]).toEqual({ seen: true, caught: true });
    expect(entries[387]).toBeUndefined();
  });

  test('entries can be changed without touching the shared filled set', () => {
    const a = fresh();
    a.entries[1] = { seen: true, caught: false };
    expect(fresh().entries[1]).toEqual({ seen: true, caught: true });
  });

  test('LOAD keeps the dex full whatever the save says', () => {
    const s = fresh();
    s.entries = {};
    m.LOAD(s, { pokedex: { 25: { seen: true, caught: false } } });
    expect(Object.keys(s.entries)).toHaveLength(386);
    expect(s.entries[25]).toEqual({ seen: true, caught: true });
  });

  test('RESET refills the dex', () => {
    const s = fresh();
    s.entries = {};
    m.RESET(s);
    expect(Object.keys(s.entries)).toHaveLength(386);
  });
});
