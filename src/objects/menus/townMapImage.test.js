jest.mock('phaser', () => {
  class Graphics {
    fillStyle() { return this; }
    fillRect(...r) { this.rect = r; return this; }
  }
  class Image {
    constructor(scene, x, y, key) { Object.assign(this, { scene, x, y, key }); }
    setOrigin() { return this; }
    setVisible(v) { this.visible = v; return this; }
    setScale(s) { this.scale = s; return this; }
    setTexture(key, frame) { Object.assign(this, { key, frame }); return this; }
    setCrop() { throw new Error('the map is drawn from a frame of its bounds, not a crop'); }
  }
  return { __esModule: true, default: { GameObjects: { Graphics, Image } } };
});

import { drawTownMap } from './townMapImage.js';

// Squares 3..6 across and 2..4 down are used; with a square of padding the bounds are 2..7 by 1..5.
const DATA = {
  region: 'Kanto', squareSize: 16, grid: [10, 8],
  zones: [{ squares: [[3, 2], [6, 4]] }],
};

function scene() {
  const frames = new Map();
  return {
    frames,
    textures: {
      exists: () => true,
      get: () => ({ has: n => frames.has(n), add: (n, src, ...r) => frames.set(n, r) }),
    },
  };
}

describe('drawTownMap', () => {
  test('draws a frame of just the bounds at a whole-pixel corner, so roundPixels moves nothing', () => {
    const sc = scene();
    const added = [];
    const out = drawTownMap(sc, o => (added.push(o), o), () => true, { data: DATA },
      { x: 10.4, y: 20.3, width: 101, height: 47 }, { frameColor: 0 });
    expect(out.b).toEqual({ x: 2, y: 1, width: 6, height: 5 });
    expect(Number.isInteger(out.x) && Number.isInteger(out.y)).toBe(true);
    const img = added.find(o => o.key === 'townmap-kanto');
    expect([img.x, img.y]).toEqual([out.x, out.y]);
    expect(img.frame).toBe('area-2,1,6,5');
    expect(sc.frames.get('area-2,1,6,5')).toEqual([32, 16, 96, 80]);
    expect(img.scale).toBeCloseTo(out.s / 16);
    expect(img.visible).toBe(true);
  });

  test('the bounds frame is made once per texture', () => {
    const sc = scene();
    const tm = { data: DATA };
    const area = { x: 0, y: 0, width: 60, height: 50 };
    drawTownMap(sc, o => o, () => true, tm, area, { frameColor: 0 });
    drawTownMap(sc, o => o, () => true, tm, area, { frameColor: 0 });
    expect(sc.frames.size).toBe(1);
  });
});
