import { getMoveDef, maxPp, GENDERS } from '@spriteworld/pokemon-data';
import {
  genderSymbol, pokerusState, abilityName, moveName, movePp, newMoveSlot, sameMove, monHp, monStats,
} from './monInfo.js';

describe('monInfo (stored Pokémon readers)', () => {
  test('gender, ability and Pokérus', () => {
    expect(genderSymbol({ gender: GENDERS.MALE })).toBe('♂');
    expect(genderSymbol({ gender: GENDERS.FEMALE })).toBe('♀');
    expect(genderSymbol({ gender: GENDERS.GENDERLESS })).toBe('');
    expect(abilityName({ ability: 'SHIELD_DUST' })).toBe('SHIELD DUST');
    expect(abilityName({ ability: null })).toBeNull();
    expect(pokerusState({ pokerus: { strain: 1, days: 2 } })).toBe('infected');
    expect(pokerusState({ pokerus: { strain: 1, days: 0 } })).toBe('cured');
    expect(pokerusState({ pokerus: null })).toBeNull();
  });

  test('moves: name, PP with PP Ups, new slot, same move', () => {
    const def = getMoveDef('thunderbolt', 3);
    const slot = newMoveSlot('thunderbolt', 3);
    expect(slot).toEqual({ id: def.id, pp: def.pp, ppUps: 0 });
    expect(moveName(slot, 3)).toBe(def.name);
    expect(movePp({ id: def.id, pp: 2, ppUps: 3 }, 3)).toEqual({ current: 2, max: maxPp(def.pp, 3, 3) });
    expect(sameMove(slot, 'thunderbolt', 3)).toBe(true);
    expect(sameMove(slot, def.id, 3)).toBe(true);
    expect(sameMove(slot, 'surf', 3)).toBe(false);
  });

  test('HP: unset is full, clamped otherwise', () => {
    const mon = {
      species: 25, level: 10, nature: 'HARDY',
      ivs: { hp: 31, attack: 31, defense: 31, spAttack: 31, spDefense: 31, speed: 31 },
      evs: { hp: 0, attack: 0, defense: 0, spAttack: 0, spDefense: 0, speed: 0 },
    };
    const max = monStats(mon, 3).hp;
    expect(monHp(mon, 3)).toEqual({ current: max, max });
    expect(monHp({ ...mon, hp: 5 }, 3)).toEqual({ current: 5, max });
    expect(monHp({ ...mon, hp: 999 }, 3)).toEqual({ current: max, max });
  });
});
