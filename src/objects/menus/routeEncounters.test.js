import { routeEncounters } from './routeEncounters.js';

const mon = species => ({ propertytype: 'encounter-pokemon', type: 'class', value: { species, rarity: 1 } });
const table = (name, slots) => ({
  propertytype: 'encounterTable', type: 'class',
  value: { name, ...Object.fromEntries(Object.entries(slots).map(([s, sp]) => [s, sp.map(mon)])) },
});
const settings = (...tables) => [{ name: 'map-settings', type: 'class', value: { 'encounter-table': tables } }];

const IDS = { pidgey: 16, rattata: 19, tentacool: 72, magikarp: 129, geodude: 74 };
const speciesId = s => IDS[s] ?? null;

const ROUTE = {
  tilewidth: 32, tileheight: 32,
  properties: settings(table('NORTH', { grass: ['pidgey', 'rattata'], surf: ['tentacool'] }), table('SOUTH', { 'old-rod': ['magikarp', 'tentacool'] })),
  layers: [],
};

describe('routeEncounters', () => {
  test("every species of the map's tables by how it is met, with seen / caught", () => {
    const groups = routeEncounters(ROUTE, { x: 0, y: 0 }, { 16: { seen: true, caught: true }, 72: { seen: true } }, speciesId);
    expect(groups).toEqual([
      { key: 'grass', label: 'GRASS', cells: [
        { species: 'pidgey', id: 16, seen: true, caught: true },
        { species: 'rattata', id: 19, seen: false, caught: false },
      ] },
      { key: 'water', label: 'WATER', cells: [{ species: 'tentacool', id: 72, seen: true, caught: false }] },
      { key: 'fishing', label: 'FISHING', cells: [
        { species: 'magikarp', id: 129, seen: false, caught: false },
        { species: 'tentacool', id: 72, seen: true, caught: false },
      ] },
    ]);
  });

  test('every rod fishes into one FISHING group; a slot no group knows gets its own, last', () => {
    const map = { properties: settings(table('A', { 'super-rod': ['tentacool'], 'sweet-scent': ['pidgey'], 'old-rod': ['magikarp', 'tentacool'] })), layers: [] };
    expect(routeEncounters(map, null, {}, speciesId).map(g => [g.label, g.cells.map(c => c.species)])).toEqual([
      ['FISHING', ['tentacool', 'magikarp']],
      ['SWEET SCENT', ['pidgey']],
    ]);
  });

  test("a location object under the player brings its own tables instead of the map's", () => {
    const merged = {
      ...ROUTE,
      layers: [{ name: 'maps', type: 'objectgroup', objects: [
        { type: 'location', x: 0, y: 0, width: 320, height: 320, properties: settings(table('CAVE', { 'rock-smash': ['geodude'] })) },
      ] }],
    };
    expect(routeEncounters(merged, { x: 2, y: 2 }, {}, speciesId).map(g => [g.label, g.cells.map(c => c.species)])).toEqual([['ROCK SMASH', ['geodude']]]);
    expect(routeEncounters(merged, { x: 20, y: 2 }, {}, speciesId).flatMap(g => g.cells.map(c => c.species))).toContain('pidgey');
  });

  test('none on a map without tables; a species the world lacks has no id', () => {
    expect(routeEncounters({ properties: [], layers: [] }, null, {}, speciesId)).toEqual([]);
    expect(routeEncounters(null, null, {}, speciesId)).toEqual([]);
    const odd = { properties: settings(table('X', { grass: ['missingno'] })), layers: [] };
    expect(routeEncounters(odd, null, {}, speciesId)).toEqual([{ key: 'grass', label: 'GRASS', cells: [{ species: 'missingno', id: null, seen: false, caught: false }] }]);
  });
});
