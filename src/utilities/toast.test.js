// battle widgets: a Window with 4 px of padding each side and text 6 px a character, both recording what is done to
// them; centreTextOn records the line it was asked for.
jest.mock('@spriteworld/battle', () => {
  const chain = (o) => {
    o.setOrigin = jest.fn((x, y) => { o.origin = [x, y]; return o; });
    o.setX      = jest.fn(x => { o.x = x; return o; });
    o.destroy   = jest.fn(() => { o.destroyed = true; });
    return o;
  };
  class Window {
    constructor(scene, x, y, w, h, opts) {
      chain(this);
      Object.assign(this, { x, y, opts });
      this.resize(w, h);
    }

    resize(w, h) {
      this.windowWidth = w;
      this.windowHeight = h;
      this.inner = { x: 4, y: 4, width: w - 8, height: h - 8 };
      return this;
    }
  }
  return {
    Window,
    addText: jest.fn((scene, x, y, str, theme, style, opts) =>
      chain({ x, y, str, theme, style, opts, displayWidth: String(str).length * 6 })),
    centreTextOn: jest.fn((text, centreY) => { text.centreY = centreY; return text; }),
  };
});
jest.mock('./windowTheme.js', () => ({ currentWindowTheme: jest.fn(() => ({ key: 'test-theme' })) }));
jest.mock('../store/index.js', () => ({ __esModule: true, default: { state: { game: {} } } }));

import { addText } from '@spriteworld/battle';
import { currentWindowTheme } from './windowTheme.js';
import store from '../store/index.js';
import { KIT_SCALE } from '../objects/menus/kit.js';
import { toast } from './toast.js';

// ─── Factories ────────────────────────────────────────────────────────────────

/** A container stand-in that records its children, scale, depth and alpha. */
function makeContainer(x, y, children) {
  const c = { x, y, children, alpha: 1, destroyed: false };
  c.setScale        = jest.fn(s => { c.scale = s; return c; });
  c.setDepth        = jest.fn(d => { c.depth = d; return c; });
  c.setScrollFactor = jest.fn(f => { c.scrollFactor = f; return c; });
  c.setAlpha        = jest.fn(a => { c.alpha = a; return c; });
  c.destroy         = jest.fn(() => { c.destroyed = true; });
  return c;
}

/** A scene whose containers, tweens and timers are recorded so the test can finish them by hand. */
function makeScene() {
  const containers = [];
  const tweens = [];
  const timers = [];
  const scene = {
    add: {
      container: jest.fn((...a) => {
        const c = makeContainer(...a);
        containers.push(c);
        return c;
      }),
    },
    tweens: {
      add: jest.fn((cfg) => {
        const tw = { cfg, stop: jest.fn(), complete: () => cfg.onComplete?.() };
        tweens.push(tw);
        return tw;
      }),
    },
    time: {
      delayedCall: jest.fn((delay, cb) => {
        const tm = { delay, fire: cb, remove: jest.fn() };
        timers.push(tm);
        return tm;
      }),
    },
  };
  return { scene, containers, tweens, timers };
}

function setup(x = 40, y = 30) {
  const made = makeScene();
  return { t: toast(made.scene, x, y), ...made };
}

beforeEach(() => {
  store.state.game = {};
  jest.clearAllMocks();
});

// ─── Construction ─────────────────────────────────────────────────────────────

describe('toast()', () => {
  test('draws nothing until there is a message', () => {
    const { containers } = setup();
    expect(containers).toHaveLength(0);
  });
});

// ─── showMessage: the window ──────────────────────────────────────────────────

