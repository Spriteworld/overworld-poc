import { ENCOUNTER_METHODS, encounterMethod, byEncounterMethod } from './encounterMethods.js';

describe('encounterMethods', () => {
  test('every rod is FISHING, surfing WATER; grass and cave floors kept apart', () => {
    expect(['old-rod', 'good-rod', 'super-rod'].map(s => encounterMethod(s).label)).toEqual(['FISHING', 'FISHING', 'FISHING']);
    expect(['surf', 'grass', 'cave', 'rock-smash', 'headbutt'].map(s => encounterMethod(s).label))
      .toEqual(['WATER', 'GRASS', 'CAVE', 'ROCK SMASH', 'HEADBUTT']);
  });

  test('a slot no method lists is its own, named after it, and sorts after the known ones', () => {
    expect(encounterMethod('sweet-scent')).toEqual({ key: 'sweet-scent', label: 'SWEET SCENT' });
    const methods = ['sweet-scent', 'super-rod', 'bug-net', 'grass'].map(encounterMethod).sort(byEncounterMethod);
    expect(methods.map(m => m.label)).toEqual(['GRASS', 'FISHING', 'BUG NET', 'SWEET SCENT']);
    expect(ENCOUNTER_METHODS.map(m => m.key)).toEqual(['grass', 'cave', 'water', 'fishing', 'rock-smash', 'headbutt']);
  });
});
