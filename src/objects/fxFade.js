import { SHADER_KEYS } from '@Worlds/_base/shaders/keys.js';

/**
 * Helpers shared by the weather controllers (RainFx, FogFx, …): attaching a
 * post-FX pipeline instance, and fading a controller in or out. Kept apart
 * from weatherFx.js, which imports the controllers, so the controllers can
 * import this without an import cycle. See docs/Weather.md.
 */

/** How long a weather change takes, in ms. The old weather fades out while the new one fades in. */
export const WEATHER_FADE_MS = 1500;

/**
 * Add a post-FX pipeline to a camera or game object and return that instance.
 *
 * Returning the instance (not `getPostPipeline(key)`) matters during a fade:
 * two controllers of the same kind (light rain → heavy rain) are briefly on
 * the camera together, and a key lookup would hand back both. Remove it later
 * with `removePostPipeline(instance)`, which removes only this one.
 *
 * On the camera, the new pipeline goes before the time-of-day tint, so
 * weather added after the map loaded is still tinted at night.
 */
export function attachPostPipeline(target, key) {
  const before = target.postPipelines?.length ?? 0;
  target.setPostPipeline(key);
  const list = target.postPipelines;
  if (!list || list.length === before) return null;
  const instance = list[list.length - 1];

  const tintAt = list.findIndex(p => p !== instance && p.name === SHADER_KEYS.TIME_OVERLAY);
  if (tintAt !== -1) {
    list.pop();
    list.splice(tintAt, 0, instance);
  }
  return instance;
}

/**
 * Tween a weather controller's fade to `to`. Restarting a fade on the same
 * controller picks up from where the last one got to.
 * @param {Phaser.Scene} scene
 * @param {{fade:number, setFade:function, _destroyed?:boolean}} fx
 * @param {number} to - 0..1
 * @param {object} [opts]
 * @param {number} [opts.duration=WEATHER_FADE_MS]
 * @param {function} [opts.onComplete]
 */
export function fadeWeatherFx(scene, fx, to, { duration = WEATHER_FADE_MS, onComplete } = {}) {
  fx._fadeTween?.stop();
  fx._fadeTween = null;
  const from = fx.fade ?? 1;
  if (!scene?.tweens || duration <= 0 || from === to) {
    fx.setFade?.(to);
    onComplete?.();
    return;
  }
  fx._fadeTween = scene.tweens.addCounter({
    from,
    to,
    duration: duration * Math.abs(to - from),
    ease: 'Sine.easeInOut',
    onUpdate: tween => { if (!fx._destroyed) fx.setFade?.(tween.getValue()); },
    onComplete: () => { fx._fadeTween = null; onComplete?.(); },
  });
}
