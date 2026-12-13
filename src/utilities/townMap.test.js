import kanto from '@Worlds/kanto/townmap/kanto.json';
import {
  townMapFor, squareOfCell, zoneAtCell, locateOutdoor, landmarkFor, locatePlayer, labelAt,
} from './townMap.js';
import { townMapView } from './townMapScreen.js';

const zone = name => kanto.zones.find(z => z.name === name);
const centreOf = z => ({ x: Math.floor(z.cell[2] / 2), y: Math.floor(z.cell[3] / 2) });
const has = (z, sq) => z.squares.some(([x, y]) => x === sq.x && y === sq.y);

describe('townMapFor', () => {
  const maps = [{ data: kanto, image: 'kanto.png' }, { data: { ...kanto, scenePrefix: 'Johto', zones: [] } }];

  test('picks the map whose scene prefix starts the key', () => {
    expect(townMapFor(maps, 'KantoPalletTown').image).toBe('kanto.png');
    expect(townMapFor(maps, 'KantoWorld').image).toBe('kanto.png');
    expect(townMapFor(maps, 'JohtoNewBarkTown').data.scenePrefix).toBe('Johto');
  });

  test('is null for a scene no map covers', () => {
    expect(townMapFor(maps, 'Test')).toBeNull();
    expect(townMapFor(maps, undefined)).toBeNull();
  });
});

describe('locateOutdoor', () => {
  test('puts a town tile on one of the town\'s squares', () => {
    const pallet = zone('PalletTown');
    const at = locateOutdoor(kanto, { map: 'KantoPalletTown', ...centreOf(pallet) });
    expect(has(pallet, at)).toBe(true);
    expect(at.label).toBe('Pallet Town');
  });

  test('puts both ends of a long route on different squares of it', () => {
    const r = zone('Route1');
    const top = locateOutdoor(kanto, { map: 'KantoRoute1', x: 5, y: 0 });
    const bottom = locateOutdoor(kanto, { map: 'KantoRoute1', x: 5, y: r.cell[3] - 1 });
    expect(has(r, top) && has(r, bottom)).toBe(true);
    expect(bottom.y).toBeGreaterThan(top.y);
  });

  test('places a merged-map tile through the scene\'s master cell', () => {
    const cerulean = zone('CeruleanCity');
    const masterTileOf = (map, x, y) => (map === 'KantoWorld' ? { x: x + 100, y: y + 100 } : null);
    const c = centreOf(cerulean);
    const at = locateOutdoor(kanto, { map: 'KantoWorld', x: cerulean.cell[0] + c.x - 100,
      y: cerulean.cell[1] + c.y - 100 }, masterTileOf);
    expect(at.zone.name).toBe('CeruleanCity');
    expect(has(cerulean, at)).toBe(true);
  });

  test('is null off the map', () => {
    expect(locateOutdoor(kanto, { map: 'KantoHeroHouseF1', x: 2, y: 2 })).toBeNull();
  });
});

describe('zoneAtCell / squareOfCell', () => {
  test('finds the zone under a master cell', () => {
    const v = zone('VermilionCity');
    expect(zoneAtCell(kanto, v.cell[0] + 1, v.cell[1] + 1).name).toBe('VermilionCity');
    expect(zoneAtCell(kanto, -9999, -9999)).toBeNull();
  });

  test('divides by tiles per square from the origin', () => {
    const tps = kanto.tilesPerSquare;
    expect(squareOfCell(kanto, kanto.origin[0], kanto.origin[1])).toEqual({ x: 0, y: 0 });
    expect(squareOfCell(kanto, kanto.origin[0] + tps * 3, kanto.origin[1] + tps - 1)).toEqual({ x: 3, y: 0 });
  });
});

describe('landmarkFor', () => {
  test('matches every floor of a cave by its name', () => {
    expect(landmarkFor(kanto, 'KantoMtMoonBF2').name).toBe('MtMoon');
    expect(landmarkFor(kanto, 'KantoSSAnneBF1Room3').name).toBe('SSAnne');
  });

  test('picks the entrance of a two-ended cave nearest where the player came in', () => {
    const digletts = kanto.landmarks.filter(lm => lm.name === 'DiglettsCave');
    expect(digletts).toHaveLength(2);
    for (const lm of digletts) {
      expect(landmarkFor(kanto, 'KantoDiglettsCaveBF1', { x: lm.x + 1, y: lm.y })).toBe(lm);
    }
  });

  test('is null for a building', () => {
    expect(landmarkFor(kanto, 'KantoHeroHouseF1')).toBeNull();
  });
});

describe('locatePlayer', () => {
  test('uses where the player was last outdoors when in a building', () => {
    const at = locatePlayer(kanto, { map: 'KantoHeroHouseF1', x: 3, y: 3 },
      { map: 'KantoPalletTown', ...centreOf(zone('PalletTown')) });
    expect(at.label).toBe('Pallet Town');
  });

  test('uses the landmark\'s marker in a cave', () => {
    const at = locatePlayer(kanto, { map: 'KantoMtMoonF1', x: 3, y: 3 }, { map: 'KantoRoute4', x: 0, y: 0 });
    const moon = kanto.landmarks.find(lm => lm.name === 'MtMoon');
    expect(at).toMatchObject({ x: moon.x, y: moon.y, label: moon.label });
  });

  test('is null with nothing to go on', () => {
    expect(locatePlayer(kanto, { map: 'KantoHeroHouseF1', x: 3, y: 3 }, null)).toBeNull();
  });
});

describe('labelAt', () => {
  test('names a town\'s square and a landmark\'s', () => {
    const [x, y] = zone('PewterCity').squares[0];
    expect(labelAt(kanto, x, y).name).toBe('Pewter City');
    const moon = kanto.landmarks.find(lm => lm.name === 'MtMoon');
    expect(labelAt(kanto, moon.x, moon.y).poi).toBe(moon.label);
  });

  test('is blank where the map draws nothing', () => {
    expect(labelAt(kanto, 0, 0)).toEqual({ name: '', poi: '' });
  });
});

describe('townMapView', () => {
  const maps = [{ data: kanto, image: 'kanto.png' }];

  test('finds the map from the last outdoor map when the scene has none', () => {
    const view = townMapView(maps, { map: 'SomeHouse', x: 1, y: 1 },
      { map: 'KantoPalletTown', ...centreOf(zone('PalletTown')) });
    expect(view.townMap.image).toBe('kanto.png');
    expect(view.player.label).toBe('Pallet Town');
  });

  test('is null where no map covers the player', () => {
    expect(townMapView(maps, { map: 'Test', x: 1, y: 1 }, null)).toBeNull();
  });
});
