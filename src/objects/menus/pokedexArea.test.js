import { areaMarks, encounterIndex, speciesAreas, placeLabel, placeOfScene, townMapBounds } from './pokedexArea.js';

const mon = species => ({ propertytype: 'encounter-pokemon', type: 'class', value: { species, rarity: 1 } });
/** A Tiled map JSON whose map-settings declare `tables` ({ name: { slot: [species] } }). */
function map(tables) {
  const list = Object.entries(tables).map(([name, slots]) => ({
    propertytype: 'encounterTable', type: 'class',
    value: { name, ...Object.fromEntries(Object.entries(slots).map(([s, sp]) => [s, sp.map(mon)])) },
  }));
  return { properties: [{ name: 'map-settings', type: 'class', value: { 'encounter-table': list } }], layers: [] };
}

/** Route 1's line on the Town Map: down its two squares, then on to its border with the zone below. */
const ROUTE1_LINE = [[10, 20, 10, 21], [10, 21, 10, 21.5]];

const TOWN_MAP = {
  data: {
    scenePrefix: 'Kanto',
    grid: [60, 40],
    zones: [
      { name: 'Route1', label: 'Route 1', kind: 'route', scene: 'KantoRoute1', squares: [[10, 20], [10, 21]], line: ROUTE1_LINE },
      { name: 'Route21', label: 'Route 21', scene: 'KantoRoute21', squares: [[10, 30]] },
      { name: 'Route3', label: 'Route 3', scene: 'KantoRoute3', squares: [[12, 20]] },
    ],
    landmarks: [
      { name: 'DiglettsCave', label: 'Digletts Cave', scene: 'KantoDiglettsCaveNorthEntrance', x: 20, y: 11 },
      { name: 'CeruleanCave', label: 'Cerulean Cave', scene: 'KantoCeruleanCaveF1', x: 35, y: 8 },
      { name: 'DiglettsCave', label: 'Digletts Cave', scene: 'KantoDiglettsCaveSouthEntrance', x: 39, y: 21 },
      { name: 'PokemonMansion', label: 'Pokemon Mansion', scene: 'KantoPokemonMansionF1', x: 20, y: 33 },
    ],
  },
};

const MAPS = {
  KantoRoute1: map({ ROUTE_1: { grass: ['pidgey', 'rattata'] } }),
  KantoRoute21: map({
    ROUTE_21_NORTH: { grass: ['pidgey'], surf: ['tentacool'], 'old-rod': ['magikarp'] },
    ROUTE_21_SOUTH: { 'super-rod': ['tentacool'] },
  }),
  KantoRoute3: map({ ROUTE_3: { 'old-rod': ['magikarp'] } }),
  KantoCeruleanCaveF1: map({ CERULEAN_CAVE_1F: { cave: ['golbat'], surf: ['psyduck'], 'rock-smash': ['geodude'] } }),
  KantoCeruleanCaveF2: map({ CERULEAN_CAVE_2F: { cave: ['golbat'] } }),
  KantoCeruleanCaveBF1: map({ CERULEAN_CAVE_B1F: { cave: ['golbat'], 'good-rod': ['psyduck', 'magikarp'] } }),
  KantoDiglettsCaveBF1: map({ DIGLETTS_CAVE_B1F: { cave: ['diglett'] } }),
  KantoPokemonTowerF3: map({ POKEMON_TOWER_3F: { cave: ['gastly'] } }),
  KantoPokemonTowerF4: map({ POKEMON_TOWER_4F: { cave: ['gastly'], headbutt: ['gastly'] } }),
  KantoPalletTown: { properties: [], layers: [] },
};

describe('encounterIndex', () => {
  test('each species → the scenes it is met on, with their tables and how it is met', () => {
    const index = encounterIndex(MAPS);
    const pidgey = index.get('pidgey');
    const labels = at => [...at.methods.values()].map(m => m.label);
    expect([...pidgey.keys()]).toEqual(['KantoRoute1', 'KantoRoute21']);
    expect(labels(pidgey.get('KantoRoute21'))).toEqual(['GRASS']);
    // Every rod is FISHING.
    expect(labels(index.get('tentacool').get('KantoRoute21'))).toEqual(['WATER', 'FISHING']);
    expect([...index.get('tentacool').get('KantoRoute21').tables].sort()).toEqual(['ROUTE_21_NORTH', 'ROUTE_21_SOUTH']);
  });
});

