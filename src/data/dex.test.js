import { GAMES, buildStoredMon, getMoveDef, storedStats } from '@spriteworld/pokemon-data';
import { getGameDef, setGameDef } from './gameDef.js';
import { dexSpec, getDex, gameRules, evolutionLabel } from './dex.js';
import { applyRareCandy } from './items/rareCandyEffect.js';
import { monStats } from '@Utilities/monInfo.js';

const FR = GAMES.POKEMON_FIRE_RED;

afterEach(() => setGameDef({}));

describe('the world dex (gameDef dex)', () => {
  test('Kanto is the plain FireRed data, every species up to Gen 3', () => {
    const dex = getDex();
    expect(dex.game).toBe(FR);
    expect(dex.ids()).toHaveLength(386);
    expect(dex.regionalIds()).toHaveLength(151);
    expect(getDex()).toBe(dex);
  });

  test('dexSpec fills in the definition\'s game', () => {
    const def = { game: FR, dex: { species: 'gen_1' } };
    expect(dexSpec(def)).toEqual({ species: 'gen_1', game: FR });
    expect(dexSpec(def)).toBe(dexSpec(def));
    expect(dexSpec({ game: FR })).toEqual({ game: FR });
  });

  test('gameRules carries the generation, features and dex', () => {
    const rules = gameRules();
    expect(rules.gen).toBe(3);
    expect(rules.dex).toBe(getDex());
    expect(rules.features).toBeDefined();
  });

  test('evolution labels', () => {
    expect(evolutionLabel({ method: 'LEVEL', value: 16 })).toBe('Lv.16');
    expect(evolutionLabel({ method: 'ITEM', value: 'Moon Stone' })).toBe('Moon Stone');
    expect(evolutionLabel({ method: 'TRADE_ITEM', value: "King's Rock" })).toBe("Trade King's Rock");
    expect(evolutionLabel({ method: 'FRIENDSHIP_NIGHT' })).toBe('Friendship (night)');
    expect(evolutionLabel({ method: 'LEVEL_ATK_GT_DEF', value: 20 })).toBe('Lv.20 Atk>Def');
  });
});

describe('a custom world dex reaches the game', () => {
  beforeEach(() => setGameDef({
    dex: {
      species: 'gen_1',
      pokemon: {
        PIKACHU: { baseStats: { hp: 200 }, evolutions: [{ method: 'LEVEL', value: 11, target: 'raichu' }], learnset: [[11, 'Surf']] },
      },
    },
  }));

  test('the dex follows the definition', () => {
    expect(getDex().ids()).toHaveLength(151);
    expect(getDex().getEvolutions('golbat')).toEqual([]);
    expect(gameRules().dex).toBe(getDex());
  });

  test('Rare Candy uses the world\'s evolutions and learnset', () => {
    const mon = buildStoredMon(25, 10, { game: FR, generation: 3, rng: () => 0.5, moves: [] });
    const r = applyRareCandy({ ...mon, moves: [] });
    expect(r.readyToEvolve).toBe(26);
    expect(r.newMoves.map(m => m.id)).toEqual([getMoveDef('Surf', 3).id]);
  });

  test('menu stats use the world\'s base stats', () => {
    const mon = buildStoredMon(25, 50, { dex: dexSpec(getGameDef()), rng: () => 0.5 });
    const plain = storedStats(mon, 3).hp;
    expect(monStats(mon).hp).toBeGreaterThan(plain);
  });
});
