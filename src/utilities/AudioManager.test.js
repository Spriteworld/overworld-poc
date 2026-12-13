jest.mock('../store/index.js', () => ({ __esModule: true, default: { state: { game: { bgmVolume: 10, sfxVolume: 20 } } } }));
jest.mock('../worlds/registry.js', () => ({ SOUND_REGISTRY: { bgm: {}, se: {} } }));

import store from '../store/index.js';
import { playBgm, stopBgm, stopSfx, duckBgm, BGM_FADE_MS } from './AudioManager.js';

/** Minimal Phaser stand-ins: one game (events + STEP), a scene with a sound manager. */
function makeGame() {
  const handlers = {};
  return {
    events: {
      on: (e, fn) => { (handlers[e] ??= []).push(fn); },
      emit: (e, ...a) => (handlers[e] ?? []).forEach(fn => fn(...a)),
    },
    step(ms) { this.events.emit('step', 0, ms); },
  };
}

function makeScene(game) {
  const sounds = [];
  const handlers = {};
  return {
    game,
    cache: { audio: { has: () => true } },
    events: {
      once: (e, fn) => { (handlers[e] ??= []).push(fn); },
      off: (e, fn) => { handlers[e] = (handlers[e] ?? []).filter(h => h !== fn); },
      emit: (e) => { const hs = handlers[e] ?? []; handlers[e] = []; hs.forEach(fn => fn()); },
      count: (e) => (handlers[e] ?? []).length,
    },
    sound: {
      sounds,
      add(key, { loop, volume }) {
        const s = {
          key, loop, volume, isPlaying: false, destroyed: false,
          play() { this.isPlaying = true; },
          stop() { this.isPlaying = false; },
          destroy() { this.destroyed = true; this.isPlaying = false; },
          setVolume(v) { this.volume = v; },
        };
        sounds.push(s);
        return s;
      },
    },
  };
}

// The module keeps the current track between calls, as in the game. Each test
// gets a new game and scene, and afterEach shuts the scene down so no track
// carries over.
let game, scene;
beforeEach(() => {
  store.state.game.bgmVolume = 10;
  game = makeGame();
  scene = makeScene(game);
});
afterEach(() => {
  // End any track a test left behind on its scene.
  scene.events.emit('shutdown');
  game.step(BGM_FADE_MS * 2);
});

const playing = () => scene.sound.sounds.filter(s => s.isPlaying);

describe('playBgm cross-fade', () => {
  test('the first track starts at full volume', () => {
    const a = playBgm(scene, 'route1');
    expect(a.volume).toBeCloseTo(0.5);
  });

  test('a new track fades in while the old one fades out, then the old one is destroyed', () => {
    const a = playBgm(scene, 'route1');
    const b = playBgm(scene, 'pallet');
    expect(b.volume).toBe(0);
    expect(a.volume).toBeCloseTo(0.5);

    game.step(BGM_FADE_MS / 2);
    expect(a.volume).toBeCloseTo(0.25);
    expect(b.volume).toBeCloseTo(0.25);
    expect(playing()).toEqual([a, b]);

    game.step(BGM_FADE_MS / 2);
    expect(b.volume).toBeCloseTo(0.5);
    expect(a.destroyed).toBe(true);
    expect(playing()).toEqual([b]);
  });

  test('going back to a track that is still fading out fades it back up instead of restarting it', () => {
    const a = playBgm(scene, 'route1');
    const b = playBgm(scene, 'pallet');
    game.step(BGM_FADE_MS / 4); // a at 75 %, b at 25 %

    const again = playBgm(scene, 'route1');
    expect(again).toBe(a);
    expect(scene.sound.sounds).toHaveLength(2);

    // The way back is a quarter of the fade long.
    game.step(BGM_FADE_MS / 4);
    expect(a.volume).toBeCloseTo(0.5);
    expect(a.destroyed).toBe(false);
    expect(b.destroyed).toBe(true);
  });

  test('fade: 0 cuts straight over', () => {
    const a = playBgm(scene, 'route1');
    const b = playBgm(scene, 'pallet', true, { fade: 0 });
    expect(a.destroyed).toBe(true);
    expect(b.volume).toBeCloseTo(0.5);
  });

  test('the same key restarts the track', () => {
    const a = playBgm(scene, 'route1');
    const b = playBgm(scene, 'route1');
    expect(b).not.toBe(a);
    expect(a.destroyed).toBe(true);
    expect(b.volume).toBeCloseTo(0.5);
  });

  test('a volume change mid-fade keeps the fade, at the new volume', () => {
    playBgm(scene, 'route1');
    const b = playBgm(scene, 'pallet');
    game.step(BGM_FADE_MS / 2);
    store.state.game.bgmVolume = 20;
    game.events.emit('bgm-volume-change', 20);
    expect(b.volume).toBeCloseTo(0.5);
    game.step(BGM_FADE_MS / 2);
    expect(b.volume).toBeCloseTo(1);
  });

  test('muting kills a track that is fading out too', () => {
    const a = playBgm(scene, 'route1');
    const b = playBgm(scene, 'pallet');
    game.events.emit('bgm-volume-change', 0);
    expect(a.destroyed).toBe(true);
    expect(b.isPlaying).toBe(false);
  });

  test('stopBgm stops both tracks; stopSfx leaves both alone', () => {
    const a = playBgm(scene, 'route1');
    const b = playBgm(scene, 'pallet');
    stopSfx(scene);
    expect(playing()).toEqual([a, b]);
    stopBgm();
    expect(playing()).toEqual([]);
  });

  test('scene shutdown ends a fade in progress, and a destroyed track drops its shutdown listener', () => {
    const a = playBgm(scene, 'route1');
    playBgm(scene, 'pallet');
    game.step(BGM_FADE_MS);
    expect(a.destroyed).toBe(true);
    expect(scene.events.count('shutdown')).toBe(1); // only pallet's

    const c = playBgm(scene, 'route22');
    scene.events.emit('shutdown');
    expect(playing()).toEqual([]);
    expect(c.destroyed).toBe(true);
  });
});

describe('duckBgm (the item-get fanfare)', () => {
  test('fades the music out, keeps it down for the jingle, then fades it back', () => {
    const a = playBgm(scene, 'route1');
    duckBgm(scene, 1000, { out: 100, back: 400 });
    game.step(100);
    expect(a.volume).toBe(0);
    expect(a.isPlaying).toBe(true);
    game.step(800);
    expect(a.volume).toBe(0);
    game.step(100); // the jingle is over
    game.step(200);
    expect(a.volume).toBeCloseTo(0.25);
    game.step(200);
    expect(a.volume).toBeCloseTo(0.5);
  });

  test('a track started during the jingle plays as usual, and is left at full volume after', () => {
    playBgm(scene, 'route1');
    duckBgm(scene, 500, { out: 100 });
    game.step(100);
    const b = playBgm(scene, 'pallet', true, { fade: 0 });
    expect(b.volume).toBeCloseTo(0.5);
    game.step(1000);
    expect(b.volume).toBeCloseTo(0.5);
  });
});
