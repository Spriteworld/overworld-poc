jest.mock('../../utilities/ChoicePrompt.js', () => jest.fn());

import Phaser from 'phaser';
import ChoicePrompt from '../../utilities/ChoicePrompt.js';
import { registerItemDefs } from '../../data/itemDefs.js';
import shop from './shop.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const def = (id, name) => ({
  instance: { getId: () => id, getName: () => name, getCategory: () => 'other', getAliases: () => [] },
});

function makeScene({ uiScene = null } = {}) {
  return {
    game:  { events: new Phaser.Events.EventEmitter() },
    scene: { get: jest.fn(key => (key === 'OverworldUI' ? uiScene : null)) },
  };
}

function makeRunner(scene = makeScene()) {
  return { _scene: scene, _step: jest.fn() };
}

function capture(scene, event) {
  const seen = [];
  scene.game.events.on(event, payload => seen.push(payload));
  return seen;
}

/** Open the shop and get to the BUY/SELL/CANCEL prompt; returns its callback. */
function openMenu(runner, cmd = { cmd: 'open_shop' }) {
  shop.open_shop(runner, cmd);
  runner._scene.game.events.emit('textbox-ready');
  return ChoicePrompt.mock.calls.at(-1)[2];
}

beforeAll(() => {
  registerItemDefs({
    items: [def('potion', 'Potion'), def('antidote', 'Antidote'), def('repel', 'Repel')],
    defaultMartItems: ['potion', 'antidote'],
  });
});

beforeEach(() => ChoicePrompt.mockClear());

// ─── Greeting / menu ──────────────────────────────────────────────────────────

describe('open_shop menu', () => {
  test('greets the player and waits for the textbox before showing the menu', () => {
    const runner = makeRunner();
    const text = capture(runner._scene, 'textbox-changedata');
    shop.open_shop(runner, { cmd: 'open_shop' });
    expect(text).toEqual(['How may I help you?']);
    expect(ChoicePrompt).not.toHaveBeenCalled();
  });

  test('intercepts the textbox and shows BUY/SELL/CANCEL on the UI scene', () => {
    const uiScene = { name: 'OverworldUI' };
    const runner = makeRunner(makeScene({ uiScene }));
    const intercepts = capture(runner._scene, 'textbox-intercept');
    openMenu(runner);
    expect(intercepts).toHaveLength(1);
    expect(ChoicePrompt).toHaveBeenCalledWith(uiScene, ['BUY', 'SELL', 'CANCEL'], expect.any(Function));
  });

  test('falls back to the map scene without a UI scene', () => {
    const runner = makeRunner();
    openMenu(runner);
    expect(ChoicePrompt.mock.calls[0][0]).toBe(runner._scene);
  });

  test('handles textbox-ready firing synchronously (instant text speed)', () => {
    const runner = makeRunner();
    runner._scene.game.events.on('textbox-changedata', () => runner._scene.game.events.emit('textbox-ready'));
    shop.open_shop(runner, { cmd: 'open_shop' });
    expect(ChoicePrompt).toHaveBeenCalledTimes(1);
  });
});

// ─── Choices ──────────────────────────────────────────────────────────────────

describe('open_shop choices', () => {
  test('BUY opens the shop with the default mart stock and resumes on shop-close', () => {
    const runner = makeRunner();
    const opened = capture(runner._scene, 'shop-open');
    const disables = capture(runner._scene, 'textbox-disable');
    openMenu(runner)(0);

    expect(disables).toHaveLength(1);
    expect(opened).toEqual([{ items: ['potion', 'antidote'] }]);
    expect(runner._step).not.toHaveBeenCalled();
    runner._scene.game.events.emit('shop-close');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('BUY uses the command item list, resolving names and dropping unknown items', () => {
    const runner = makeRunner();
    const opened = capture(runner._scene, 'shop-open');
    openMenu(runner, { cmd: 'open_shop', items: ['Repel', 'potion', 'Excalibur'] })(0);
    expect(opened).toEqual([{ items: ['repel', 'potion'] }]);
  });

  test('SELL shows a not-yet message and resumes when it is dismissed', () => {
    const runner = makeRunner();
    const choose = openMenu(runner);
    const text = capture(runner._scene, 'textbox-changedata');
    choose(1);

    expect(text).toEqual(["I can't do that yet."]);
    expect(runner._step).not.toHaveBeenCalled();
    runner._scene.game.events.emit('textbox-disable');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('CANCEL closes the textbox and resumes straight away', () => {
    const runner = makeRunner();
    const disables = capture(runner._scene, 'textbox-disable');
    openMenu(runner)(2);
    expect(disables).toHaveLength(1);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});
