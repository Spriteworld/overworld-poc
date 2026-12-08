// Tests for the small fire-and-continue command modules: input, placeable, audio.

jest.mock('../../utilities/AudioManager.js', () => ({
  playBgm:     jest.fn(),
  playSfx:     jest.fn(),
  stopByKey:   jest.fn(),
  stopAll:     jest.fn(),
  lazyLoadBgm: jest.fn(),
  stopBgm:     jest.fn(),
}));

import * as AudioManager from '../../utilities/AudioManager.js';
import input from './input.js';
import placeable from './placeable.js';
import audio from './audio.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeRegistry() {
  const data = {};
  return { data, set: jest.fn((k, v) => { data[k] = v; }), get: k => data[k] };
}

function makePlaceablePlugin() {
  return { show: jest.fn(), hide: jest.fn(), moveTo: jest.fn() };
}

function makeRunner(sceneOverrides = {}) {
  return {
    _scene: { registry: makeRegistry(), ...sceneOverrides },
    _step: jest.fn(),
    _resolveAnchor: jest.fn(() => null),
  };
}

beforeEach(() => jest.clearAllMocks());

// ─── input ────────────────────────────────────────────────────────────────────

describe('input', () => {
  test('disable_input then enable_input toggles the player_input registry flag', () => {
    const runner = makeRunner();
    input.disable_input(runner);
    expect(runner._scene.registry.get('player_input')).toBe(false);
    input.enable_input(runner);
    expect(runner._scene.registry.get('player_input')).toBe(true);
    expect(runner._step).toHaveBeenCalledTimes(2);
  });
});

// ─── placeable ────────────────────────────────────────────────────────────────

