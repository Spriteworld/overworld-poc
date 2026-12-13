import store from '../store/index.js';
import { SOUND_REGISTRY } from '../worlds/registry.js';

let _bgm           = null; // active Phaser Sound object for the BGM channel
let _game          = null; // Phaser.Game reference used to register the volume listener once
let _pausedBgm     = null; // { key, loop } — saved when BGM is muted via volume=0
let _intendedBgmKey = null; // most recently requested BGM key — stale filecomplete callbacks are ignored

/** How long one BGM track takes to fade into the next (ms), e.g. walking from one route onto another. */
export const BGM_FADE_MS = 1000;

const _retiring = new Set(); // BGM tracks fading out after a change; killed when they reach 0
const _fades    = new Map(); // sound → { from, to, elapsed, duration, onComplete }
let _duck = null;            // { left, back } while a jingle has the BGM faded out (duckBgm)

/** Set a BGM sound's volume: the BGM volume setting (0–20) × its own fade (0–1). */
function _applyVolume(sound, setting = store.state.game.bgmVolume) {
  try { sound.setVolume((setting / 20) * (sound._swFade ?? 1)); } catch (_) {}
}

/**
 * Advance BGM fades. Runs on the game's STEP event, not a scene's tweens, so a
 * fade keeps going while the map scene sleeps (a battle) and isn't tied to
 * whichever scene asked for the track.
 */
function _stepFades(_time, delta) {
  for (const [sound, f] of _fades) {
    f.elapsed += delta;
    const t = Math.min(1, f.elapsed / f.duration);
    sound._swFade = f.from + (f.to - f.from) * t;
    _applyVolume(sound);
    if (t >= 1) {
      _fades.delete(sound);
      f.onComplete?.();
    }
  }
  // After the fades, so the music comes back from the next step on.
  if (_duck && (_duck.left -= delta) <= 0) {
    const { back } = _duck;
    _duck = null;
    if (_bgm) _fade(_bgm, 1, back);
  }
}

/**
 * Fade a BGM sound's own volume factor to `to` over `duration` × the distance
 * left, so reversing a half-finished fade takes half as long. Replaces any fade
 * already running on that sound. With no duration it jumps straight there.
 */
function _fade(sound, to, duration, onComplete) {
  _fades.delete(sound);
  const from = sound._swFade ?? 1;
  const ms = duration * Math.abs(to - from);
  if (!_game || ms <= 0) {
    sound._swFade = to;
    _applyVolume(sound);
    onComplete?.();
    return;
  }
  _fades.set(sound, { from, to, elapsed: 0, duration: ms, onComplete });
}

/** Stop and destroy a BGM sound, wherever it is (current, fading out, mid-fade). */
function _killSound(sound) {
  _fades.delete(sound);
  _retiring.delete(sound);
  sound._swOffShutdown?.();
  try { sound.stop(); } catch (_) {}
  try { sound.destroy(); } catch (_) {}
  if (_bgm === sound) _bgm = null;
}

function _killRetiring(match = () => true) {
  for (const s of [..._retiring]) if (match(s)) _killSound(s);
}

function _ensureListener(game) {
  if (_game === game) return;
  _game = game;
  game.events.on('step', _stepFades);
  game.events.on('bgm-volume-change', (vol) => {
    if (vol === 0) {
      _killRetiring();
      if (_bgm?.isPlaying) {
        _pausedBgm = { key: _bgm.key, loop: _bgm.loop };
        _bgm.stop();
      }
    } else {
      if (_bgm?.isPlaying) _applyVolume(_bgm, vol);
      _retiring.forEach(s => _applyVolume(s, vol));
    }
  });
}

/**
 * Load a BGM file on-demand and play it once loaded.
 * Safe to call at any time (preload phase or after); no-ops if the key is
 * unknown. If the audio is already cached it plays immediately.
 * @param {Phaser.Scene} scene
 * @param {string} key - Key from SOUND_REGISTRY.bgm.
 * @param {boolean} [loop=true]
 * @param {object} [opts] - Passed to playBgm (`fade`).
 */
export function lazyLoadBgm(scene, key, loop = true, opts) {
  if (store.state.game.bgmVolume === 0) return;
  _pausedBgm = null;
  _ensureListener(scene.game);
  const normKey = key?.replace(/\.[^.]+$/, ''); // accept 'pallet' or 'pallet.mp3'
  const url = SOUND_REGISTRY.bgm[normKey];
  if (!url) {
    console.warn(`[AudioManager] bgm key "${key}" not found in SOUND_REGISTRY.bgm. Available keys:`, Object.keys(SOUND_REGISTRY.bgm));
    return;
  }
  _intendedBgmKey = normKey;
  if (scene.cache.audio.has(normKey)) {
    playBgm(scene, normKey, loop, opts);
    return;
  }
  scene.load.audio(normKey, url);
  scene.load.once(`filecomplete-audio-${normKey}`, () => {
    if (_intendedBgmKey === normKey) playBgm(scene, normKey, loop, opts);
  });
  scene.load.start();
}

