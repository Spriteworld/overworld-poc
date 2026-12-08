import { fovZoom, maxFovZoom, gbaFovZoom, snapScroll, installPixelSnap, FOV_MIN, FOV_MAX, FOV_DEFAULT } from './fovZoom.js';

const T = 32;

describe('fovZoom', () => {
  test('max FOV keeps the original breakpoint zoom', () => {
    for (const [w, h] of [[1920, 1024], [2560, 1440], [1366, 768], [1024, 768], [800, 600], [500, 900]]) {
      expect(fovZoom(w, h, FOV_MAX, T)).toBe(maxFovZoom(w, T));
    }
    expect(maxFovZoom(1920, T)).toBe(2);
  });

  test('min FOV shows the GBA 15x10 tiles', () => {
    const z = fovZoom(1920, 1024, FOV_MIN, T);
    expect(z).toBeCloseTo(gbaFovZoom(1920, 1024, T), 1);
    // at least 15x10 tiles visible, and not much more on the tighter axis
    expect(1920 / (z * T)).toBeGreaterThanOrEqual(15 - 0.05);
    expect(1024 / (z * T)).toBeGreaterThanOrEqual(10 - 0.05);
    expect(Math.min(1920 / (z * T) / 15, 1024 / (z * T) / 10)).toBeLessThan(1.05);
  });

  test('zoom rises steadily from max to min FOV', () => {
    let prev = 0;
    for (let f = FOV_MAX; f >= FOV_MIN; f--) {
      const z = fovZoom(1920, 1024, f, T);
      expect(z).toBeGreaterThanOrEqual(prev);
      prev = z;
    }
  });

  test('tile size stays a whole number of screen pixels', () => {
    for (let f = FOV_MIN; f <= FOV_MAX; f++) {
      const z = fovZoom(1600, 900, f, T);
      expect(Number.isInteger(z * T)).toBe(true);
    }
  });

  test('never zooms out past the widest view, missing values mean the default', () => {
    expect(fovZoom(300, 200, FOV_MIN, T)).toBeGreaterThanOrEqual(maxFovZoom(300, T));
    expect(fovZoom(1920, 1024, undefined, T)).toBe(fovZoom(1920, 1024, FOV_DEFAULT, T));
    expect(fovZoom(1920, 1024, null, T)).toBe(fovZoom(1920, 1024, FOV_DEFAULT, T));
    expect(fovZoom(1920, 1024, 99, T)).toBe(maxFovZoom(1920, T));
  });
});

describe('pixel snap', () => {
  // screen x of world x, as Phaser's camera matrix computes it
  const screenX = (wx, scroll, zoom, origin) => Math.floor(origin + 0.5) + zoom * (wx - scroll - origin);

  test('tile corners land on whole screen pixels at fractional zoom', () => {
    const zoom = 85 / 32; // 2.65625, an FOV step on 1366x768
    for (const origin of [683, 683.5, 512]) {
      for (const scroll of [0, 1, 17, 123.4, 999]) {
        const s = snapScroll(scroll, zoom, origin);
        expect(Math.abs(s - scroll) * zoom).toBeLessThanOrEqual(0.5 + 1e-9);
        for (const wx of [0, 32, 64, 3200]) {
          const x = screenX(wx, s, zoom, origin);
          expect(Math.abs(x - Math.round(x))).toBeLessThan(1e-6);
        }
      }
    }
  });

  test('no change at whole zoom with whole scroll and origin', () => {
    expect(snapScroll(123, 2, 960)).toBe(123);
  });

  test('installPixelSnap snaps after preRender, keeps bounds, uninstalls', () => {
    const cam = {
      scrollX: 0, scrollY: 0, zoomX: 85 / 32, zoomY: 85 / 32,
      width: 1366, height: 768, originX: 0.5, originY: 0.5,
      useBounds: true,
      clampX: (v) => Math.max(0, v), clampY: (v) => Math.max(0, v),
      preRender() { this.scrollX = Math.floor(this.target); this.scrollY = 0; },
    };
    const orig = cam.preRender;
    const off = installPixelSnap(cam);
    cam.target = 100;
    cam.preRender();
    expect(Number.isInteger((cam.scrollX + 683) * cam.zoomX)).toBe(true);
    expect(cam.scrollY).toBeGreaterThanOrEqual(0); // never snapped past the bound
    expect(Number.isInteger((cam.scrollY + 384) * cam.zoomY)).toBe(true);
    off();
    expect(cam.preRender).toBe(orig);
  });
});
