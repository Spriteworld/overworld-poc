// Quest objectives (src/quests/objectives.js): pure checks over a root-state-shaped object.
import { registerItemDefs } from '../data/itemDefs.js';
import fixture from '../testing/itemDefsFixture.js';
import { evaluateObjective, isAutoObjective, requirementMet, stageProgress, objectiveLabel, monContext } from './objectives.js';

beforeAll(() => registerItemDefs(fixture));

const emptyBag = () => ({ items: [], medicine: [], pokeballs: [], tms: [], berries: [], keyItems: [] });

function makeState(over = {}) {
  const bag = emptyBag();
  bag.pokeballs.push({ id: 'poke_ball', quantity: 3 });
  bag.keyItems.push({ id: 'test_parcel', quantity: 1 });
  return {
    game:    { gameFlags: { visited_pallet: true, trainer_defeated_rick: true, story_step: 2 }, money: 1500, trainerId: 7, secretId: 9 },
    bag,
    party:   { list: [{ species: 25, level: 8, tid: 7, sid: 9, moves: [] }] },
    pokedex: { entries: { 1: { seen: true, caught: true }, 4: { seen: true, caught: false }, 25: { seen: true, caught: true } } },
    quests:  { trainers: { gary: { armed: false, wins: 2 } } },
    ...over,
  };
}

const ev = (obj, state = makeState()) => evaluateObjective(obj, state);

describe('evaluateObjective', () => {
  test('items: deliver / have_item count the bag; a key item counts once', () => {
    expect(ev({ kind: 'deliver', item: 'test_parcel' })).toEqual({ done: true, progress: 1, goal: 1 });
    expect(ev({ kind: 'deliver', item: 'Parcel' }).done).toBe(true); // alias
    expect(ev({ kind: 'have_item', item: 'poke_ball', qty: 5 })).toEqual({ done: false, progress: 3, goal: 5 });
    expect(ev({ kind: 'have_item', item: 'poke_ball', qty: 2 })).toEqual({ done: true, progress: 2, goal: 2 });
    expect(ev({ kind: 'have_item', item: 'nothing_like_this' }).done).toBe(false);
    expect(ev({ kind: 'use_item_at', item: 'test_parcel' }).done).toBe(true);
    expect(ev({ kind: 'trade_item', give: { item: 'poke_ball', qty: 3 }, get: { item: 'potion' } }).done).toBe(true);
  });

  test('Pokémon: show / trade look through the party with the filter', () => {
    expect(ev({ kind: 'show_pokemon', filter: { species: 25 } }).done).toBe(true);
    expect(ev({ kind: 'show_pokemon', filter: { species: 25, minLevel: 10 } }).done).toBe(false);
    expect(ev({ kind: 'trade_pokemon', want: { species: 25, ownOt: true } }).done).toBe(true);
  });

  test('defeat_trainer: the defeat flag, or rematch wins', () => {
    expect(ev({ kind: 'defeat_trainer', trainer: 'rick' }).done).toBe(true);
    expect(ev({ kind: 'defeat_trainer', trainer: 'bob' }).done).toBe(false);
    expect(ev({ kind: 'defeat_trainer', trainer: 'gary', rematch: 3 })).toEqual({ done: false, progress: 2, goal: 3 });
    expect(ev({ kind: 'defeat_trainer', trainer: 'gary', rematch: 2 }).done).toBe(true);
  });

  test('catch / see: named species, or a count of any', () => {
    expect(ev({ kind: 'catch', species: [1, 4] })).toEqual({ done: false, progress: 1, goal: 2 });
    expect(ev({ kind: 'see', species: [1, 4] })).toEqual({ done: true, progress: 2, goal: 2 });
    expect(ev({ kind: 'catch', count: 2 })).toEqual({ done: true, progress: 2, goal: 2 });
    expect(ev({ kind: 'see', count: 5 })).toEqual({ done: false, progress: 3, goal: 5 });
    expect(ev({ kind: 'catch', species: 4, count: 1 }).done).toBe(false);
  });

  test('visit / flag / money', () => {
    expect(ev({ kind: 'visit', flag: 'visited_pallet' }).done).toBe(true);
    expect(ev({ kind: 'visit', flag: 'visited_viridian' }).done).toBe(false);
    expect(ev({ kind: 'flag', flag: 'story_step', value: 2 }).done).toBe(true);
    expect(ev({ kind: 'flag', flag: 'visited_pallet' }).done).toBe(true);
    expect(ev({ kind: 'flag', flag: 'visited_pallet', value: false }).done).toBe(false);
    expect(ev({ kind: 'money', amount: 1000 })).toEqual({ done: true, progress: 1000, goal: 1000 });
    expect(ev({ kind: 'money', amount: 3000 })).toEqual({ done: false, progress: 1500, goal: 3000 });
  });

  test('win_battle and unknown kinds are never met by themselves', () => {
    expect(ev({ kind: 'win_battle' }).done).toBe(false);
    expect(ev({ kind: 'whatever' }).done).toBe(false);
    expect(ev(null).done).toBe(false);
  });

  test('copes with a state missing parts', () => {
    expect(evaluateObjective({ kind: 'have_item', item: 'poke_ball' }, {}).done).toBe(false);
    expect(evaluateObjective({ kind: 'catch', count: 1 }, {}).done).toBe(false);
  });
});