/** Queue all SE files for loading during a scene's preload phase. Already-cached keys are skipped. No-ops if SFX volume is 0. */
export function preloadSe(scene) {
  if (store.state.game.sfxVolume === 0) return;
  for (const [key, url] of Object.entries(SOUND_REGISTRY.se)) {
    if (!scene.cache.audio.has(key)) {
      scene.load.audio(key, url);
    }
  }
}

/**
 * Play a BGM track on the BGM channel, replacing the current one.
 *
 * If another track is playing, the two cross-fade over `fade` ms: the old one
 * fades out and is then destroyed while the new one fades in. Asking again for
 * a track that is still fading out fades that same sound back up instead of
 * restarting it, so walking back and forth over a route boundary never jumps.
 * With nothing playing (a new map after a warp) the track starts at full volume.
 * The same key as the current track restarts it.
 * @param {Phaser.Scene} scene
 * @param {string} key - A loaded audio key.
 * @param {boolean} [loop=true]
 * @param {object} [opts]
 * @param {number} [opts.fade=BGM_FADE_MS] - Cross-fade length in ms; 0 cuts straight over.
 */
export function playBgm(scene, key, loop = true, { fade = BGM_FADE_MS } = {}) {
  if (store.state.game.bgmVolume === 0) return;
  _ensureListener(scene.game);
  if (!scene.cache.audio.has(key)) return;

  const old = _bgm;
  _bgm = null;
  const crossFade = fade > 0 && !!old?.isPlaying && old.key !== key;
  if (old) {
    if (crossFade) {
      _retiring.add(old);
      _fade(old, 0, fade, () => _killSound(old));
    } else {
      _killSound(old);
    }
  }

  const returning = [..._retiring].find(s => s.key === key);
  if (returning && crossFade) {
    _retiring.delete(returning);
    returning.loop = loop;
    _bgm = returning;
    _fade(returning, 1, fade);
    return _bgm;
  }
  if (returning) _killSound(returning);

  const sound = scene.sound.add(key, { loop, volume: 0 });
  sound._swFade = crossFade ? 0 : 1;
  _applyVolume(sound);
  sound.play();
  _bgm = sound;
  if (crossFade) _fade(sound, 1, fade);
  // Stop and destroy the sound when this scene shuts down so it doesn't
  // keep playing as an orphan while the next scene loads.
  const onShutdown = () => _killSound(sound);
  scene.events.once('shutdown', onShutdown);
  sound._swOffShutdown = () => scene.events.off('shutdown', onShutdown);
  return _bgm;
}

/**
 * Fade the BGM out under a jingle (the item-get fanfare, src/utilities/itemGet.js) and back in once `ms` have
 * passed. Counted on the game's STEP like the fades; a new track started meanwhile plays as usual. Asking again
 * while ducked starts the wait over.
 * @param {Phaser.Scene} scene
 * @param {number} ms - how long the music stays down
 * @param {{out?: number, back?: number}} [opts] - fade-out and fade-back lengths (ms)
 */
export function duckBgm(scene, ms, { out = 120, back = 600 } = {}) {
  _ensureListener(scene.game);
  _duck = { left: ms, back };
  if (_bgm) _fade(_bgm, 0, out);
}

export function playSfx(scene, key, loop = false) {
  if (store.state.game.sfxVolume === 0) return;
  if (!scene.cache.audio.has(key)) return;
  return scene.sound.play(key, { loop, volume: store.state.game.sfxVolume / 20 });
}

export function stopBgm() {
  _pausedBgm = null;
  _killRetiring();
  if (_bgm) _bgm.stop();
}

export function resumeBgm(scene) {
  if (!_pausedBgm) return;
  const { key, loop } = _pausedBgm;
  _pausedBgm = null;
  lazyLoadBgm(scene, key, loop);
}

export function stopSfx(scene) {
  scene.sound.sounds
    .filter(s => s !== _bgm && !_retiring.has(s))
    .forEach(s => s.stop());
}

export function stopByKey(scene, key) {
  _killRetiring(s => s.key === key);
  scene.sound.stopByKey(key);
  if (_bgm?.key === key) _bgm = null;
}

export function stopAll(scene) {
  _killRetiring();
  scene.sound.stopAll();
  _bgm = null;
}
