import Phaser from 'phaser';
import { SHADER_KEYS } from '@Worlds/_base/shaders/keys.js';
import { buildTileMask } from '@Objects/tileMask.js';

const WATER_LAYER = 'water';

// Trail tuning ─────────────────────────────────────────────────────────────
// Each stamp is a thin ring outline that grows from R0 → R1 over its life
// while fading out — a faint expanding ripple shed off the surf mount.
const TRAIL_R0_PX         = 4;    // ring radius at birth
const TRAIL_R1_PX         = 28;   // ring radius at death
const TRAIL_LINE_W0       = 1.6;  // ring stroke width at birth
const TRAIL_LINE_W1       = 0.6;  // ring stroke width at death
const TRAIL_MAX_ALPHA     = 0.45; // peak ring opacity — keep faint
const TRAIL_STAMP_MIN_PX  = 14;   // larger gap so concentric rings stay visible
const TRAIL_LIFE_MS       = 1800; // longer life so the expansion reads
const TRAIL_MAX_POINTS    = 48;
const TRAIL_BEHIND_PX     = 18;   // shift stamp back from the mount, opposite facing
// The trail texture covers the camera view plus this margin on every side,
// so rings stay whole near the screen edge and a frame of camera lag can't
// expose its border.
const TRAIL_MARGIN_PX     = 64;

// Unit vectors pointing OPPOSITE the player's facing direction. Same
// convention as `_behindPlayerTile` in interactables/player.js.
const BEHIND_OFFSETS = {
  up:    { x:  0, y:  1 },
  down:  { x:  0, y: -1 },
  left:  { x:  1, y:  0 },
  right: { x: -1, y:  0 },
};

export default class WaterFx {
  /**
   * Animated water surface + surf wake. Built once per scene; bails out and
   * does nothing if no "water" tile layer exists or it has no tiles.
   *
   *   - Builds a water mask once at construction, one pixel per tile
   *     (see tileMask.js), so it stays small on the stitched overworld.
   *   - Owns a camera-sized trail RT that's redrawn each frame, relative to
   *     the camera, from a small ring buffer of fading "stamp" points.
   *   - Applies the water post-FX pipeline to the water layer and pushes
   *     scroll / resolution / time uniforms each tick.
   *
   * Gated by `debug.waterFx`. Reflections continue to use the sprite-based
   * Reflection system; this pipeline runs after that compositing so the
   * displacement shimmer applies to reflection sprites for free.
   */
  constructor(scene) {
    this.scene  = scene;
    this.camera = scene.cameras.main;
    this._destroyed = false;

    const waterLayer = scene.tilemaps?.[WATER_LAYER];
    const map   = scene.config?.tilemap;
    if (!waterLayer || !map) { this._noWater = true; return; }

    this._map  = map;
    this._mapW = map.widthInPixels;
    this._mapH = map.heightInPixels;
    this._sceneKey = scene.sys.settings.key;
    this._maskKey  = `_water_mask_${this._sceneKey}`;
    this._trailKey = `_water_trail_${this._sceneKey}`;

    if (!this._buildMask(waterLayer)) { this._noWater = true; return; }
    this._buildTrail();

    // Apply the post-FX to the water layer so the displacement / caustic /
    // trail tint only touch water tile pixels, not anything rendered above.
    this._target = waterLayer;
    this._target.setPostPipeline(SHADER_KEYS.WATER);
    this.pipeline = this._target.getPostPipeline(SHADER_KEYS.WATER);
    if (!this.pipeline) { this._noWater = true; return; }

    this.pipeline.setCamera?.(this.camera);
    this.pipeline.setMaskTexture?.(this._maskKey);
    this.pipeline.setTrailTexture?.(this._trailKey);
    this.pipeline.setMapSize?.(this._mapW, this._mapH);
    this.pipeline.setDebugMask?.(!!scene.game.config.debug?.waterFxMask);

    // Reusable scratch graphics for redrawing the trail RT each frame.
    this._trailGfx = scene.make.graphics({ add: false });

    this._points  = [];
    this._lastStamp = null;
    this._timeSec = 0;
  }

