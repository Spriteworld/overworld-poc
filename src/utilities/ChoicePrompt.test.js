// battle-pr widgets: a Window with 8 px of horizontal and 10 px of vertical padding, a recording Menu,
// text whose width is 6 px per character, and an ink probe the test can set.
let mockInk = null;
jest.mock('@spriteworld/battle', () => {
  const chain = (o) => {
    o.setScrollFactor = jest.fn(() => o);
    o.setDepth        = jest.fn(d => { o.depth = d; return o; });
    o.setScale        = jest.fn(s => { o.scaleX = s; return o; });
    o.setPosition     = jest.fn((x, y) => { o.x = x; o.y = y; return o; });
    o.setIndex        = jest.fn(i => { o.index = i; return o; });
    o.destroy         = jest.fn(() => { o.destroyed = true; });
    return o;
  };
  class Window {
    constructor(scene, x, y, w, h, opts) {
      chain(this);
      this.opts = opts;
      this.inner = { x: 4, y: 5, width: w - 8, height: h - 10 };
    }
  }
  class Menu {
    constructor(scene, rect, opts) {
      chain(this);
      Object.assign(this, { rect, opts, x: 0, y: 0, scaleX: 1, index: 0 });
      Menu.instances.push(this);
    }
  }
  Menu.instances = [];
  return {
    Window,
    Menu,
    addText: jest.fn((scene, x, y, str) => ({ str, displayWidth: String(str).length * 6, destroy: jest.fn() })),
    inkBounds: jest.fn(() => mockInk),
  };
});
jest.mock('./InputManager.js', () => {
  const { Events } = jest.requireActual('phaser');
  const mockIm = new Events.EventEmitter();
  return {
    Action: { UP: 'up', DOWN: 'down', CONFIRM: 'confirm', CANCEL: 'cancel' },
    getInputManager: jest.fn(() => mockIm),
  };
});
jest.mock('./windowTheme.js', () => ({ currentWindowTheme: jest.fn(() => ({ key: 'test-theme' })) }));
jest.mock('../store/index.js', () => ({ __esModule: true, default: { state: { game: {} } } }));

import PhaserMock from 'phaser';
import { Menu, addText } from '@spriteworld/battle';
import { getInputManager } from './InputManager.js';
import store from '../store/index.js';
import ChoicePrompt from './ChoicePrompt.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const im = () => getInputManager();

function makeScene({ width = 800, height = 600, textbox } = {}) {
  const scale = new PhaserMock.Events.EventEmitter();
  Object.assign(scale, { width, height });
  return { scale, game: { events: new PhaserMock.Events.EventEmitter() }, textbox };
}

const TEXTBOX = { _bx: 100, _boxW: 600, _by: 450 };

function open(choices = ['YES', 'NO'], { scene = makeScene({ textbox: TEXTBOX }), opts } = {}) {
  const onChoice = jest.fn();
  const prompt = new ChoicePrompt(scene, choices, onChoice, opts);
  const menu = Menu.instances[Menu.instances.length - 1];
  return { prompt, menu, scene, onChoice };
}

beforeEach(() => {
  store.state.game = {};
  mockInk = null;
  Menu.instances.length = 0;
  for (const a of ['up', 'down', 'confirm', 'cancel']) im()._handlers[a] = [];
});

// ─── Sizing ───────────────────────────────────────────────────────────────────

