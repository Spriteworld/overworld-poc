import { getLevelUpMoves, getMoveDef, buildStoredMon, EXPERIENCE_TABLES, GROWTH, GAMES } from '@spriteworld/pokemon-data';
import { applyRareCandy } from './rareCandyEffect.js';

const mon = (species, level, extra = {}) => ({
  ...buildStoredMon(species, level, { game: GAMES.POKEMON_FIRE_RED, generation: 3, rng: () => 0.5 }),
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
});
