import { getLevelUpMoves, getMoveDef, buildStoredMon, EXPERIENCE_TABLES, GROWTH, GAMES } from '@spriteworld/data';
import { applyRareCandy } from './rareCandyEffect.js';

const mon = (species, level, extra = {}) => ({
  ...buildStoredMon(species, level, { game: GAMES.POKEMON_FIRE_RED, generation: 3, rng: () => 0.5 }),
  ...extra,
});
/** An Emerald Pokémon, for species FireRed's dex doesn't have (Wurmple, Nincada). */
const emerald = (species, level, extra = {}) => ({
  ...buildStoredMon(species, level, { game: GAMES.POKEMON_EMERALD, generation: 3, rng: () => 0.5 }),
  ...extra,
});

describe('applyRareCandy (stored Pokémon)', () => {
  test('levels up and sets EXP from the species growth rate', () => {
    const r = applyRareCandy(mon(25, 10), 3);
    expect(r.success).toBe(true);
    expect(r.newLevel).toBe(11);
    expect(r.newExp).toBe(EXPERIENCE_TABLES[GROWTH.MEDIUM_FAST][10]);
  });

  test('learns the level-up moves of the new level as stored slots', () => {
    // Find a level where Pikachu learns something and give it a free slot.
    const level = [...Array(60).keys()].find(l => l > 2 && getLevelUpMoves(25, l, 3).length);
    const r = applyRareCandy(mon(25, level - 1, { moves: [] }), 3);
    const ids = getLevelUpMoves(25, level, 3);
    expect(r.newMoves.map(m => m.id)).toEqual(ids);
    for (const m of r.newMoves) expect(m).toEqual({ id: m.id, pp: getMoveDef(m.id, 3).pp, ppUps: 0 });
    expect(r.pendingMovesToLearn).toEqual([]);
  });

  test('a full moveset queues the move id instead', () => {
    const level = [...Array(60).keys()].find(l => l > 2 && getLevelUpMoves(25, l, 3).length);
    const four = ['tackle', 'growl', 'surf', 'fly'].map(n => ({ id: getMoveDef(n, 3).id, pp: 5, ppUps: 0 }));
    const r = applyRareCandy(mon(25, level - 1, { moves: four }), 3);
    expect(r.newMoves).toEqual([]);
    expect(r.pendingMovesToLearn).toEqual(getLevelUpMoves(25, level, 3));
  });

  test('evolution is ready at the level, unless an Everstone is held', () => {
    expect(applyRareCandy(mon(1, 15), 3).readyToEvolve).toBe(2);
    expect(applyRareCandy(mon(1, 15, { item: 'everstone' }), 3).readyToEvolve).toBeNull();
  });

  // The same evolution check as battles (data getLevelUpEvolution), not just plain LEVEL entries.
  test('Tyrogue evolves by its Attack vs Defense at the new level', () => {
    // Tyrogue is in neither FireRed's nor Emerald's dex: a bare stored Pokémon.
    const into = ivs => applyRareCandy({ species: 236, level: 19, nature: 'HARDY', moves: [], ivs }, 3).readyToEvolve;
    const flat = { hp: 0, attack: 0, defense: 0, spAttack: 0, spDefense: 0, speed: 0 };
    expect(into({ ...flat, attack: 31 })).toBe(106);   // Hitmonlee
    expect(into({ ...flat, defense: 31 })).toBe(107);  // Hitmonchan
    expect(into(flat)).toBe(237);                      // Hitmontop
  });

  test('Wurmple evolves by personality and Nincada into Ninjask', () => {
    expect(applyRareCandy(emerald(265, 6, { personality: 0 }), 3).readyToEvolve).toBe(266);           // Silcoon
    expect(applyRareCandy(emerald(265, 6, { personality: 9 << 16 }), 3).readyToEvolve).toBe(268);     // Cascoon
    expect(applyRareCandy(emerald(290, 19), 3).readyToEvolve).toBe(291);
  });

  test('friendship evolutions trigger on the level-up; day/night ones need the time of day', () => {
    expect(applyRareCandy(mon(42, 30, { friendship: 220 }), 3).readyToEvolve).toBe(169);          // Golbat → Crobat
    expect(applyRareCandy(mon(42, 30, { friendship: 100 }), 3).readyToEvolve).toBeNull();
    expect(applyRareCandy(mon(133, 30, { friendship: 220 }), 3).readyToEvolve).toBeNull();
    expect(applyRareCandy(mon(133, 30, { friendship: 220 }), 3, { timeOfDay: 'night' }).readyToEvolve).toBe(197);
  });

  test('Gen 1 has no Everstone: it does not stop the evolution', () => {
    expect(applyRareCandy(mon(1, 15, { item: 'everstone' }), 1).readyToEvolve).toBe(2);
  });
});
