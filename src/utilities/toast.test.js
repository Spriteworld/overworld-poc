jest.mock('../store/index.js', () => ({ __esModule: true, default: { state: { game: {} } } }));

import store from '../store/index.js';
import { toast } from './toast.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const CHAR_W = 10; // fake glyph width at scale 1
const LINE_H = 24; // fake line height at scale 1

function makeGraphics() {
  const g = { kind: 'graphics', calls: [], alpha: 1 };
  for (const m of ['clear', 'fillStyle', 'lineStyle', 'fillRoundedRect', 'strokeRoundedRect']) {
    g[m] = jest.fn((...args) => { g.calls.push([m, ...args]); return g; });
  }
  g.callsTo  = (m) => g.calls.filter(c => c[0] === m).map(c => c.slice(1));
  g.setDepth = jest.fn(d => { g.depth = d; return g; });
  g.setAlpha = jest.fn(a => { g.alpha = a; return g; });
  return g;
}

/** A Text stand-in whose display size follows its text and scale, as Phaser's does. */
function makeText(x, y, text, style) {
  const t = { kind: 'text', x, y, text, style, scale: 1, alpha: 1 };
  Object.defineProperty(t, 'displayWidth',  { get: () => t.text.length * CHAR_W * t.scale });
  Object.defineProperty(t, 'displayHeight', { get: () => LINE_H * t.scale });
  t.setText     = jest.fn(s => { t.text = s; return t; });
  t.setScale    = jest.fn(s => { t.scale = s; return t; });
  t.setPosition = jest.fn((nx, ny) => { t.x = nx; t.y = ny; return t; });
  t.setDepth    = jest.fn(d => { t.depth = d; return t; });
  t.setAlpha    = jest.fn(a => { t.alpha = a; return t; });
  return t;
}

/** A scene whose tweens and timers are recorded so the test can finish them by hand. */
function makeScene() {
  const tweens = [];
  const timers = [];
  const scene = {
    add: { graphics: jest.fn(() => makeGraphics()), text: jest.fn((...a) => makeText(...a)) },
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
  return { scene, tweens, timers };
}

function setup(x = 40, y = 30) {
  const { scene, tweens, timers } = makeScene();
  const t = toast(scene, x, y);
  return { t, scene, tweens, timers, bg: t._bg, text: t._text };
}

beforeEach(() => { store.state.game = {}; });

// ─── Construction ─────────────────────────────────────────────────────────────

describe('toast()', () => {
  test('creates a hidden background and text above everything else', () => {
    const { bg, text } = setup();
    expect(bg.alpha).toBe(0);
    expect(text.alpha).toBe(0);
    expect(text.depth).toBe(Number.MAX_SAFE_INTEGER);
    expect(bg.depth).toBe(Number.MAX_SAFE_INTEGER - 1);
    expect(text.style).toMatchObject({ fontSize: '20px', color: '#ffffff' });
  });
});

// ─── showMessage: layout ──────────────────────────────────────────────────────

describe('showMessage layout', () => {
  test('sets the text inside 20 px of padding and draws a box around it', () => {
    const { t, bg, text } = setup(40, 30);
    t.showMessage('Saved!');

    expect(text.text).toBe('Saved!');
    expect([text.x, text.y]).toEqual([60, 50]);
    const w = 6 * CHAR_W + 40;
    const h = LINE_H + 40;
    expect(bg.callsTo('fillRoundedRect')).toEqual([[40, 30, w, h, 10]]);
    expect(bg.callsTo('strokeRoundedRect')).toEqual([[40, 30, w, h, 10]]);
    expect(bg.callsTo('fillStyle')).toEqual([[0x000000, 1]]);
    expect(bg.callsTo('lineStyle')).toEqual([[2, 0xffffff, 1]]);
  });

  test('scales the text, padding and corner radius by the current UI scale', () => {
    const { t, bg, text } = setup(40, 30);
    store.state.game.uiScale = 2;
    t.showMessage('Hi');

    expect(text.scale).toBe(2);
    expect([text.x, text.y]).toEqual([80, 70]);
    expect(bg.callsTo('fillRoundedRect')[0]).toEqual([40, 30, 2 * CHAR_W * 2 + 80, LINE_H * 2 + 80, 20]);
  });

  test('clears the previous box before drawing the next', () => {
    const { t, bg } = setup();
    t.showMessage('one');
    t.showMessage('three');
    expect(bg.calls.filter(c => c[0] === 'clear')).toHaveLength(2);
    expect(bg.callsTo('fillRoundedRect')[1][2]).toBe(5 * CHAR_W + 40);
  });
});

// ─── showMessage: animation ───────────────────────────────────────────────────

describe('showMessage animation', () => {
  test('fades in over 450 ms, holds 1.5 s, then fades out over 450 ms', () => {
    const { t, bg, text, tweens, timers } = setup();
    t.showMessage('Hello');

    expect(tweens).toHaveLength(1);
    expect(tweens[0].cfg).toMatchObject({ targets: [bg, text], alpha: 1, duration: 450 });
    expect(timers).toHaveLength(0);

    tweens[0].complete();
    expect(timers[0].delay).toBe(1500);

    timers[0].fire();
    expect(tweens[1].cfg).toMatchObject({ targets: [bg, text], alpha: 0, duration: 450 });

    tweens[1].complete();
    expect(t._tween).toBeNull();
  });

  test('starts each message from transparent', () => {
    const { t, bg, text } = setup();
    bg.alpha = 1;
    text.alpha = 1;
    t.showMessage('again');
    expect([bg.alpha, text.alpha]).toEqual([0, 0]);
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

  test('a new message while fading out stops the fade-out', () => {
    const { t, tweens, timers } = setup();
    t.showMessage('first');
    tweens[0].complete();
    timers[0].fire();
    t.showMessage('second');
    expect(tweens[1].stop).toHaveBeenCalled();
  });
});
