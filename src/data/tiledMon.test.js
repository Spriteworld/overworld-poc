import { tiledGender, tiledNature, tiledMonOverrides } from './tiledMon.js';

describe('tiledMon', () => {
  test('gender: any case or initial → GENDERS; empty/random → rolled', () => {
    expect(tiledGender('male')).toBe('MALE');
    expect(tiledGender('FEMALE')).toBe('FEMALE');
    expect(tiledGender('f')).toBe('FEMALE');
    expect(tiledGender('random')).toBeUndefined();
    expect(tiledGender('')).toBeUndefined();
    expect(tiledGender(undefined)).toBeUndefined();
  });

  test('nature: case-insensitive, unknown → undefined', () => {
    expect(tiledNature('adamant')).toBe('ADAMANT');
    expect(tiledNature('Timid')).toBe('TIMID');
    expect(tiledNature('')).toBeUndefined();
    expect(tiledNature('grumpy')).toBeUndefined();
  });

  test('overrides: both spellings of shiny and held item; blanks dropped', () => {
    expect(tiledMonOverrides({ species: 'Onix', gender: 'male', nature: 'brave', isShiny: true, item: ' Oran Berry ', ability: '' }))
      .toEqual({ gender: 'MALE', nature: 'BRAVE', isShiny: true, heldItem: 'Oran Berry' });
    expect(tiledMonOverrides({ shiny: false, heldItem: 'potion', forme: 'alola' })).toEqual({ isShiny: false, heldItem: 'potion' });
    expect(tiledMonOverrides({ gender: 'random', item: '' })).toEqual({});
  });
});