describe('ChoicePrompt sizing', () => {
  test('short labels get the 48 px minimum width', () => {
    const { menu } = open(['YES', 'NO']);
    expect(menu.rect.width).toBe(48);
  });

  test('width fits the longest label plus the window padding and 16 px', () => {
    const { menu } = open(['OK', 'SOMETHING LONG']);
    expect(menu.rect.width).toBe(14 * 6 + 8 + 16);
  });

  test('a detail adds its width and a 12 px gap to its row', () => {
    const { menu } = open([{ label: 'BULBASAUR', detail: 'Lv5' }, 'CANCEL']);
    expect(menu.rect.width).toBe(9 * 6 + 12 + 3 * 6 + 8 + 16);
  });

  test('height is 10 px per row plus the window padding', () => {
    const { menu } = open(['A', 'B', 'C']);
    expect(menu.rect.height).toBe(3 * 10 + 10);
  });

  test('adds the ink imbalance below the last row', () => {
    mockInk = { top: 2, bottom: 11 }; // 3 px more than a row
    const { menu } = open(['YES', 'NO']);
    expect(menu.rect.height).toBe(2 * 10 + 10 + 3);
  });

  test('ink that fits the row adds nothing', () => {
    mockInk = { top: 1, bottom: 8 };
    expect(open(['YES', 'NO']).menu.rect.height).toBe(2 * 10 + 10);
  });

  test('maxRows caps the visible rows; the menu still gets every item', () => {
    const { menu } = open(['A', 'B', 'C', 'D', 'E'], { opts: { maxRows: 3 } });
    expect(menu.rect.height).toBe(3 * 10 + 10);
    expect(menu.opts.rows).toBe(3);
    expect(menu.opts.items.map(i => i.label)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  test('string choices become { label } items for the menu, in the window theme', () => {
    const { menu } = open(['YES', { label: 'NO', detail: 'x' }]);
    expect(menu.opts).toMatchObject({
      theme: { key: 'test-theme' }, role: 'menu', rowHeight: 10, textSize: 12, input: null, cancel: false,
      items: [{ label: 'YES' }, { label: 'NO', detail: 'x' }],
    });
  });

  test('probe texts are destroyed after measuring', () => {
    open(['YES', 'NO']);
    for (const { value } of addText.mock.results) expect(value.destroy).toHaveBeenCalled();
  });

  test('sits just above the textbox layer', () => {
    expect(open().menu.depth).toBe(Number.MAX_SAFE_INTEGER - 9);
  });
});

// ─── Layout ───────────────────────────────────────────────────────────────────

describe('ChoicePrompt layout', () => {
  // YES/NO: 48 × 30 logical px, drawn at 2× (KIT_SCALE) × uiScale.

  test('sits just above the textbox, flush with its right edge', () => {
    const { menu } = open();
    expect(menu.scaleX).toBe(2);
    // right 700 − 96 wide; textbox top 450 − 3×2 gap − 60 tall.
    expect([menu.x, menu.y]).toEqual([604, 384]);
  });

  test('without a textbox it goes to the bottom-right corner', () => {
    const { menu } = open(['YES', 'NO'], { scene: makeScene() });
    // right 800 − 20, bottom 600 − 113.
    expect([menu.x, menu.y]).toEqual([780 - 96, 487 - 6 - 60]);
  });

  test('follows the UI scale', () => {
    store.state.game.uiScale = 1.5;
    const { menu } = open();
    expect(menu.scaleX).toBe(3);
    expect([menu.x, menu.y]).toEqual([700 - 144, 450 - 9 - 90]);
  });

  test('is kept on screen with a margin however large the scale', () => {
    store.state.game.uiScale = 3;
    const { menu } = open(['YES', 'NO'], { scene: makeScene({ width: 300, height: 200 }) });
    // k = 6: the 4 px margin becomes 24.
    expect([menu.x, menu.y]).toEqual([24, 24]);
  });

  test('getBounds gives the on-screen rectangle', () => {
    const { prompt } = open();
    expect(prompt.getBounds()).toEqual({ x: 604, y: 384, width: 96, height: 60 });
  });

  test('re-lays itself out on a resize or a UI scale change', () => {
    const { menu, scene } = open();

    scene.textbox = { _bx: 0, _boxW: 400, _by: 300 };
    scene.scale.emit('resize');
    expect([menu.x, menu.y]).toEqual([304, 234]);

    store.state.game.uiScale = 0.5;
    scene.game.events.emit('ui-scale-change');
    expect(menu.scaleX).toBe(1);
    expect([menu.x, menu.y]).toEqual([352, 267]);
  });
});

// ─── Input ────────────────────────────────────────────────────────────────────

describe('ChoicePrompt input', () => {
  test('registers itself on the scene while open', () => {
    const { prompt, scene } = open();
    expect(scene._activeChoicePrompt).toBe(prompt);
  });

  test('down / up move the cursor, wrapping at both ends', () => {
    const { menu } = open(['A', 'B', 'C']);
    im().emit('down');
    expect(menu.index).toBe(1);
    im().emit('down');
    im().emit('down');
    expect(menu.index).toBe(0);
    im().emit('up');
    expect(menu.index).toBe(2);
  });

  test('confirm picks the highlighted choice and closes the prompt', () => {
    const { menu, onChoice, scene } = open(['A', 'B', 'C']);
    im().emit('down');
    im().emit('confirm');

    expect(onChoice).toHaveBeenCalledWith(1);
    expect(menu.destroyed).toBe(true);
    expect(scene._activeChoicePrompt).toBeNull();
  });

  test('cancel picks the last choice ("no") wherever the cursor is', () => {
    const { onChoice } = open(['YES', 'MAYBE', 'NO']);
    im().emit('down');
    im().emit('cancel');
    expect(onChoice).toHaveBeenCalledWith(2);
  });

  test('closing removes every listener, so later input and resizes are ignored', () => {
    const { menu, onChoice, scene } = open();
    im().emit('confirm');

    for (const a of ['up', 'down', 'confirm', 'cancel']) expect(im().listenerCount(a)).toBe(0);
    expect(scene.scale.listenerCount('resize')).toBe(0);
    expect(scene.game.events.listenerCount('ui-scale-change')).toBe(0);

    im().emit('confirm');
    scene.scale.emit('resize');
    expect(onChoice).toHaveBeenCalledTimes(1);
    expect(menu.setPosition).toHaveBeenCalledTimes(1);
  });

  test('closing leaves a newer prompt registered on the scene', () => {
    const scene = makeScene({ textbox: TEXTBOX });
    const first = new ChoicePrompt(scene, ['A'], jest.fn());
    const second = new ChoicePrompt(scene, ['B'], jest.fn());
    first._confirm();
    expect(scene._activeChoicePrompt).toBe(second);
  });

  test('works without an input manager', () => {
    getInputManager.mockReturnValueOnce(null).mockReturnValueOnce(null);
    const { prompt, onChoice } = open();
    expect(() => prompt._cancel()).not.toThrow();
    expect(onChoice).toHaveBeenCalledWith(1);
  });
});
