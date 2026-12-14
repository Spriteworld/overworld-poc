import { questMarks } from './questMarks.js';

const TOWN_MAP = {
  data: {
    scenePrefix: 'Kanto',
    grid: [30, 20],
    zones: [
      { name: 'PalletTown', label: 'Pallet Town', kind: 'town', scene: 'KantoPalletTown', squares: [[4, 12]] },
      { name: 'ViridianCity', label: 'Viridian City', kind: 'town', scene: 'KantoViridianCity', squares: [[4, 8]] },
    ],
    landmarks: [{ name: 'ProfLab', label: 'Prof Lab', scene: 'KantoProfLab', x: 4, y: 12 }],
  },
};

const quest = (giver, receiver, stages = [{ text: 'go' }]) => ({ id: 'q', giver, receiver, stages });

describe('questMarks', () => {
  test('the giver and the receiver, each with their place and a mark', () => {
    const { people, marks } = questMarks(quest(
      { name: 'Clerk', scene: 'KantoViridianCity' }, { name: 'PROF. OAK', scene: 'KantoPalletTown' }), 0, [TOWN_MAP]);
    expect(people.map(p => [p.role, p.name, p.place.label])).toEqual([
      ['giver', 'Clerk', 'VIRIDIAN CITY'], ['receiver', 'PROF. OAK', 'PALLET TOWN'],
    ]);
    expect(marks.map(m => [m.roles, m.place.squares])).toEqual([[['giver'], [[4, 8]]], [['receiver'], [[4, 12]]]]);
  });

  test('giver and receiver in one place share a mark', () => {
    const { marks } = questMarks(quest({ name: 'A', scene: 'KantoPalletTown' }, { name: 'B', scene: 'KantoPalletTown' }), 0, [TOWN_MAP]);
    expect(marks).toHaveLength(1);
    expect(marks[0].roles).toEqual(['giver', 'receiver']);
  });

  test("a stage's own receiver wins; a place off the Town Map is named but not marked; nobody named is left out", () => {
    const q = quest(null, { name: 'Far', scene: 'Elsewhere' },
      [{ text: 'one' }, { text: 'two', receiver: { name: 'Lab', scene: 'KantoProfLab' } }]);
    expect(questMarks(q, 0, [TOWN_MAP])).toEqual({
      people: [{ role: 'receiver', name: 'Far', place: expect.objectContaining({ kind: 'name', townMap: null }) }],
      marks: [],
    });
    const second = questMarks(q, 1, [TOWN_MAP]);
    expect(second.people[0].place).toMatchObject({ kind: 'landmark', label: 'PROF LAB' });
    expect(second.marks).toHaveLength(1);
  });
});
