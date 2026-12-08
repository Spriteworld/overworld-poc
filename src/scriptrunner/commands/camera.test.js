import Phaser from 'phaser';
import camera from './camera.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeCamera() {
  const cam = new Phaser.Events.EventEmitter();
  Object.assign(cam, {
    pan:             jest.fn(),
    startFollow:     jest.fn(),
    setFollowOffset: jest.fn(),
    fadeOut:         jest.fn(),
    fadeIn:          jest.fn(),
  });
  return cam;
}

function makeChar(id, { width = 32, height = 48 } = {}) {
  return { config: { id }, width, height };
}

function makeRunner(sceneOverrides = {}) {
  return {
    _scene: { cameras: { main: makeCamera() }, characters: new Map(), gridEngine: null, ...sceneOverrides },
    _step: jest.fn(),
    _resolveAnchor: jest.fn(() => null),
  };
}

const cam = runner => runner._scene.cameras.main;

// ─── camera_pan ───────────────────────────────────────────────────────────────

describe('camera_pan', () => {
  test('pans to the centre of the given tile', () => {
    const runner = makeRunner();
    camera.camera_pan(runner, { cmd: 'camera_pan', x: 3, y: 5, duration: 1200 });
    expect(cam(runner).pan).toHaveBeenCalledWith(112, 176, 1200, 'Linear', false, expect.any(Function));
  });

  test('defaults to tile 0,0 over 500 ms', () => {
    const runner = makeRunner();
    camera.camera_pan(runner, { cmd: 'camera_pan' });
    expect(cam(runner).pan).toHaveBeenCalledWith(16, 16, 500, 'Linear', false, expect.any(Function));
  });

  test('pans to a named anchor instead of x/y', () => {
    const runner = makeRunner();
    runner._resolveAnchor.mockReturnValue({ x: 10, y: 2, facingDir: null });
    camera.camera_pan(runner, { cmd: 'camera_pan', anchor: 'Lookout', x: 99, y: 99 });
    expect(runner._resolveAnchor).toHaveBeenCalledWith('Lookout');
    expect(cam(runner).pan.mock.calls[0].slice(0, 2)).toEqual([336, 80]);
  });

  test('skips the pan when the anchor is missing', () => {
    const runner = makeRunner();
    camera.camera_pan(runner, { cmd: 'camera_pan', anchor: 'Missing' });
    expect(cam(runner).pan).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('continues only when the pan completes', () => {
    const runner = makeRunner();
    camera.camera_pan(runner, { cmd: 'camera_pan', x: 1, y: 1 });
    const onUpdate = cam(runner).pan.mock.calls[0][5];
    onUpdate(cam(runner), 0.25);
    onUpdate(cam(runner), 0.99);
    expect(runner._step).not.toHaveBeenCalled();
    onUpdate(cam(runner), 1);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── camera_follow_player ─────────────────────────────────────────────────────

describe('camera_follow_player', () => {
  test('follows the player centred on its sprite', () => {
    const runner = makeRunner();
    const player = makeChar('player', { width: 32, height: 40 });
    runner._scene.characters.set('player', player);
    camera.camera_follow_player(runner);
    expect(cam(runner).startFollow).toHaveBeenCalledWith(player, true, 1);
    expect(cam(runner).setFollowOffset).toHaveBeenCalledWith(-16, -20);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('continues without following when there is no player', () => {
    const runner = makeRunner({ characters: undefined });
    camera.camera_follow_player(runner);
    expect(cam(runner).startFollow).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── camera_follow_npc ────────────────────────────────────────────────────────

describe('camera_follow_npc', () => {
  test('follows an NPC found by exact name', () => {
    const runner = makeRunner();
    const npc = makeChar('Rival', { width: 20, height: 30 });
    runner._scene.characters.set('Rival', npc);
    camera.camera_follow_npc(runner, { cmd: 'camera_follow_npc', name: 'Rival' });
    expect(cam(runner).startFollow).toHaveBeenCalledWith(npc, true, 1);
    expect(cam(runner).setFollowOffset).toHaveBeenCalledWith(-10, -15);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('does not guess an npc_ prefixed name', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const runner = makeRunner();
    runner._scene.characters.set('npc_Rival', makeChar('npc_Rival'));
    camera.camera_follow_npc(runner, { cmd: 'camera_follow_npc', name: 'Rival' });
    expect(cam(runner).startFollow).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('requires GridEngine to know the NPC when GridEngine is present', () => {
    const known = makeRunner({ gridEngine: { hasCharacter: jest.fn(() => true) } });
    known._scene.characters.set('Rival', makeChar('Rival'));
    camera.camera_follow_npc(known, { cmd: 'camera_follow_npc', name: 'Rival' });
    expect(known._scene.gridEngine.hasCharacter).toHaveBeenCalledWith('Rival');
    expect(cam(known).startFollow).toHaveBeenCalled();

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const unknown = makeRunner({ gridEngine: { hasCharacter: jest.fn(() => false) } });
    unknown._scene.characters.set('Rival', makeChar('Rival'));
    camera.camera_follow_npc(unknown, { cmd: 'camera_follow_npc', name: 'Rival' });
    expect(cam(unknown).startFollow).not.toHaveBeenCalled();
    expect(unknown._step).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('warns and continues when the NPC does not exist', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const runner = makeRunner();
    camera.camera_follow_npc(runner, { cmd: 'camera_follow_npc', name: 'Ghost' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('character "Ghost" not found'));
    expect(runner._step).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

// ─── fade_out / fade_in ───────────────────────────────────────────────────────

describe.each([
  ['fade_out', 'fadeOut', 'camerafadeoutcomplete'],
  ['fade_in',  'fadeIn',  'camerafadeincomplete'],
])('%s', (handler, method, doneEvent) => {
  test(`calls camera.${method} to black with the given duration`, () => {
    const runner = makeRunner();
    camera[handler](runner, { cmd: handler, duration: 300 });
    expect(cam(runner)[method]).toHaveBeenCalledWith(300, 0, 0, 0);
  });

  test('defaults to 500 ms', () => {
    const runner = makeRunner();
    camera[handler](runner, { cmd: handler });
    expect(cam(runner)[method]).toHaveBeenCalledWith(500, 0, 0, 0);
  });

  test(`continues once on ${doneEvent}`, () => {
    const runner = makeRunner();
    camera[handler](runner, { cmd: handler });
    expect(runner._step).not.toHaveBeenCalled();
    cam(runner).emit(doneEvent);
    cam(runner).emit(doneEvent);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});
