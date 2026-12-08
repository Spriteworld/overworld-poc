import { TYPE_ICON_W, TYPE_ICON_H } from './iconSheets.js';
import {
  measureTypePillWidth, measureTypePillsWidth, drawTypePills, TYPE_PILL_H, TYPE_PILL_GAP,
} from './TypePill.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const CHAR_W = 7; // fake glyph width: a label is 7 px per character
// Icon area (28) + left text pad (6) + right text pad (8).
const PILL_CHROME = 28 + 6 + 8;
const pillWidth = (label) => PILL_CHROME + label.length * CHAR_W;

function makeGraphics() {
  const g = { kind: 'graphics', calls: [] };
  for (const m of ['fillStyle', 'fillRoundedRect']) {
    g[m] = jest.fn((...args) => { g.calls.push([m, ...args]); return g; });
  }
  g.callsTo = (m) => g.calls.filter(c => c[0] === m).map(c => c.slice(1));
  return g;
}

function makeText(x, y, text, style) {
  const t = { kind: 'text', x, y, text, style, width: text.length * CHAR_W + 0.4 };
  t.setPosition = jest.fn((nx, ny) => { t.x = nx; t.y = ny; return t; });
  t.setOrigin   = jest.fn((ox, oy) => { t.origin = [ox, oy]; return t; });
  t.destroy     = jest.fn();
  return t;
}

function makeScene({ textures = [] } = {}) {
  const created = [];
  const track = (o) => { created.push(o); return o; };
  return {
    created,
    add: {
      text:     jest.fn((...a) => track(makeText(...a))),
      graphics: jest.fn(() => track(makeGraphics())),
      image:    jest.fn((x, y, key) => {
        const img = { kind: 'image', x, y, key };
        img.setOrigin = jest.fn(() => img);
        return track(img);
      }),
    },
    textures: { exists: key => textures.includes(key) },
  };
}

function makeMenu(sceneOpts) {
  const scene = makeScene(sceneOpts);
  const registered = [];
  return { scene, reg: jest.fn(o => { registered.push(o); return o; }), registered };
}

// ─── Measuring ────────────────────────────────────────────────────────────────

describe('measureTypePillWidth', () => {
  test('is the icon area and padding plus the uppercase label width, rounded up', () => {
    const scene = makeScene();
    expect(measureTypePillWidth(scene, 'fire')).toBe(pillWidth('FIRE') + 1);
    expect(scene.add.text).toHaveBeenCalledWith(0, 0, 'FIRE', expect.objectContaining({ fontFamily: 'Gen3' }));
  });

  test('destroys the probe text it measured', () => {
    const scene = makeScene();
    measureTypePillWidth(scene, 'water');
    expect(scene.created[0].destroy).toHaveBeenCalled();
  });

  test('longer names give wider pills', () => {
    const scene = makeScene();
    expect(measureTypePillWidth(scene, 'ELECTRIC')).toBeGreaterThan(measureTypePillWidth(scene, 'ICE'));
  });
});

describe('measureTypePillsWidth', () => {
  test('sums the pills with a gap between them', () => {
    const scene = makeScene();
    const one = measureTypePillWidth(scene, 'GRASS');
    const two = measureTypePillWidth(scene, 'POISON');
    expect(measureTypePillsWidth(scene, ['GRASS', 'POISON'])).toBe(one + TYPE_PILL_GAP + two);
  });

  test('a single type has no gap', () => {
    const scene = makeScene();
    expect(measureTypePillsWidth(scene, ['GRASS'])).toBe(measureTypePillWidth(scene, 'GRASS'));
  });

  test('only the first two types count', () => {
    const scene = makeScene();
    expect(measureTypePillsWidth(scene, ['GRASS', 'POISON', 'FIRE']))
      .toBe(measureTypePillsWidth(scene, ['GRASS', 'POISON']));
  });

  test('no types is zero', () => {
    const scene = makeScene();
    expect(measureTypePillsWidth(scene, [])).toBe(0);
    expect(measureTypePillsWidth(scene, null)).toBe(0);
  });
});

// ─── Drawing ──────────────────────────────────────────────────────────────────

describe('drawTypePills', () => {
  test('draws a dark body sized to the label and a lighter icon section rounded only on the left', () => {
    const menu = makeMenu();
    drawTypePills(menu, 10, 20, ['fire']);

    const [body, icoBg] = menu.registered.filter(o => o.kind === 'graphics');
    const w = pillWidth('FIRE') + 1;
    expect(body.callsTo('fillStyle')[0]).toEqual([0x2a2a2a, 1]);
    expect(body.callsTo('fillRoundedRect')[0]).toEqual([10, 20, w, TYPE_PILL_H, 5]);
    expect(icoBg.callsTo('fillStyle')[0]).toEqual([0x454545, 1]);
    expect(icoBg.callsTo('fillRoundedRect')[0]).toEqual([10, 20, 28, TYPE_PILL_H, { tl: 5, bl: 5, tr: 0, br: 0 }]);
  });

  test('places the uppercase label after the icon area, vertically centred', () => {
    const menu = makeMenu();
    drawTypePills(menu, 10, 20, ['fire']);

    const label = menu.registered.find(o => o.kind === 'text');
    expect(label.text).toBe('FIRE');
    expect([label.x, label.y]).toEqual([10 + 28 + 6, 20 + TYPE_PILL_H / 2]);
    expect(label.origin).toEqual([0, 0.5]);
  });

  test('centres the type icon in the icon area when its texture is loaded', () => {
    const menu = makeMenu({ textures: ['type-fire'] });
    drawTypePills(menu, 10, 20, ['FIRE']);

    const icon = menu.registered.find(o => o.kind === 'image');
    expect(icon).toMatchObject({
      key: 'type-fire',
      x: 10 + Math.floor((28 - TYPE_ICON_W) / 2),
      y: 20 + Math.floor((TYPE_PILL_H - TYPE_ICON_H) / 2),
    });
  });

  test('a type without a texture still gets its pill, just no icon', () => {
    const menu = makeMenu();
    drawTypePills(menu, 0, 0, ['???']);
    expect(menu.registered.map(o => o.kind)).toEqual(['graphics', 'graphics', 'text']);
  });

  test('pills are laid out left to right with a gap, at most two', () => {
    const menu = makeMenu();
    drawTypePills(menu, 10, 0, ['grass', 'poison', 'fire']);

    const labels = menu.registered.filter(o => o.kind === 'text');
    expect(labels.map(l => l.text)).toEqual(['GRASS', 'POISON']);
    const secondX = 10 + pillWidth('GRASS') + 1 + TYPE_PILL_GAP;
    expect(labels[1].x).toBe(secondX + 28 + 6);
  });

  test('the drawn row is exactly as wide as measureTypePillsWidth says', () => {
    const menu = makeMenu();
    const types = ['electric', 'psychic'];
    drawTypePills(menu, 0, 0, types);

    const bodies = menu.registered.filter(o => o.kind === 'graphics' && o.callsTo('fillStyle')[0][0] === 0x2a2a2a);
    const [, last] = bodies.map(b => b.callsTo('fillRoundedRect')[0]);
    expect(last[0] + last[2]).toBe(measureTypePillsWidth(makeScene(), types));
  });

  test('no types draws nothing', () => {
    const menu = makeMenu();
    drawTypePills(menu, 0, 0, undefined);
    expect(menu.reg).not.toHaveBeenCalled();
  });
});
