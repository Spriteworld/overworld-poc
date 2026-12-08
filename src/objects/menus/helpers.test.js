jest.mock('@Utilities/monInfo.js', () => {
  const actual = jest.requireActual('@Utilities/monInfo.js');
  return { ...actual, monHp: jest.fn(actual.monHp) };
});

import { EXPERIENCE_TABLES, GROWTH } from '@spriteworld/pokemon-data';
import { monHp } from '@Utilities/monInfo.js';
import { STATUS_ICON_W, STATUS_ICON_H } from '../common/iconSheets.js';
import TypeBadge from '../common/TypeBadge.js';
import {
  slotColors, resolveMonData, drawHpRow, drawExpRow, getActiveStatus,
  drawStatusBadge, drawMonIndicators, drawTypeBadges, drawMiniBall,
} from './helpers.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const GRAPHICS_METHODS = [
  'fillStyle', 'lineStyle', 'fillRoundedRect', 'strokeRoundedRect', 'fillRect', 'fillCircle', 'strokeCircle',
  'beginPath', 'arc', 'closePath', 'fillPath', 'strokePath', 'fillPoints', 'strokePoints', 'lineBetween',
];

/** A Graphics stand-in that records every drawing call as [method, ...args]. */
function makeGraphics() {
  const g = { kind: 'graphics', calls: [] };
  for (const m of GRAPHICS_METHODS) g[m] = jest.fn((...args) => { g.calls.push([m, ...args]); return g; });
  g.callsTo = (m) => g.calls.filter(c => c[0] === m).map(c => c.slice(1));
  return g;
}

function makeText(x, y, text, style) {
  const t = { kind: 'text', x, y, text, style };
  t.setOrigin = jest.fn((ox, oy) => { t.origin = [ox, oy]; return t; });
  return t;
}

function makeImage(x, y, key, frame) {
  const img = { kind: 'image', x, y, key, frame };
  img.setOrigin = jest.fn(() => img);
  img.setScale  = jest.fn(s => { img.scale = s; return img; });
  return img;
}

/** A menu `{ scene, reg }` whose scene records the objects it creates and `reg` collects registrations. */
function makeMenu({ textures = [] } = {}) {
  const created = [];
  const track = (o) => { created.push(o); return o; };
  const scene = {
    add: {
      text:     jest.fn((...a) => track(makeText(...a))),
      graphics: jest.fn(() => track(makeGraphics())),
      image:    jest.fn((...a) => track(makeImage(...a))),
      existing: jest.fn(o => o),
    },
    textures: { exists: jest.fn(key => textures.includes(key)) },
  };
  const registered = [];
  return { scene, reg: jest.fn(o => { registered.push(o); return o; }), registered, created };
}

const texts    = (menu) => menu.registered.filter(o => o.kind === 'text');
const graphics = (menu) => menu.registered.filter(o => o.kind === 'graphics');

afterEach(() => jest.clearAllMocks());

// ─── slotColors ───────────────────────────────────────────────────────────────

describe('slotColors', () => {
  test.each([
    ['selected', { bg: 0xfff5cc, border: 0xffcc00, lw: 3 }],
    ['cursor',   { bg: 0xdce8f0, border: 0x3399ff, lw: 3 }],
    ['target',   { bg: 0xd4f0d4, border: 0x44aa44, lw: 3 }],
  ])('%s state has its own colours and a thick border', (state, expected) => {
    expect(slotColors(state)).toEqual(expected);
  });

  test('any other state is the plain slot with a thin dark border', () => {
    expect(slotColors(undefined)).toEqual({ bg: 0xdce8f0, border: 0x181818, lw: 2 });
    expect(slotColors('whatever')).toEqual(slotColors(undefined));
  });
});

// ─── resolveMonData ───────────────────────────────────────────────────────────

describe('resolveMonData', () => {
  const dexWith = (entries) => ({
    getPokemonById: jest.fn((id) => {
      if (!(id in entries)) throw new Error(`no species ${id}`);
      return entries[id];
    }),
  });

  test('returns the dex entry, its types and the mon\'s HP', () => {
    const entry = { name: 'BULBASAUR', types: ['GRASS', 'POISON'] };
    monHp.mockReturnValueOnce({ current: 17, max: 31 });

    expect(resolveMonData(dexWith({ 1: entry }), { species: 1, level: 10 }))
      .toEqual({ entry, maxHp: 31, currentHp: 17, types: ['GRASS', 'POISON'] });
  });

  test('an unknown species gives no entry and no types', () => {
    const data = resolveMonData(dexWith({}), { species: 9999, level: 5 });
    expect(data.entry).toBeNull();
    expect(data.types).toEqual([]);
  });

  test('when HP cannot be worked out it falls back to 0 / level × 3 + 10', () => {
    monHp.mockImplementationOnce(() => { throw new Error('bad mon'); });
    const data = resolveMonData(dexWith({}), { species: 1, level: 20 });
    expect(data).toMatchObject({ currentHp: 0, maxHp: 70 });
  });
});

// ─── drawHpRow ────────────────────────────────────────────────────────────────

