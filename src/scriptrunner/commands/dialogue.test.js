jest.mock('../../utilities/ChoicePrompt.js', () => jest.fn());
jest.mock('../../utilities/InputManager.js', () => ({
  getInputManager: jest.fn(() => null),
  Action: { CONFIRM: 'confirm' },
}));

import Phaser from 'phaser';
import ChoicePrompt from '../../utilities/ChoicePrompt.js';
import { getInputManager } from '../../utilities/InputManager.js';
import dialogue from './dialogue.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeScene({ uiScene = null } = {}) {
  return {
    game:  { events: new Phaser.Events.EventEmitter() },
    scene: { get: jest.fn(key => (key === 'OverworldUI' ? uiScene : null)) },
    time:  { delayedCall: jest.fn() },
  };
}

function makeRunner(scene = makeScene()) {
  return { _scene: scene, _step: jest.fn(), _branch: jest.fn(), _debug: () => false };
}

/** Record every payload emitted for `event`. */
function capture(scene, event) {
  const seen = [];
  scene.game.events.on(event, (...args) => seen.push(args.length > 1 ? args : args[0]));
  return seen;
}

/** The onChoice callback passed to the most recent ChoicePrompt. */
const lastChoice = () => ChoicePrompt.mock.calls.at(-1)[2];

beforeEach(() => {
  ChoicePrompt.mockClear();
  getInputManager.mockReset().mockReturnValue(null);
});

// ─── text ─────────────────────────────────────────────────────────────────────

describe('text', () => {
  test.each([
    ['a string',           'Hello!',            'Hello!'],
    ['an array of lines',  ['Line 1', 'Line 2'], 'Line 1\nLine 2'],
    ['a number',           42,                  '42'],
    ['a missing value',    undefined,           ''],
  ])('shows %s in the textbox', (_label, text, shown) => {
    const runner = makeRunner();
    const seen = capture(runner._scene, 'textbox-changedata');
    dialogue.text(runner, { cmd: 'text', text });
    expect(seen).toEqual([shown]);
  });

  test('continues the script only once the textbox is dismissed', () => {
    const runner = makeRunner();
    dialogue.text(runner, { cmd: 'text', text: 'Hi' });
    expect(runner._step).not.toHaveBeenCalled();
    runner._scene.game.events.emit('textbox-disable');
    expect(runner._step).toHaveBeenCalledTimes(1);
    runner._scene.game.events.emit('textbox-disable');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── yes_no ───────────────────────────────────────────────────────────────────

describe('yes_no', () => {
  const cmd = {
    cmd: 'yes_no',
    text: ['Do you want', 'a POTION?'],
    yes:  [{ cmd: 'give_item', item: 'potion' }],
    no:   [{ cmd: 'text', text: 'Okay.' }],
  };

  test('shows the question and waits for the textbox to be ready', () => {
    const runner = makeRunner();
    const seen = capture(runner._scene, 'textbox-changedata');
    dialogue.yes_no(runner, cmd);
    expect(seen).toEqual(['Do you want\na POTION?']);
    expect(ChoicePrompt).not.toHaveBeenCalled();
  });

  test('once ready, intercepts the textbox and opens a YES/NO prompt on the UI scene', () => {
    const uiScene = { name: 'OverworldUI' };
    const runner = makeRunner(makeScene({ uiScene }));
    const intercepts = capture(runner._scene, 'textbox-intercept');
    dialogue.yes_no(runner, cmd);
    runner._scene.game.events.emit('textbox-ready');

    expect(intercepts).toHaveLength(1);
    expect(ChoicePrompt).toHaveBeenCalledWith(uiScene, ['YES', 'NO'], expect.any(Function));
  });

  test('falls back to the map scene when there is no UI scene', () => {
    const runner = makeRunner();
    dialogue.yes_no(runner, cmd);
    runner._scene.game.events.emit('textbox-ready');
    expect(ChoicePrompt.mock.calls[0][0]).toBe(runner._scene);
  });

  test('works when textbox-ready fires synchronously (instant text speed)', () => {
    const runner = makeRunner();
    runner._scene.game.events.on('textbox-changedata', () => runner._scene.game.events.emit('textbox-ready'));
    dialogue.yes_no(runner, cmd);
    expect(ChoicePrompt).toHaveBeenCalledTimes(1);
  });

  test.each([
    [0, 'yes', cmd.yes],
    [1, 'no',  cmd.no],
  ])('choice %i closes the textbox and runs the "%s" branch', (idx, _label, branch) => {
    const runner = makeRunner();
    const disables = capture(runner._scene, 'textbox-disable');
    dialogue.yes_no(runner, cmd);
    runner._scene.game.events.emit('textbox-ready');
    lastChoice()(idx);
    expect(disables).toHaveLength(1);
    expect(runner._branch).toHaveBeenCalledWith(branch);
  });

  test('missing branches run as empty', () => {
    const runner = makeRunner();
    dialogue.yes_no(runner, { cmd: 'yes_no', text: 'Q?' });
    runner._scene.game.events.emit('textbox-ready');
    lastChoice()(0);
    lastChoice()(1);
    expect(runner._branch.mock.calls).toEqual([[[]], [[]]]);
  });

  test('stops listening after the first textbox-ready', () => {
    const runner = makeRunner();
    dialogue.yes_no(runner, cmd);
    runner._scene.game.events.emit('textbox-ready');
    runner._scene.game.events.emit('textbox-ready');
    expect(ChoicePrompt).toHaveBeenCalledTimes(1);
  });
});

// ─── wait ─────────────────────────────────────────────────────────────────────

describe('wait', () => {
  test('schedules the next step after the given duration', () => {
    const runner = makeRunner();
    dialogue.wait(runner, { cmd: 'wait', duration: 750 });
    expect(runner._scene.time.delayedCall).toHaveBeenCalledWith(750, expect.any(Function));
    expect(runner._step).not.toHaveBeenCalled();
    runner._scene.time.delayedCall.mock.calls[0][1]();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('defaults to a zero delay', () => {
    const runner = makeRunner();
    dialogue.wait(runner, { cmd: 'wait' });
    expect(runner._scene.time.delayedCall).toHaveBeenCalledWith(0, expect.any(Function));
  });
});

// ─── wait_input ───────────────────────────────────────────────────────────────

describe('wait_input', () => {
  test('waits for the confirm action before continuing', () => {
    const im = { once: jest.fn() };
    getInputManager.mockReturnValue(im);
    const runner = makeRunner();
    dialogue.wait_input(runner, { cmd: 'wait_input' });

    expect(im.once).toHaveBeenCalledWith('confirm', expect.any(Function));
    expect(runner._step).not.toHaveBeenCalled();
    im.once.mock.calls[0][1]();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('skips with a warning when there is no InputManager', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const runner = makeRunner();
    dialogue.wait_input(runner, { cmd: 'wait_input' });
    expect(runner._step).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no InputManager'));
    warn.mockRestore();
  });
});
