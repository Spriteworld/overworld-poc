import { parseEncounterTables, mapEncounterTables } from './encounterTables.js';

/** An `encounter-table` fragment as Tiled stores it (class wrappers). */
function tableFragment(name, slots) {
  const wrap = list => list.map(e => ({ propertytype: 'encounter-pokemon', type: 'class', value: e }));
  const value = { name };
  for (const [slot, list] of Object.entries(slots)) value[slot] = wrap(list);
  return [{ propertytype: 'encounterTable', type: 'class', value }];
}

const PIDGEY = { species: 'Pidgey', rarity: 1, 'level-range-min': 2, 'level-range-max': 4 };
const TENTACOOL = { species: 'Tentacool', rarity: 1 };

describe('parseEncounterTables', () => {
  test('null or empty input gives null', () => {
    expect(parseEncounterTables(null)).toBeNull();
    expect(parseEncounterTables([])).toBeNull();
    expect(parseEncounterTables([[{ value: { grass: [] } }]])).toBeNull();
  });

  test('unwraps class wrappers into named tables of slots', () => {
    expect(parseEncounterTables([tableFragment('route1', { grass: [PIDGEY], surf: [TENTACOOL] })])).toEqual({
      route1: { name: 'route1', slots: { grass: [PIDGEY], surf: [TENTACOOL] } },
    });
  });

  test('accepts plain objects and merges tables of the same name', () => {
    const t = parseEncounterTables([[{ name: 'r', grass: [PIDGEY] }], [{ name: 'r', surf: [TENTACOOL] }]]);
    expect(Object.keys(t.r.slots)).toEqual(['grass', 'surf']);
  });

  test('drops entries without a species and empty slots', () => {
    const t = parseEncounterTables([[{ name: 'r', grass: [{ rarity: 5 }, PIDGEY], surf: [], night: [{ rarity: 1 }] }]]);
    expect(t.r.slots).toEqual({ grass: [PIDGEY] });
  });
});

describe('mapEncounterTables', () => {
  const settings = table => ({ name: 'map-settings', type: 'class', value: { can_bike: true, 'encounter-table': table } });

  test("reads the map's own map-settings and its location objects'", () => {
    const json = {
      properties: [settings(tableFragment('ROUTE_1', { grass: [PIDGEY] }))],
      layers: [
        { name: 'maps', type: 'objectgroup', objects: [
          { type: 'location', properties: [settings(tableFragment('ROUTE_21', { surf: [TENTACOOL] }))] },
          { type: 'other', properties: [settings(tableFragment('IGNORED', { surf: [TENTACOOL] }))] },
        ] },
      ],
    };
    expect(Object.keys(mapEncounterTables(json))).toEqual(['ROUTE_1', 'ROUTE_21']);
  });

  test('null for a map without tables', () => {
    expect(mapEncounterTables({ properties: [{ name: 'map-settings', value: { can_bike: true } }], layers: [] })).toBeNull();
    expect(mapEncounterTables(null)).toBeNull();
  });
});
