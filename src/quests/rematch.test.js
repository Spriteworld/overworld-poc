// Trainer rematch helpers.
import { defeatedFlag, trainerBeaten, trainerArmed, rematchTeam } from './rematch.js';

const team = (...species) => ({ propertytype: 'rematch-team', type: 'class', value: { pokemon: species.map(s => ({ value: { species: s, level: 10 } })) } });

test('a trainer is beaten once its flag is set, until armed for a rematch', () => {
  const flags = { [defeatedFlag('rick')]: true };
  expect(defeatedFlag('rick')).toBe('trainer_defeated_rick');
  expect(trainerBeaten(flags, {}, 'rick')).toBe(true);
  expect(trainerBeaten(flags, { rick: { armed: true, wins: 0 } }, 'rick')).toBe(false);
  expect(trainerBeaten({}, {}, 'rick')).toBe(false);
  expect(trainerArmed({ rick: { armed: true } }, 'rick')).toBe(true);
  expect(trainerArmed(undefined, 'rick')).toBe(false);
});

test('the rematch team follows the wins, the last one repeating', () => {
  const teams = [team('caterpie'), team('metapod', 'weedle')];
  expect(rematchTeam(teams, 0).map(p => p.value.species)).toEqual(['caterpie']);
  expect(rematchTeam(teams, 1)).toHaveLength(2);
  expect(rematchTeam(teams, 5)).toHaveLength(2);
});

test('no rematch teams (or only empty ones): null, so the first team is used', () => {
  expect(rematchTeam(undefined, 0)).toBeNull();
  expect(rematchTeam([{ value: {} }, { value: { pokemon: [] } }], 0)).toBeNull();
});
