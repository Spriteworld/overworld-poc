// The shared phaser mock has no Display namespace: give the module a GeometryMask that records its source graphics.
jest.mock('phaser', () => {
  class GeometryMask {
    constructor(scene, graphics) { this.scene = scene; this.geometry = graphics; }
  }
  const Phaser = { Display: { Masks: { GeometryMask } } };
  return { __esModule: true, default: Phaser };
});

import Phaser from 'phaser';
import { TYPE_ICON_W, TYPE_ICON_H, CATEGORY_ICON_W, CATEGORY_ICON_H } from './iconSheets.js';
import { drawTypeCategoryPill, TYPE_CAT_PILL_W, TYPE_CAT_PILL_H } from './TypeCategoryPill.js';

// ─── Factories ────────────────────────────────────────────────────────────────

/** A recording Graphics stand-in with `once('destroy')` support, as masks and icons need. */
function makeGraphics(opts = {}) {
  const g = { kind: 'graphics', calls: [], opts, destroyed: false, _once: {} };
  for (const m of ['fillStyle', 'lineStyle', 'fillRoundedRect', 'fillPoints', 'lineBetween']) {
    g[m] = jest.fn((...args) => { g.calls.push([m, ...args]); return g; });
  }
  g.callsTo = (m) => g.calls.filter(c => c[0] === m).map(c => c.slice(1));
  g.setMask = jest.fn(mask => { g.mask = mask; return g; });
  g.once    = jest.fn((ev, fn) => { g._once[ev] = fn; return g; });
  g.destroy = jest.fn(() => { g.destroyed = true; g._once.destroy?.(); });
  return g;
}

function makeImage(x, y, key) {
  const img = makeGraphics();
  Object.assign(img, { kind: 'image', x, y, key });
  img.setOrigin = jest.fn(() => img);
  return img;
}

function makeMenu({ textures = [] } = {}) {
  const made = [];
  const scene = {
    add: {
      graphics: jest.fn(() => makeGraphics()),
      image:    jest.fn((...a) => makeImage(...a)),
    },
    make: { graphics: jest.fn((opts) => { const g = makeGraphics(opts); made.push(g); return g; }) },
    textures: { exists: key => textures.includes(key) },
  };
  const registered = [];
  return { scene, made, reg: jest.fn(o => { registered.push(o); return o; }), registered };
}

const ALL_TEXTURES = { textures: ['menu-type-fire', 'menu-category-special'] };
const X = 100;
const Y = 50;
const W = TYPE_CAT_PILL_W;
const H = TYPE_CAT_PILL_H;
// The diagonal runs from 75% across the top to 25% across the bottom.
const D_TOP = { x: X + W * 0.75, y: Y };
const D_BOT = { x: X + W * 0.25, y: Y + H };

function drawPill(type = 'fire', category = 'special', opts = ALL_TEXTURES) {
  const menu = makeMenu(opts);
  drawTypeCategoryPill(menu, X, Y, type, category);
  const graphics = menu.registered.filter(o => o.kind === 'graphics');
  const icons    = menu.registered.filter(o => o.kind === 'image');
  return { menu, body: graphics[0], light: graphics[1], line: graphics[2], icons };
}

// ─── Shape ────────────────────────────────────────────────────────────────────

describe('drawTypeCategoryPill shape', () => {
  test('draws a dark rounded body over the whole pill', () => {
    const { body } = drawPill();
    expect(body.callsTo('fillStyle')[0]).toEqual([0x2a2a2a, 1]);
    expect(body.callsTo('fillRoundedRect')[0]).toEqual([X, Y, W, H, 5]);
  });

  test('fills the left trapezoid lighter and clips it to the rounded pill', () => {
    const { light } = drawPill();
    expect(light.callsTo('fillStyle')[0]).toEqual([0x454545, 1]);
    expect(light.callsTo('fillPoints')[0]).toEqual([
      [{ x: X, y: Y }, D_TOP, D_BOT, { x: X, y: Y + H }],
      true,
    ]);

    expect(light.mask).toBeInstanceOf(Phaser.Display.Masks.GeometryMask);
    expect(light.mask.geometry.callsTo('fillRoundedRect')[0]).toEqual([X, Y, W, H, 5]);
  });

  test('draws the diagonal divider on top', () => {
    const { menu, line } = drawPill();
    expect(menu.registered[menu.registered.length - 1]).toBe(line);
    expect(line.callsTo('lineBetween')[0]).toEqual([D_TOP.x, D_TOP.y, D_BOT.x, D_BOT.y]);
  });

  test('mask graphics are made off the display list', () => {
    const { menu } = drawPill();
    expect(menu.made.length).toBe(3);
    expect(menu.made.every(g => g.opts.add === false)).toBe(true);
  });
});

// ─── Icons ────────────────────────────────────────────────────────────────────

describe('drawTypeCategoryPill icons', () => {
  test('places the type icon in the left part, masked to the left trapezoid', () => {
    const { icons } = drawPill();
    const [typeIcon] = icons;

    expect(typeIcon).toMatchObject({
      key: 'menu-type-fire',
      x: X + Math.round(W * 0.27 - TYPE_ICON_W / 2),
      y: Y + Math.round(H * 0.42 - TYPE_ICON_H / 2),
    });
    expect(typeIcon.mask.geometry.callsTo('fillPoints')[0][0]).toEqual([{ x: X, y: Y }, D_TOP, D_BOT, { x: X, y: Y + H }]);
  });

  test('places the category icon in the right part, masked to the right trapezoid', () => {
    const { icons } = drawPill();
    const catIcon = icons[1];

    expect(catIcon).toMatchObject({
      key: 'menu-category-special',
      x: X + Math.round(W * 0.73 - CATEGORY_ICON_W / 2),
      y: Y + Math.round(H * 0.58 - CATEGORY_ICON_H / 2),
    });
    expect(catIcon.mask.geometry.callsTo('fillPoints')[0][0]).toEqual([D_TOP, { x: X + W, y: Y }, { x: X + W, y: Y + H }, D_BOT]);
  });

  test('icon keys are case-insensitive', () => {
    const { icons } = drawPill('FIRE', 'SPECIAL');
    expect(icons.map(i => i.key)).toEqual(['menu-type-fire', 'menu-category-special']);
  });

  test('no type / category, or a missing texture, leaves that side empty', () => {
    expect(drawPill(null, null).icons).toEqual([]);
    expect(drawPill('fire', null).icons.map(i => i.key)).toEqual(['menu-type-fire']);
    expect(drawPill('water', 'special').icons.map(i => i.key)).toEqual(['menu-category-special']);
  });

  test('destroying an icon or the light overlay also destroys its mask graphics', () => {
    const { menu, light, icons } = drawPill();
    for (const o of [light, ...icons]) o.destroy();
    expect(menu.made.every(g => g.destroyed)).toBe(true);
  });
});