  _buildMask(waterLayer) {
    this._maskRT = buildTileMask(this.scene, this._maskKey, this._map, mark => {
      waterLayer.forEachTile(t => { if (t?.index >= 0) mark(t.x, t.y); });
    });
    return !!this._maskRT;
  }

  /**
   * World-pixel size the trail RT needs: the camera view plus the margin,
   * rounded up to even numbers because Phaser's DynamicTexture forces even
   * sizes (an odd size would never match and resize every frame).
   */
  _trailSize() {
    const zoom = this.camera.zoom || 1;
    const even = n => Math.ceil(n / 2) * 2;
    return [
      even(this.camera.width  / zoom + TRAIL_MARGIN_PX * 2),
      even(this.camera.height / zoom + TRAIL_MARGIN_PX * 2),
    ];
  }

  _buildTrail() {
    if (this.scene.textures.exists(this._trailKey)) this.scene.textures.remove(this._trailKey);

    const [w, h] = this._trailSize();
    const rt = this.scene.add.renderTexture(0, 0, w, h);
    rt.setOrigin(0, 0);
    rt.setVisible(false);
    rt.saveTexture(this._trailKey);
    this._trailRT = rt;
  }

  /**
   * Per-frame tick. Fades existing trail points, optionally stamps a new one
   * at the player's position (only while in the SURF state), redraws the
   * trail RT, and updates pipeline uniforms.
   *
   * @param {number} time   Phaser time in ms
   * @param {number} delta  ms since last frame (already game-speed-scaled)
   */
  update(time, delta) {
    if (this._destroyed || this._noWater || !this.pipeline) return;

    this._timeSec = time / 1000;

    const player = this.scene.registry.get('player');
    const inSurf = !!(
      player &&
      player.stateMachine?.currentState?.name === player.stateDef?.SURF
    );

    if (inSurf) this._maybeStamp(player);
    this._fadeAndRedraw(delta);

    this.pipeline.setTime?.(this._timeSec);
    // World-pixel uResolution — see Darkness.js for the rationale.
    const zoom = this.camera.zoom || 1;
    this.pipeline.setResolution?.(this.camera.width / zoom, this.camera.height / zoom);
    this.pipeline.setScroll?.(this.camera.scrollX, this.camera.scrollY);
  }

  /**
   * Add a new full-life trail point anchored at the surf mount's position
   * (falling back to the player's center if the mount isn't available).
   * Gated by minimum-spacing so consecutive frames don't pile rings on top
   * of each other while the player is barely moving.
   */
  _maybeStamp(player) {
    // Use getCenter() — at runtime the player sprite's origin is (0, 0)
    // (something flips it after the Player constructor's setOrigin(0.5, 0.5)),
    // so player.x/y is the top-left, not the visual centre. getCenter()
    // computes the geometric centre regardless of origin.
    const c = player.getCenter ? player.getCenter() : { x: player.x, y: player.y };
    let x = c.x;
    let y = c.y;

    // Push the stamp back from the mount in the direction opposite facing,
    // so rings shed behind the rider rather than from underneath them.
    const facing = (player.getFacingDirection?.() || 'down').toLowerCase();
    const back   = BEHIND_OFFSETS[facing] || BEHIND_OFFSETS.down;
    x += back.x * TRAIL_BEHIND_PX;
    y += back.y * TRAIL_BEHIND_PX;

    const last = this._lastStamp;
    if (last) {
      const dx = x - last.x;
      const dy = y - last.y;
      if (dx * dx + dy * dy < TRAIL_STAMP_MIN_PX * TRAIL_STAMP_MIN_PX) return;
    }
    this._points.push({ x, y, life: 1 });
    if (this._points.length > TRAIL_MAX_POINTS) this._points.shift();
    this._lastStamp = { x, y };
  }