describe('showMessage window', () => {
  test('a window of the current theme, sized to the text, with it centred on the line', () => {
    const { t, containers } = setup(40, 30);
    t.showMessage('Saved!');

    const [box, label] = containers[0].children;
    expect(box.opts.theme).toEqual({ key: 'test-theme' });
    expect(box.windowWidth).toBe(4 + 6 * 6 + 4);
    expect(box.windowHeight).toBe(28);
    expect(label).toMatchObject({ str: 'Saved!', style: 'window', theme: { key: 'test-theme' }, x: 4 });
    expect(label.opts.size).toBe(12);
    expect(label.centreY).toBe(14);
  });

  test('top-left at the toast\'s corner, above everything, fixed to the screen', () => {
    const { t, containers } = setup(40, 30);
    t.showMessage('Hi');
    expect(containers[0]).toMatchObject({ x: 40, y: 30, depth: Number.MAX_SAFE_INTEGER, scrollFactor: 0 });
  });

  test('scaled as the other windows are: the kit scale times the UI scale', () => {
    const { t, containers } = setup();
    t.showMessage('one');
    expect(containers[0].scale).toBe(KIT_SCALE);

    store.state.game.uiScale = 1.5;
    t.showMessage('two');
    expect(containers[1].scale).toBe(KIT_SCALE * 1.5);
  });

  test('takes the theme for each message (Options → Window Theme)', () => {
    const { t, containers } = setup();
    currentWindowTheme.mockReturnValueOnce({ key: 'dark' });
    t.showMessage('Pallet Town');
    expect(containers[0].children[0].opts.theme).toEqual({ key: 'dark' });
    expect(addText.mock.calls[0][4]).toEqual({ key: 'dark' });
  });

  test('a new message replaces the window showing', () => {
    const { t, containers } = setup();
    t.showMessage('one');
    t.showMessage('three');
    expect(containers[0].destroyed).toBe(true);
    expect(containers[1].destroyed).toBe(false);
    expect(containers[1].children[0].windowWidth).toBe(4 + 5 * 6 + 4);
  });
});

// ─── showMessage: animation ───────────────────────────────────────────────────

describe('showMessage animation', () => {
  test('fades in over 450 ms, holds 1.5 s, then fades out over 450 ms and is gone', () => {
    const { t, containers, tweens, timers } = setup();
    t.showMessage('Hello');
    const box = containers[0];

    expect(box.alpha).toBe(0);
    expect(tweens).toHaveLength(1);
    expect(tweens[0].cfg).toMatchObject({ targets: box, alpha: 1, duration: 450 });
    expect(timers).toHaveLength(0);

    tweens[0].complete();
    expect(timers[0].delay).toBe(1500);

    timers[0].fire();
    expect(tweens[1].cfg).toMatchObject({ targets: box, alpha: 0, duration: 450 });

    tweens[1].complete();
    expect(box.destroyed).toBe(true);
    expect(t._tween).toBeNull();
  });

  test('a new message while fading in stops the running tween', () => {
    const { t, tweens } = setup();
    t.showMessage('first');
    t.showMessage('second');
    expect(tweens[0].stop).toHaveBeenCalled();
    expect(tweens).toHaveLength(2);
  });

  test('a new message during the hold cancels the pending fade-out', () => {
    const { t, tweens, timers } = setup();
    t.showMessage('first');
    tweens[0].complete();
    t.showMessage('second');
    expect(timers[0].remove).toHaveBeenCalled();
  });

  test('a new message while fading out stops the fade-out, and the old fade can\'t remove the new window', () => {
    const { t, containers, tweens, timers } = setup();
    t.showMessage('first');
    tweens[0].complete();
    timers[0].fire();
    t.showMessage('second');
    expect(tweens[1].stop).toHaveBeenCalled();
    expect(containers[1].destroyed).toBe(false);
  });
});

// ─── hide ─────────────────────────────────────────────────────────────────────

describe('hide', () => {
  test('takes the message away at once and stops its fades', () => {
    const { t, containers, tweens, timers } = setup();
    t.showMessage('first');
    tweens[0].complete();
    t.hide();
    expect(containers[0].destroyed).toBe(true);
    expect(timers[0].remove).toHaveBeenCalled();
    expect(t._box).toBeNull();
  });

  test('does nothing with no message showing', () => {
    const { t } = setup();
    expect(() => t.hide()).not.toThrow();
  });
});
