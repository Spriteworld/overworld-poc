import { STATUS_ICON_W, STATUS_ICON_H } from '../common/iconSheets.js';
import {
  slotColors, getActiveStatus, drawStatusBadge, drawMonIndicators,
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
