import { SHADER_KEYS } from '@Worlds/_base/shaders/keys.js';
import { attachPostPipeline } from '@Objects/fxFade.js';
import { SHADER_ASSET_KEYS } from '@/asset-key.js';

/** Cloud-noise textures FogFx randomly picks from when no explicit
 *  `texture` is given in opts. Add new entries here as new fog PNGs land. */
const FOG_TEXTURES = [
  SHADER_ASSET_KEYS.FOG_DIAGONAL,
  SHADER_ASSET_KEYS.FOG_HORIZONTAL,
];

/**
 * Atmospheric fog. The shader is procedural — two scrolling value-noise
 * layers in world space — so this controller just keeps time/scroll/
 * intensity uniforms current.
 *
 * Applied to the main camera (covers the whole viewport, including
 * characters). Mirrors the Darkness/RainFx teardown pattern.
 *
 * Variants table — extend as needed; per-zone weather pulls from this map.
 */
export const FOG_VARIANTS = {
  // drift = px/sec the texture sample advances horizontally; positive drives
  // the field right-to-left across the screen. Kept low for a calm-breeze feel.
  // Texture is randomized between the available fog PNGs at instantiation
  // (see FOG_TEXTURES below) — both variants share the same pool.
  // lightRadiusBoost = multiplier applied to every pointlight's radius while
  // fog is active (real fog scatters the glow over a larger area).
  fog:       { intensity: 0.55, color: [0.85, 0.88, 0.92], drift: 3, lightRadiusBoost: 1.5 },
  light_fog: { intensity: 0.30, color: [0.90, 0.93, 0.96], drift: 2, lightRadiusBoost: 1.5 },
};

/**
 * Scale every pointlight's radius by the strongest boost among the scene's
 * live fog controllers, each scaled by its fade (1 + (boost − 1) × fade).
 * The multiplier currently applied is stored on the light as `_fogBoosted`
 * (0 = none), so this can be called any number of times and always lands on
 * the right radius.
 */
function applyFogLightBoost(scene) {
  let target = 1;
  for (const fog of scene?._fogLightBoosters ?? []) {
    target = Math.max(target, 1 + (fog._lightRadiusBoost - 1) * (fog.fade ?? 1));
  }
  const lights = scene?.mapPlugins?.light?.getLights?.() ?? [];
  for (const l of lights) {
    if (!l) continue;
    const applied = l._fogBoosted || 1;
    if (applied === target) continue;
    const ratio = target / applied;
    l.radius *= ratio;
    if (l._darknessBase) l._darknessBase.radius *= ratio;
    l._fogBoosted = target === 1 ? 0 : target;
  }
}

export default class FogFx {
  constructor(scene, opts = {}) {
    this.scene  = scene;
    this.camera = scene.cameras.main;
    this._destroyed = false;

    if (!this.camera) { this._dead = true; return; }

    this.pipeline = attachPostPipeline(this.camera, SHADER_KEYS.FOG);
    if (!this.pipeline) { this._dead = true; return; }
    this.setFade(opts.fade ?? 1);

    this.pipeline.setCamera?.(this.camera);
    this.pipeline.setIntensity?.(opts.intensity ?? 0.55);
    if (opts.color) this.pipeline.setColor?.(opts.color[0], opts.color[1], opts.color[2]);
    this.pipeline.setDrift?.(opts.drift ?? 6);
    // Cloud-noise texture: caller can pin one via opts.texture, otherwise
    // randomise from FOG_TEXTURES so back-to-back zones don't always look
    // the same. Locked once per instance — switching mid-fog would visibly
    // pop. The variant is exposed via getTextureKey() for debug screens.
    this._textureKey = opts.texture ?? FOG_TEXTURES[Math.floor(Math.random() * FOG_TEXTURES.length)];
    this.pipeline.setTexture?.(this._textureKey);

    // Pointlight radius scaling — applied from update() because lights are
    // created during plugin.init() AFTER FogFx itself is constructed. The
    // boost follows the fade, and the scene keeps a set of fog controllers
    // so two fogs cross-fading share the lights (see applyFogLightBoost).
    this._lightRadiusBoost = opts.lightRadiusBoost ?? 1.0;
    this._lightsDirty      = true;
    if (this._lightRadiusBoost !== 1.0) {
      (scene._fogLightBoosters ??= new Set()).add(this);
    }
    this._timeSec = 0;
  }

  /** The cloud-noise texture key currently active on this fog instance. */
  getTextureKey() { return this._textureKey; }

  /** 0..1 — how much of the effect shows; tweened by fadeWeatherFx when weather changes. */
  setFade(v) {
    this.fade = v;
    this.pipeline?.setFade?.(v);
    this._lightsDirty = true;
  }

  /**
   * Per-frame uniform refresh. Time drives the noise drift; scroll keeps
   * the pattern world-anchored as the camera pans (so banks of fog stay
   * parked over specific tiles instead of crawling with the viewport).
   */
  update(time /*, delta */) {
    if (this._destroyed || this._dead || !this.pipeline) return;
    // Wrap time to keep mediump-precision GPUs from drifting after long
    // sessions — same trick RainFx uses.
    this._timeSec = (time / 1000) % 1024;
    this.pipeline.setTime?.(this._timeSec);
    // World-pixel uResolution — see Darkness.js for the rationale.
    const zoom = this.camera.zoom || 1;
    this.pipeline.setResolution?.(this.camera.width / zoom, this.camera.height / zoom);
    this.pipeline.setScroll?.(this.camera.scrollX, this.camera.scrollY);

    // Re-apply the light boost on the first tick (by now plugin.init() has
    // run and the pointlights exist) and whenever the fade has moved.
    if (this._lightsDirty && this._lightRadiusBoost !== 1.0) {
      applyFogLightBoost(this.scene);
      this._lightsDirty = false;
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    // Always leave the set: the scene object is reused when the map restarts.
    this.scene?._fogLightBoosters?.delete(this);

    const status = this.scene?.sys?.settings?.status;
    const sceneDown = typeof status === 'number' && status >= 8;
    if (!sceneDown) {
      // Hand the lights back: with no other fog left they return to their
      // pre-fog radius, otherwise they take the remaining fog's boost.
      applyFogLightBoost(this.scene);

      this.pipeline?.setCamera?.(null);
      try { if (this.pipeline) this.camera?.removePostPipeline(this.pipeline); } catch (_) {}
    }

    this.scene    = null;
    this.camera   = null;
    this.pipeline = null;
  }
}
