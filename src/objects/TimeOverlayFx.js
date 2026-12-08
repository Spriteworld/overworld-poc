import { SHADER_KEYS } from '@Worlds/_base/shaders/keys.js';
import { attachPostPipeline, WEATHER_FADE_MS } from '@Objects/fxFade.js';

/**
 * Per-scene time-of-day tint. Replaces the old TimeOverlay scene's full-
 * screen image with a post-FX pipeline applied to the main camera.
 *
 * Reads the canonical time state off the (now visual-less) TimeOverlay scene
 * — keeping that scene as the single source of truth means the Light plugin
 * (which reads `time.day` directly from it) keeps working unchanged.
 *
 * Outdoor maps only — instantiation is gated by `config.inside` in GameMap.
 */

// Same tints/alphas the old TimeOverlay image used; desaturation is new.
// Night drains the most colour (cones don't fire well in low light), evening
// drops a touch as the sun sets. Day gets a faint baseline desat so raw
// pixel-art chroma doesn't punch out of the time cycle.
const PRESETS = {
  morning: { tint: [0x00 / 255, 0x26 / 255, 0xb2 / 255], alpha: 0.15, desat: 0.05 },
  day:     { tint: [0,           0,           0          ], alpha: 0,    desat: 0.08 },
  evening: { tint: [0xdd / 255, 0x54 / 255, 0x16 / 255], alpha: 0.15, desat: 0.15 },
  night:   { tint: [0x00 / 255, 0x26 / 255, 0xb2 / 255], alpha: 0.35, desat: 0.40 },
};

export default class TimeOverlayFx {
  constructor(scene) {
    this.scene  = scene;
    this.camera = scene.cameras?.main ?? null;
    this._destroyed = false;

    if (!this.camera) { this._dead = true; return; }

    this.pipeline = attachPostPipeline(this.camera, SHADER_KEYS.TIME_OVERLAY);
    if (!this.pipeline) { this._dead = true; return; }

    this.pipeline.setCamera?.(this.camera);

    // Reusable scratch list for the per-frame light push — avoids reallocating.
    this._lightBuf = [];

    // Start at zero alpha — first update() call resolves the actual preset.
    this._currentKey = null;
    // Live (possibly mid-blend) tint values, and the blend in progress.
    this._cur   = null;
    this._blend = null;
  }

  /**
   * Start easing from the current tint to preset `key`. The first preset
   * applies at once. Later changes (the clock rolling over, or harsh
   * sunlight starting or ending, which pins `day`) ease over
   * WEATHER_FADE_MS so they keep pace with the weather fade.
   */
  _setTarget(key) {
    const p = PRESETS[key];
    const to = { tint: [...p.tint], alpha: p.alpha, desat: p.desat };
    if (!this._cur) {
      this._cur = to;
      this._blend = null;
      this._push();
      return;
    }
    const from = { tint: [...this._cur.tint], alpha: this._cur.alpha, desat: this._cur.desat };
    // A zero-alpha side has no colour of its own (day's tint is black):
    // borrow the other side's tint so only the strength fades, instead of
    // the tint sliding through black on the way.
    if (to.alpha === 0)   to.tint   = [...from.tint];
    if (from.alpha === 0) from.tint = [...to.tint];
    this._blend = { from, to, elapsed: 0 };
  }

  _stepBlend(delta) {
    const b = this._blend;
    if (!b) return;
    b.elapsed += delta;
    const t = Math.min(1, b.elapsed / WEATHER_FADE_MS);
    const k = t * t * (3 - 2 * t);   // smoothstep
    const lerp = (a, z) => a + (z - a) * k;
    this._cur = {
      tint:  b.from.tint.map((v, i) => lerp(v, b.to.tint[i])),
      alpha: lerp(b.from.alpha, b.to.alpha),
      desat: lerp(b.from.desat, b.to.desat),
    };
    this._push();
    if (t >= 1) this._blend = null;
  }

  _push() {
    const c = this._cur;
    this.pipeline.setTint?.(c.tint[0], c.tint[1], c.tint[2]);
    this.pipeline.setAlpha?.(c.alpha);
    this.pipeline.setDesaturation?.(c.desat);
  }

  /**
   * Per-frame: pick the preset matching the canonical time state and ease
   * the pipeline towards it. Cheap to call every frame — the pipeline only
   * runs its mix when alpha > 0, so daytime pays nothing extra.
   * @param {number} [delta=16] - ms since the last frame.
   */
  update(delta = 16) {
    if (this._destroyed || this._dead || !this.pipeline) return;

    const time = this.scene.scene?.get?.('TimeOverlay')?.time;
    let key = 'day';
    if      (time?.morning) key = 'morning';
    else if (time?.evening) key = 'evening';
    else if (time?.night)   key = 'night';

    if (key !== this._currentKey) {
      this._setTarget(key);
      this._currentKey = key;
    }
    this._stepBlend(delta);

    // Push the live light list every frame — pointlights tween radius and
    // the player can move around so positions are always live. Same 0.6×
    // radius factor the Darkness overlay uses (the metaball field reads
    // tighter than the glow's visual extent).
    const lightPlugin = this.scene.mapPlugins?.light;
    const lights      = lightPlugin?.getLights?.() ?? [];
    this._lightBuf.length = 0;
    for (const l of lights) {
      if (!l?.active) continue;
      this._lightBuf.push({ x: l.x, y: l.y, radius: l.radius * 0.6 });
    }
    this.pipeline.setLights?.(this._lightBuf);
    // World-pixel uResolution — see Darkness.js for the rationale.
    const zoom = this.camera.zoom || 1;
    this.pipeline.setResolution?.(this.camera.width / zoom, this.camera.height / zoom);
    this.pipeline.setScroll?.(this.camera.scrollX, this.camera.scrollY);
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    // Mirror the shutdown caveat from Darkness/RainFx: don't poke the
    // camera's pipeline list once the scene is shutting down.
    const status = this.scene?.sys?.settings?.status;
    const sceneDown = typeof status === 'number' && status >= 8;
    if (!sceneDown) {
      this.pipeline?.setCamera?.(null);
      try { if (this.pipeline) this.camera?.removePostPipeline(this.pipeline); } catch (_) {}
    }

    this.scene    = null;
    this.camera   = null;
    this.pipeline = null;
    this._lightBuf = null;
  }
}
