import Phaser from 'phaser';
import { createInputManager, getKeybindLabel, Action } from './InputManager.js';

/** A scene with keyboard and gamepad plugins and connected pads whose left sticks the test sets. */
function padScene() {
  const keyboard = new Phaser.Events.EventEmitter();
  const gamepad = new Phaser.Events.EventEmitter();
  const events = new Phaser.Events.EventEmitter();
  const pads = [];
  gamepad.getAll = () => pads.slice();
  Object.defineProperty(gamepad, 'total', { get: () => pads.length });
  const addPad = (index) => {
    const pad = { index, id: `Pad ${index} (STANDARD GAMEPAD)`, stick: [0, 0] };
    pad.axes = [{ getValue: () => pad.stick[0] }, { getValue: () => pad.stick[1] }];
    pads.push(pad);
    return pad;
  };
  const scene = { input: { keyboard, gamepad }, events, game: { events: new Phaser.Events.EventEmitter() } };
  return { scene, keyboard, gamepad, pads, addPad, frame: () => events.emit('update') };
}

describe('InputManager gamepad', () => {
  test('A, B, Start and Select give confirm, cancel + run, menu and the registered item', () => {
    const { scene, gamepad, addPad } = padScene();
    const pad = addPad(0);
    const im = createInputManager(scene);
    const got = [];
    for (const a of Object.values(Action)) im.on(a, () => got.push(a));
    for (const index of [0, 1, 9, 8]) gamepad.emit('down', pad, { index });
    expect(got).toEqual([Action.CONFIRM, Action.CANCEL, Action.RUN, Action.MENU, Action.USE_ITEM]);
    expect(im.isDown(Action.RUN)).toBe(true);
    gamepad.emit('up', pad, { index: 1 });
    expect(im.isDown(Action.RUN)).toBe(false);
    expect(getKeybindLabel(Action.USE_ITEM)).toBe('Select');
    expect(getKeybindLabel(Action.MENU)).toBe('Start');
  });

  test('the left stick of any connected pad moves, not just the first', () => {
    const { scene, addPad, frame } = padScene();
    addPad(0);
    const second = addPad(1);
    const im = createInputManager(scene);
    second.stick = [-0.9, 0];
    frame();
    expect(im.isDown(Action.LEFT)).toBe(true);
    second.stick = [0, 0];
    frame();
    expect(im.isDown(Action.LEFT)).toBe(false);
  });

  test('letting go of the stick keeps a direction the d-pad still holds, and the reverse', () => {
    const { scene, gamepad, addPad, frame } = padScene();
    const pad = addPad(0);
    const im = createInputManager(scene);
    const presses = jest.fn();
    im.on(Action.UP, presses);
    pad.stick = [0, -1];
    frame();
    gamepad.emit('down', pad, { index: 12 });
    pad.stick = [0, 0];
    frame();
    expect(im.isDown(Action.UP)).toBe(true);
    expect(presses).toHaveBeenCalledTimes(1); // held throughout: one press
    gamepad.emit('up', pad, { index: 12 });
    expect(im.isDown(Action.UP)).toBe(false);
  });

  test('a pad unplugged mid-press lets go of what it held; another pad keeps its own', () => {
    const { scene, gamepad, pads, addPad, frame } = padScene();
    const first = addPad(0);
    const second = addPad(1);
    const im = createInputManager(scene);
    gamepad.emit('down', first, { index: 1 });
    first.stick = [1, 0];
    frame();
    gamepad.emit('down', second, { index: 13 });
    pads.splice(0, 1);
    gamepad.emit('disconnected', first);
    expect(im.isDown(Action.RUN)).toBe(false);
    expect(im.isDown(Action.RIGHT)).toBe(false);
    expect(im.isDown(Action.DOWN)).toBe(true);
  });

  test('the keyboard switches the labels back; destroy stops the pad', () => {
    const { scene, keyboard, gamepad, addPad } = padScene();
    const pad = addPad(0);
    const im = createInputManager(scene);
    gamepad.emit('down', pad, { index: 0 });
    expect(getKeybindLabel(Action.CONFIRM)).toBe('A');
    keyboard.emit('keydown', { code: 'KeyZ' });
    expect(getKeybindLabel(Action.CONFIRM)).toBe('Z');
    const confirm = jest.fn();
    im.on(Action.CONFIRM, confirm);
    im.destroy();
    gamepad.emit('down', pad, { index: 0 });
    expect(confirm).not.toHaveBeenCalled();
  });
});
