// The quests' Pokémon filter (src/quests/monFilter.js).
import { matchesMon } from './monFilter.js';

const abra = {
  species: 63, level: 12, nickname: 'ZIP', nature: 'TIMID', gender: 'MALE', ability: 'SYNCHRONIZE',
  item: 'oran_berry', tid: 100, sid: 200, moves: [{ id: 100, pp: 20, ppUps: 0 }],
};
const ctx = {
  playerOt: { tid: 100, sid: 200 },
  isShiny:  (m) => m.nickname === 'SHINY',
  moveName: (id) => ({ 100: 'Teleport' })[id],
};

test('an empty filter matches any Pokémon, and nothing matches a missing one', () => {
  expect(matchesMon(abra)).toBe(true);
  expect(matchesMon(abra, {})).toBe(true);
  expect(matchesMon(null, {})).toBe(false);
});

test.each([
  [{ species: 63 }, true],
  [{ species: [1, 63] }, true],
  [{ species: 64 }, false],
  [{ minLevel: 10 }, true],
  [{ minLevel: 13 }, false],
  [{ maxLevel: 12 }, true],
  [{ maxLevel: 11 }, false],
  [{ nature: 'timid' }, true],
  [{ nature: 'BOLD' }, false],
  [{ gender: 'male' }, true],
  [{ ability: 'synchronize' }, true],
  [{ heldItem: 'oran_berry' }, true],
  [{ heldItem: 'potion' }, false],
  [{ nickname: 'zip' }, true],
  [{ knowsMove: 'TELEPORT' }, true],
  [{ knowsMove: 100 }, true],
  [{ knowsMove: 'Tackle' }, false],
  [{ ownOt: true }, true],
  [{ ownOt: false }, false],
  [{ shiny: false }, true],
  [{ shiny: true }, false],
  [{ species: 63, minLevel: 10, ownOt: true }, true],
  [{ species: 63, minLevel: 20 }, false],
])('%j → %s', (filter, expected) => {
  expect(matchesMon(abra, filter, ctx)).toBe(expected);
});

test('notFainted: no hp is full HP; 0 is fainted', () => {
  expect(matchesMon(abra, { notFainted: true })).toBe(true);
  expect(matchesMon({ ...abra, hp: 5 }, { notFainted: true })).toBe(true);
  expect(matchesMon({ ...abra, hp: 0 }, { notFainted: true })).toBe(false);
});

test('ownOt without a player OT counts as not the player\'s', () => {
  expect(matchesMon(abra, { ownOt: false }, {})).toBe(true);
});