describe('placeable', () => {
  const withPlugin = () => {
    const plugin = makePlaceablePlugin();
    return { plugin, runner: makeRunner({ mapPlugins: { placeable: plugin } }) };
  };

  describe.each(['show_placeable', 'hide_placeable', 'move_placeable'])('%s without the plugin', (handler) => {
    test('continues without doing anything', () => {
      const runner = makeRunner();
      expect(() => placeable[handler](runner, { cmd: handler, name: 'Boulder', x: 1, y: 1 })).not.toThrow();
      expect(runner._step).toHaveBeenCalledTimes(1);
      const runner2 = makeRunner({ mapPlugins: {} });
      placeable[handler](runner2, { cmd: handler, name: 'Boulder', x: 1, y: 1 });
      expect(runner2._step).toHaveBeenCalledTimes(1);
    });
  });

  test('show_placeable shows at the given tile', () => {
    const { plugin, runner } = withPlugin();
    placeable.show_placeable(runner, { cmd: 'show_placeable', name: 'Boulder', x: 4, y: 6 });
    expect(plugin.show).toHaveBeenCalledWith('Boulder', 4, 6);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('show_placeable prefers an anchor over x/y', () => {
    const { plugin, runner } = withPlugin();
    runner._resolveAnchor.mockReturnValue({ x: 7, y: 8, facingDir: null });
    placeable.show_placeable(runner, { cmd: 'show_placeable', name: 'Boulder', anchor: 'Spot', x: 4, y: 6 });
    expect(runner._resolveAnchor).toHaveBeenCalledWith('Spot');
    expect(plugin.show).toHaveBeenCalledWith('Boulder', 7, 8);
  });

  test('show_placeable without coordinates shows at its own position', () => {
    const { plugin, runner } = withPlugin();
    placeable.show_placeable(runner, { cmd: 'show_placeable', name: 'Boulder' });
    expect(plugin.show).toHaveBeenCalledWith('Boulder', undefined, undefined);
  });

  test('show_placeable falls back to x/y when the anchor is missing', () => {
    const { plugin, runner } = withPlugin();
    placeable.show_placeable(runner, { cmd: 'show_placeable', name: 'Boulder', anchor: 'Missing', x: 0, y: 2 });
    expect(plugin.show).toHaveBeenCalledWith('Boulder', 0, 2);
  });

  test('hide_placeable hides by name', () => {
    const { plugin, runner } = withPlugin();
    placeable.hide_placeable(runner, { cmd: 'hide_placeable', name: 'Boulder' });
    expect(plugin.hide).toHaveBeenCalledWith('Boulder');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('move_placeable moves to x/y or to an anchor', () => {
    const { plugin, runner } = withPlugin();
    placeable.move_placeable(runner, { cmd: 'move_placeable', name: 'Boulder', x: 2, y: 3 });
    expect(plugin.moveTo).toHaveBeenLastCalledWith('Boulder', 2, 3);

    runner._resolveAnchor.mockReturnValue({ x: 9, y: 1, facingDir: 'up' });
    placeable.move_placeable(runner, { cmd: 'move_placeable', name: 'Boulder', anchor: 'Hole' });
    expect(plugin.moveTo).toHaveBeenLastCalledWith('Boulder', 9, 1);
    expect(runner._step).toHaveBeenCalledTimes(2);
  });
});

// ─── audio ────────────────────────────────────────────────────────────────────

describe('audio', () => {
  test('play_sound plays a one-shot sound effect by default', () => {
    const runner = makeRunner();
    audio.play_sound(runner, { cmd: 'play_sound', key: 'se_door' });
    expect(AudioManager.playSfx).toHaveBeenCalledWith(runner._scene, 'se_door', false);
    expect(AudioManager.playBgm).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('play_sound can loop a sound effect', () => {
    const runner = makeRunner();
    audio.play_sound(runner, { cmd: 'play_sound', key: 'se_rain', loop: true });
    expect(AudioManager.playSfx).toHaveBeenCalledWith(runner._scene, 'se_rain', true);
  });

  test('play_sound on the bgm channel plays looping music with the fade option', () => {
    const runner = makeRunner();
    audio.play_sound(runner, { cmd: 'play_sound', key: 'bgm_rival', channel: 'bgm', fade: 250 });
    expect(AudioManager.playBgm).toHaveBeenCalledWith(runner._scene, 'bgm_rival', true, { fade: 250 });
    expect(AudioManager.playSfx).not.toHaveBeenCalled();

    audio.play_sound(runner, { cmd: 'play_sound', key: 'bgm_jingle', channel: 'bgm', loop: false });
    expect(AudioManager.playBgm).toHaveBeenLastCalledWith(runner._scene, 'bgm_jingle', false, { fade: undefined });
  });

  test('stop_sound stops one key, or everything when no key is given', () => {
    const runner = makeRunner();
    audio.stop_sound(runner, { cmd: 'stop_sound', key: 'se_rain' });
    expect(AudioManager.stopByKey).toHaveBeenCalledWith(runner._scene, 'se_rain');
    expect(AudioManager.stopAll).not.toHaveBeenCalled();

    audio.stop_sound(runner, { cmd: 'stop_sound' });
    expect(AudioManager.stopAll).toHaveBeenCalledWith(runner._scene);
    expect(runner._step).toHaveBeenCalledTimes(2);
  });

  test('bgm_start lazy-loads and plays looping music by default', () => {
    const runner = makeRunner();
    audio.bgm_start(runner, { cmd: 'bgm_start', key: 'bgm_gym', fade: 800 });
    expect(AudioManager.lazyLoadBgm).toHaveBeenCalledWith(runner._scene, 'bgm_gym', true, { fade: 800 });

    audio.bgm_start(runner, { cmd: 'bgm_start', key: 'bgm_fanfare', loop: false });
    expect(AudioManager.lazyLoadBgm).toHaveBeenLastCalledWith(runner._scene, 'bgm_fanfare', false, { fade: undefined });
    expect(runner._step).toHaveBeenCalledTimes(2);
  });

  test('bgm_stop stops the music and continues', () => {
    const runner = makeRunner();
    audio.bgm_stop(runner);
    expect(AudioManager.stopBgm).toHaveBeenCalledTimes(1);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});