describe('drawHpRow', () => {
  const draw = (ratio, { cur = 10, max = 20, x = 100, y = 50, width = 200 } = {}) => {
    const menu = makeMenu();
    drawHpRow(menu, x, y, width, cur, max, ratio);
    const [track] = graphics(menu);
    return { menu, track, fills: track.callsTo('fillStyle').map(c => c[0]), rects: track.callsTo('fillRoundedRect') };
  };

  test('draws the HP label, a grey track and the "current/max" numbers right-aligned', () => {
    const { menu, rects } = draw(0.5, { cur: 12, max: 34 });
    const [label, nums] = texts(menu);

    expect(label.text).toBe('HP');
    expect(label.origin).toEqual([0, 0.5]);
    expect(nums.text).toBe('12/34');
    expect(nums.x).toBe(300);
    expect(nums.origin).toEqual([1, 0.5]);
    // Bar starts after the 20 px label + 2 px gap and leaves 52 px for the numbers.
    expect(rects[0]).toEqual([122, 56, 126, 8, 3]);
  });

  test.each([
    [1,    'green',  0x48c050],
    [0.51, 'green',  0x48c050],
    [0.5,  'yellow', 0xf0c040],
    [0.26, 'yellow', 0xf0c040],
    [0.25, 'red',    0xe04040],
    [0,    'red',    0xe04040],
  ])('ratio %p fills %s', (ratio, _name, colour) => {
    expect(draw(ratio).fills).toEqual([0xaaaaaa, colour]);
  });

  test('the fill is proportional to the ratio but never narrower than 2 px', () => {
    expect(draw(0.5).rects[1][2]).toBe(63);
    expect(draw(0).rects[1][2]).toBe(2);
  });
});

// ─── drawExpRow ───────────────────────────────────────────────────────────────

describe('drawExpRow', () => {
  const MF = EXPERIENCE_TABLES[GROWTH.MEDIUM_FAST];
  // Bar: x + 24 px label + 2 px gap, the rest of the width.
  const BAR_X = 26;
  const BAR_W = 100 - 26;

  const draw = (mon, entry) => {
    const menu = makeMenu();
    drawExpRow(menu, 0, 0, 100, mon, entry);
    const [track] = graphics(menu);
    return { menu, rects: track.callsTo('fillRoundedRect') };
  };
  const fillWidth = (r) => (r.rects[1] ? r.rects[1][2] : 0);

  test('labels the row EXP and draws the full-width track', () => {
    const r = draw({ level: 10, exp: MF[9] });
    expect(texts(r.menu)[0].text).toBe('EXP');
    expect(r.rects[0]).toEqual([BAR_X, 3, BAR_W, 5, 2]);
  });

  test('fills by progress from this level\'s floor to the next level', () => {
    const half = MF[9] + (MF[10] - MF[9]) / 2;
    expect(fillWidth(draw({ level: 10, exp: half }))).toBeCloseTo(BAR_W / 2);
  });

  test('uses the species\' growth rate', () => {
    const FAST = EXPERIENCE_TABLES[GROWTH.FAST];
    const quarter = FAST[9] + (FAST[10] - FAST[9]) / 4;
    expect(fillWidth(draw({ level: 10, exp: quarter }, { growth: GROWTH.FAST }))).toBeCloseTo(BAR_W / 4);
  });

  test('an unknown growth rate falls back to medium fast', () => {
    const half = MF[9] + (MF[10] - MF[9]) / 2;
    expect(fillWidth(draw({ level: 10, exp: half }, { growth: 'NOPE' }))).toBeCloseTo(BAR_W / 2);
  });

  test('no exp, or exp at/below the level floor, draws no fill', () => {
    expect(draw({ level: 10 }).rects).toHaveLength(1);
    expect(draw({ level: 10, exp: MF[9] }).rects).toHaveLength(1);
    expect(draw({ level: 10, exp: 5 }).rects).toHaveLength(1);
  });

  test('exp past the next level caps the bar at full', () => {
    expect(fillWidth(draw({ level: 10, exp: MF[20] }))).toBe(BAR_W);
  });

  test('a mon at the level cap shows a full bar', () => {
    expect(fillWidth(draw({ level: 100, exp: 0 }))).toBe(BAR_W);
  });

  test('a tiny amount of progress still shows at least 2 px', () => {
    expect(fillWidth(draw({ level: 50, exp: MF[49] + 1 }))).toBe(2);
  });
});

// ─── getActiveStatus ──────────────────────────────────────────────────────────

describe('getActiveStatus', () => {
  test('no mon or no status is null', () => {
    expect(getActiveStatus(null)).toBeNull();
    expect(getActiveStatus({})).toBeNull();
    expect(getActiveStatus({ status: null })).toBeNull();
    expect(getActiveStatus({ status: '' })).toBeNull();
  });

  test('a status string is returned as is', () => {
    expect(getActiveStatus({ status: 'PARALYZED' })).toBe('PARALYZED');
  });

  test('an old counter map gives the first key with a positive count', () => {
    expect(getActiveStatus({ status: { SLEEP: 0, BURNED: 2, POISONED: 1 } })).toBe('BURNED');
    expect(getActiveStatus({ status: { SLEEP: 0, BURNED: 0 } })).toBeNull();
  });
});