test('auto kinds are the ones play completes', () => {
  expect(isAutoObjective({ kind: 'catch' })).toBe(true);
  expect(isAutoObjective({ kind: 'deliver' })).toBe(false);
  expect(isAutoObjective({ kind: 'nope' })).toBe(false);
});

test('requirementMet: no requirement is met; otherwise the objective decides', () => {
  const state = makeState();
  expect(requirementMet({}, state)).toBe(true);
  expect(requirementMet({ requires: { kind: 'flag', flag: 'visited_pallet' } }, state)).toBe(true);
  expect(requirementMet({ requires: { kind: 'flag', flag: 'has_boulderbadge' } }, state)).toBe(false);
});

test('stageProgress: every objective, and ready only when all are met', () => {
  const quest = { stages: [
    { objectives: [{ kind: 'money', amount: 100 }, { kind: 'deliver', item: 'test_parcel' }] },
    { objectives: [{ kind: 'money', amount: 9999 }] },
    { text: 'no objectives' },
  ] };
  const state = makeState();
  const s0 = stageProgress(quest, 0, state);
  expect(s0.ready).toBe(true);
  expect(s0.objectives.map(o => [o.obj.kind, o.auto, o.done])).toEqual([['money', true, true], ['deliver', false, true]]);
  expect(stageProgress(quest, 1, state).ready).toBe(false);
  expect(stageProgress(quest, 2, state)).toEqual({ objectives: [], ready: true });
});

test('monContext gives the player OT', () => {
  expect(monContext(makeState(), { x: 1 })).toEqual({ playerOt: { tid: 7, sid: 9 }, x: 1 });
});

test('objectiveLabel: the objective\'s own text, else one from its kind', () => {
  expect(objectiveLabel({ kind: 'deliver', item: 'test_parcel', text: 'Hand it over' })).toBe('Hand it over');
  expect(objectiveLabel({ kind: 'deliver', item: 'test_parcel', to: 'PROF. OAK' })).toBe('Bring TEST PARCEL to PROF. OAK');
  expect(objectiveLabel({ kind: 'have_item', item: 'poke_ball', qty: 5 })).toBe('Get 5 POKé BALL');
  expect(objectiveLabel({ kind: 'catch', species: [1, 4] }, id => ({ 1: 'BULBASAUR', 4: 'CHARMANDER' })[id])).toBe('Catch BULBASAUR, CHARMANDER');
  expect(objectiveLabel({ kind: 'see', count: 10 })).toBe('See 10 POKéMON');
  expect(objectiveLabel({ kind: 'money', amount: 12000 })).toBe('Have $12,000');
  expect(objectiveLabel({ kind: 'defeat_trainer', rematch: 2 })).toBe('Win a rematch ×2');
});