describe('speciesAreas', () => {
  const index = encounterIndex(MAPS);
  const areas = species => speciesAreas(index, species, [TOWN_MAP]);

  test('a route by its Town Map zone, with its squares and line', () => {
    expect(areas('rattata')).toEqual([
      { label: 'ROUTE 1', floor: null, name: 'ROUTE 1', methods: ['GRASS'], kind: 'zone', squares: [[10, 20], [10, 21]], line: ROUTE1_LINE, townMap: TOWN_MAP },
    ]);
  });

  test('towns and routes by name, numbers in order, then landmarks; methods of one place combined', () => {
    const rows = species => areas(species).map(a => [a.name, a.methods.join(', ')]);
    expect(rows('pidgey')).toEqual([['ROUTE 1', 'GRASS'], ['ROUTE 21', 'GRASS']]);
    expect(rows('magikarp')).toEqual([['ROUTE 3', 'FISHING'], ['ROUTE 21', 'FISHING'], ['CERULEAN CAVE B1F', 'FISHING']]);
    expect(rows('tentacool')).toEqual([['ROUTE 21', 'WATER, FISHING']]);
    expect(rows('geodude')).toEqual([['CERULEAN CAVE 1F', 'ROCK SMASH']]);
  });

  test("a cave's floors are its landmark's, a row each in floor order, each with its own methods", () => {
    expect(areas('golbat')).toEqual(['1F', '2F', 'B1F'].map(floor => expect.objectContaining({
      label: 'CERULEAN CAVE', floor, name: `CERULEAN CAVE ${floor}`, methods: ['CAVE'], kind: 'landmark', squares: [[35, 8]],
    })));
    expect(areas('psyduck').map(a => [a.name, a.methods])).toEqual([['CERULEAN CAVE 1F', ['WATER']], ['CERULEAN CAVE B1F', ['FISHING']]]);
  });

  test('no floor for a place with wild Pokémon on one floor only; a landmark with two entrances marks both', () => {
    expect(areas('diglett')).toEqual([expect.objectContaining({
      name: 'DIGLETTS CAVE', methods: ['CAVE'], floor: null, squares: [[20, 11], [39, 21]],
    })]);
  });

  test('a place the Town Map does not draw goes by its table name, without squares, a row a floor', () => {
    expect(areas('gastly')).toEqual([
      { label: 'POKéMON TOWER', floor: '3F', name: 'POKéMON TOWER 3F', methods: ['CAVE'], kind: 'name', squares: [], line: [], townMap: null },
      { label: 'POKéMON TOWER', floor: '4F', name: 'POKéMON TOWER 4F', methods: ['CAVE', 'HEADBUTT'], kind: 'name', squares: [], line: [], townMap: null },
    ]);
  });

  test('nothing for a species met nowhere; case is ignored', () => {
    expect(areas('mew')).toEqual([]);
    expect(areas('PIDGEY')).toHaveLength(2);
    expect(speciesAreas(index, null, [TOWN_MAP])).toEqual([]);
  });
});

describe('placeLabel', () => {
  test('capitals, spaces for underscores, POKéMON spelt as the games do', () => {
    expect(placeLabel('Pokemon Mansion')).toBe('POKéMON MANSION');
    expect(placeLabel('SAFARI_ZONE')).toBe('SAFARI ZONE');
  });
});

describe('areaMarks', () => {
  const bounds = { x: 0, y: 0, width: 4, height: 4 };

  test("a route's line, 3/4 of a square wide, running on into the next zone to the border", () => {
    expect(areaMarks([{ kind: 'zone', squares: [], line: ROUTE1_LINE }], { x: 9, y: 19, width: 4, height: 4 }))
      .toEqual([{ x: 10.125, y: 20.125, w: 0.75, h: 1.875 }]);
  });

  test('a corner is filled, and shapes come out as rectangles that never overlap', () => {
    expect(areaMarks([{ kind: 'zone', squares: [], line: [[0, 0, 1, 0], [1, 0, 1, 1]] }], bounds)).toEqual([
      { x: 0.125, y: 0.125, w: 1.75, h: 0.75 },
      { x: 1.125, y: 0.875, w: 0.75, h: 1 },
    ]);
    const marks = areaMarks([
      { kind: 'zone', squares: [[1, 1], [2, 1]], line: [] },
      { kind: 'landmark', squares: [[2, 2]] },
    ], bounds);
    const area = marks.reduce((sum, q) => sum + q.w * q.h, 0);
    expect(area).toBe(2 + 1.5 * 1.5 - 0.25 * 1.25); // the landmark's top edge lies under the town's block
  });

  test("a town's block (or a route without a line) by its squares; a landmark a quarter bigger each side; inside the bounds", () => {
    expect(areaMarks([{ kind: 'zone', squares: [[1, 1], [2, 1]], line: [] }], bounds)).toEqual([{ x: 1, y: 1, w: 2, h: 1 }]);
    expect(areaMarks([{ kind: 'landmark', squares: [[2, 2]] }], bounds)).toEqual([{ x: 1.75, y: 1.75, w: 1.5, h: 1.5 }]);
    expect(areaMarks([{ kind: 'landmark', squares: [[0, 3]] }], bounds)).toEqual([{ x: 0, y: 2.75, w: 1.25, h: 1.25 }]);
  });
});

describe('townMapBounds', () => {
  test('the squares zones and landmarks cover, padded and kept on the grid', () => {
    expect(townMapBounds(TOWN_MAP.data)).toEqual({ x: 9, y: 7, width: 32, height: 28 });
    expect(townMapBounds({ grid: [10, 8], zones: [{ squares: [[0, 0]] }], landmarks: [] }, 2)).toEqual({ x: 0, y: 0, width: 3, height: 3 });
    expect(townMapBounds({ grid: [10, 8] })).toEqual({ x: 0, y: 0, width: 10, height: 8 });
  });
});

describe('placeOfScene', () => {
  test('a town or route is its zone, on its Town Map', () => {
    expect(placeOfScene('KantoRoute1', [TOWN_MAP])).toMatchObject({
      key: 'zone:Route1', label: 'ROUTE 1', kind: 'zone', squares: [[10, 20], [10, 21]], townMap: TOWN_MAP,
    });
  });

  test('a building or cave floor is its landmark; else only a name from the scene key', () => {
    expect(placeOfScene('KantoPokemonMansionF1', [TOWN_MAP])).toMatchObject({ kind: 'landmark', label: 'POKéMON MANSION', squares: [[20, 33]] });
    expect(placeOfScene('ElsewhereSafariWarden', [TOWN_MAP])).toMatchObject({ kind: 'name', label: 'ELSEWHERE SAFARI WARDEN', townMap: null });
  });
});