  /**
   * Decay every trail point's life, drop the dead ones, and repaint the
   * trail RT from the survivors as expanding ring outlines (radius grows
   * R0 → R1 over life; opacity and stroke width both fall off). Cheap:
   * ≤ TRAIL_MAX_POINTS strokeCircles per frame.
   */
  _fadeAndRedraw(delta) {
    const decay = delta / TRAIL_LIFE_MS;
    const next = [];
    for (let i = 0; i < this._points.length; i++) {
      const p = this._points[i];
      p.life -= decay;
      if (p.life > 0) next.push(p);
    }
    this._points = next;

    const rt  = this._trailRT;
    const gfx = this._trailGfx;
    if (!rt || !gfx) return;

    // Follow the camera: the RT covers its view plus a margin, and the shader
    // is told where that rectangle sits in the world. A zoom change resizes
    // the RT, which gives it a new GL texture, so the pipeline rebinds it.
    const [w, h] = this._trailSize();
    if (rt.width !== w || rt.height !== h) {
      rt.resize(w, h);
      this.pipeline?.setTrailTexture?.(this._trailKey);
    }
    const ox = Math.floor(this.camera.worldView.x) - TRAIL_MARGIN_PX;
    const oy = Math.floor(this.camera.worldView.y) - TRAIL_MARGIN_PX;
    this.pipeline?.setTrailRect?.(ox, oy, w, h);

    rt.clear();
    if (next.length === 0) return;

    gfx.clear();
    for (let i = 0; i < next.length; i++) {
      const p = next[i];
      const age   = 1 - p.life;                                       // 0 fresh → 1 dead
      const r     = TRAIL_R0_PX + (TRAIL_R1_PX - TRAIL_R0_PX) * age;
      const w     = TRAIL_LINE_W0 + (TRAIL_LINE_W1 - TRAIL_LINE_W0) * age;
      const alpha = TRAIL_MAX_ALPHA * p.life;
      gfx.lineStyle(w, 0xffffff, alpha);
      gfx.strokeCircle(p.x, p.y, r);
    }
    rt.draw(gfx, -ox, -oy);
  }

  /**
   * Attach the water post-FX pipeline to a sprite so it picks up the same
   * displacement / caustic / trail effect as the floor layer. Reflection
   * sprites call this from their lazy _initRendering() so character
   * reflections ripple along with the water surface beneath them.
   */
  applyToSprite(sprite) {
    if (this._destroyed || this._noWater || !sprite || !sprite.setPostPipeline) return;
    sprite.setPostPipeline(SHADER_KEYS.WATER);
  }

  /** Texture-cache key for the binary water mask, or null if no water on this map. */
  getMaskKey() { return this._noWater || this._destroyed ? null : this._maskKey; }
  /** Map size in pixels, used by other shaders to compute mask UV from world coords. */
  getMapSize() { return [this._mapW, this._mapH]; }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    // Same teardown caveat as Reflection / Darkness: when the scene is
    // already shutting down we can't mutate the camera's pipeline list or
    // the texture cache without risking a mid-sweep splice.
    const status = this.scene?.sys?.settings?.status;
    const sceneDown = typeof status === 'number' && status >= 8;

    if (!sceneDown) {
      this.pipeline?.setCamera?.(null);
      try { this._target?.removePostPipeline(SHADER_KEYS.WATER); } catch (_) {}
      this._trailGfx?.destroy();
      this._maskRT?.destroy();
      this._trailRT?.destroy();
      // Drop the saved-texture entries so the next visit to this scene can
      // rebuild from scratch (map dimensions or water layout may have changed).
      try { this.scene?.textures?.remove(this._maskKey); }  catch (_) {}
      try { this.scene?.textures?.remove(this._trailKey); } catch (_) {}
    }

    this.scene    = null;
    this.camera   = null;
    this.pipeline = null;
    this._target  = null;
    this._map     = null;
    this._maskRT  = null;
    this._trailRT = null;
    this._trailGfx = null;
    this._points   = null;
  }
}