// ─── drawStatusBadge ──────────────────────────────────────────────────────────

describe('drawStatusBadge', () => {
  test('draws the status icon vertically centred on cy and returns its width', () => {
    const menu = makeMenu();
    expect(drawStatusBadge(menu, 10, 40, 'BURNED')).toBe(STATUS_ICON_W);

    const [icon] = menu.registered;
    expect(icon).toMatchObject({ kind: 'image', key: 'statuses', frame: 2, x: 10, y: Math.round(40 - STATUS_ICON_H / 2) });
  });

  test('an unknown status draws nothing and returns 0', () => {
    const menu = makeMenu();
    expect(drawStatusBadge(menu, 10, 40, 'CONFUSED')).toBe(0);
    expect(menu.registered).toEqual([]);
  });
});

// ─── drawMonIndicators ────────────────────────────────────────────────────────

describe('drawMonIndicators', () => {
  const STAR_W = 6 * 2 + 4;

  test('a plain mon draws nothing and takes no width', () => {
    const menu = makeMenu();
    expect(drawMonIndicators(menu, 0, 10, { species: 1 })).toBe(0);
    expect(menu.registered).toEqual([]);
  });

  test('a shiny mon gets a gold star', () => {
    const menu = makeMenu();
    expect(drawMonIndicators(menu, 0, 10, { species: 1, shiny: true })).toBe(STAR_W);

    const [star] = graphics(menu);
    expect(star.callsTo('fillStyle')[0]).toEqual([0xf0c020, 1]);
    const [points] = star.callsTo('fillPoints')[0];
    expect(points).toHaveLength(10);
    // First point is the top tip, straight above the centre (6, 10).
    expect(points[0].x).toBeCloseTo(6);
    expect(points[0].y).toBeCloseTo(4);
  });

  test('an infected mon gets the PKRS icon after the star', () => {
    const menu = makeMenu();
    const w = drawMonIndicators(menu, 0, 10, { species: 1, shiny: true, pokerus: { strain: 1, days: 3 } });

    expect(w).toBe(STAR_W + STATUS_ICON_W + 4);
    const icon = menu.registered.find(o => o.kind === 'image');
    expect(icon).toMatchObject({ key: 'statuses', frame: 6, x: STAR_W });
  });

  test('a cured mon gets the smiley mark instead of the icon', () => {
    const menu = makeMenu();
    expect(drawMonIndicators(menu, 20, 10, { species: 1, pokerus: { strain: 1, days: 0 } })).toBe(14);

    const [mark] = graphics(menu);
    expect(mark.callsTo('fillCircle')[0]).toEqual([25, 10, 5]);
    expect(menu.registered.some(o => o.kind === 'image')).toBe(false);
  });
});

// ─── drawTypeBadges ───────────────────────────────────────────────────────────

describe('drawTypeBadges', () => {
  test('registers one badge per type, at most two', () => {
    const menu = makeMenu({ textures: ['type-grass', 'type-poison', 'type-fire'] });
    drawTypeBadges(menu, 10, 20, ['GRASS', 'POISON', 'FIRE']);

    expect(menu.registered).toHaveLength(2);
    expect(menu.registered.every(b => b instanceof TypeBadge)).toBe(true);
    expect(menu.scene.add.image.mock.calls.map(c => c[2])).toEqual(['type-grass', 'type-poison']);
    expect(menu.scene.add.existing).toHaveBeenCalledTimes(2);
  });

  test('no types draws nothing', () => {
    const menu = makeMenu();
    drawTypeBadges(menu, 0, 0, null);
    drawTypeBadges(menu, 0, 0, []);
    expect(menu.reg).not.toHaveBeenCalled();
  });

  test('the circle option draws a white disc behind each icon', () => {
    const menu = makeMenu({ textures: ['type-water'] });
    drawTypeBadges(menu, 0, 0, ['WATER'], { circle: true });
    const [bg] = menu.created.filter(o => o.kind === 'graphics');
    expect(bg.callsTo('fillStyle')[0]).toEqual([0xffffff, 1]);
  });
});

// ─── drawMiniBall ─────────────────────────────────────────────────────────────

describe('drawMiniBall', () => {
  test('draws a red top half, a white bottom half, an outline and a centre button', () => {
    const { scene } = makeMenu();
    const g = drawMiniBall(scene, 30, 40, 6);

    expect(g.callsTo('fillStyle').map(c => c[0])).toEqual([0xee1111, 0xffffff, 0xffffff]);
    expect(g.callsTo('arc')).toEqual([
      [30, 40, 6, Math.PI, 0, false],
      [30, 40, 6, 0, Math.PI, false],
    ]);
    expect(g.callsTo('strokeCircle')).toEqual([[30, 40, 6], [30, 40, 2]]);
    expect(g.callsTo('lineBetween')).toEqual([[24, 40, 36, 40]]);
  });
});
