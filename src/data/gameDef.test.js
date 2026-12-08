// gameDef.js helpers. Each world checks its own definition against them (worlds/<world>/gameDef.test.js).
import { battleFeatures, playerSprites, playerGender, setGameDef, getGameDef, startPcItems } from './gameDef.js';

describe('battleFeatures', () => {
  test('passes the def\'s battleFeatures through', () => {
    expect(battleFeatures({ battleFeatures: { physicalSpecialSplit: true } })).toEqual({ physicalSpecialSplit: true });
  });

  test('setGameDef merges battleFeatures key by key and moves a legacy catchingGivesExp into catchExp', () => {
    setGameDef({ battleFeatures: { useModernCritMultiplier: true } });
    expect(getGameDef().battleFeatures).toMatchObject({ useModernCritMultiplier: true });
    setGameDef({ catchingGivesExp: true, battleFeatures: { useModernCritMultiplier: true } });
    expect(getGameDef().battleFeatures).toEqual(expect.objectContaining({ useModernCritMultiplier: true, catchExp: true }));
    setGameDef({ catchingGivesExp: true });
    expect(getGameDef().battleFeatures.catchExp).toBe(true);
    expect(getGameDef()).not.toHaveProperty('catchingGivesExp');
    setGameDef({ catchingGivesExp: true, battleFeatures: { catchExp: false } });
    expect(getGameDef().battleFeatures.catchExp).toBe(false);
    setGameDef({});
  });
});

describe('playerSprites / playerGender', () => {
  const def = { playerSprites: { red: { label: 'Red', gender: 'male' }, leaf: { label: 'Leaf', gender: 'female' } } };

  test('returns the def\'s playerSprites, or {} when unset', () => {
    expect(playerSprites(def)).toBe(def.playerSprites);
    expect(playerSprites({})).toEqual({});
  });

  test('reads gender from the def, defaulting unknown sprites to male', () => {
    expect(playerGender('leaf', def)).toBe('female');
    expect(playerGender('red', def)).toBe('male');
    expect(playerGender('ethan', def)).toBe('male');
    expect(playerGender('leaf', {})).toBe('male');
  });
});

describe('startPcItems', () => {
  test('defaults qty to 1, floors it to at least 1, and drops entries without an id', () => {
    expect(startPcItems({ startPcItems: [{ id: 'potion' }, { id: 'antidote', qty: 0 }, { qty: 3 }, null] }))
      .toEqual([{ id: 'potion', qty: 1 }, { id: 'antidote', qty: 1 }]);
    expect(startPcItems({})).toEqual([]);
  });

});
