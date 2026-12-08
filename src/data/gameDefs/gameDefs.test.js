// Character's own presets (data/gameDefs): nuzlocke and randomizer are the kanto world's definition with a few rule
// changes. Each world tests its own definition (worlds/<world>/gameDef.test.js), and gameDef.js helpers have their
// own tests (data/gameDef.test.js).
import { getGameDef, setGameDef, filterByAvailablePokemon, GEN_RANGES } from '@Data/gameDef.js';
import kanto from '@Worlds/kanto/gameDef.js';
import nuzlocke from './nuzlocke.js';
import randomizer from './randomizer.js';

const PRESETS = { nuzlocke, randomizer };

afterEach(() => setGameDef({}));

// ─── Shape every preset must have ─────────────────────────────────────────────

describe.each(Object.keys(PRESETS))('%s preset', (id) => {
  const def = PRESETS[id];

  test('has a name, a start scene and a start tile', () => {
    expect(typeof def.name).toBe('string');
    expect(def.name.length).toBeGreaterThan(0);
    expect(typeof def.overworldScene).toBe('string');
    expect(typeof def.startScene).toBe('string');
    expect(def.startTile).toEqual({ x: expect.any(Number), y: expect.any(Number), charLayer: expect.any(String) });
  });

  test('uses only known rule values', () => {
    expect(['vanilla', 'nuzlocke']).toContain(def.gameMode);
    expect(['vanilla', 'random', '4random']).toContain(def.learnsets);
    expect(['vanilla', 'random']).toContain(def.encounterTables);
    expect(['vanilla', 'random']).toContain(def.entranceRandomizer);
    expect(Object.keys(GEN_RANGES)).toContain(def.availablePokemon);
    expect(def.expRateMultiplier).toBeGreaterThan(0);
    expect(def.maxMoney).toBeGreaterThan(0);
    expect(def.maxLevel).toBeGreaterThan(0);
    expect(def.maxLevel).toBeLessThanOrEqual(100);
  });

  test('offers three starters from its species pool', () => {
    expect(def.starterMon).toHaveLength(3);
    const pool = filterByAvailablePokemon(def.starterMon.map(n => ({ nat_dex_id: n })), def.availablePokemon);
    expect(pool).toHaveLength(3);
  });

  test('can be made the active definition', () => {
    setGameDef(def);
    expect(getGameDef()).toMatchObject({ id, name: def.name, gameMode: def.gameMode, learnsets: def.learnsets });
  });
});

// ─── Kanto variants ───────────────────────────────────────────────────────────

/** The keys whose values differ between two definitions. */
const changedKeys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]).sort();

describe('kanto variants', () => {
  test('nuzlocke is kanto with the nuzlocke rule on', () => {
    expect(changedKeys(kanto, nuzlocke)).toEqual(['gameMode', 'id', 'name']);
    expect(nuzlocke.gameMode).toBe('nuzlocke');
    expect(kanto.gameMode).toBe('vanilla');
  });

  test('randomizer is kanto with random encounters, movesets and warps', () => {
    expect(changedKeys(kanto, randomizer)).toEqual(['encounterTables', 'entranceRandomizer', 'id', 'learnsets', 'name']);
    expect(randomizer).toMatchObject({ encounterTables: 'random', learnsets: '4random', entranceRandomizer: 'random' });
    expect(kanto).toMatchObject({ encounterTables: 'vanilla', learnsets: 'vanilla', entranceRandomizer: 'vanilla' });
  });

  test('variants share kanto\'s world: same game, dex and start', () => {
    for (const def of [nuzlocke, randomizer]) {
      expect(def.game).toBe(kanto.game);
      expect(def.dex).toBe(kanto.dex);
      expect(def.startScene).toBe(kanto.startScene);
      expect(def.overworldScene).toBe(kanto.overworldScene);
    }
  });

  test('names are distinct', () => {
    const names = [kanto, ...Object.values(PRESETS)].map(d => d.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
