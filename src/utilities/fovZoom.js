/**
 * Overworld camera zoom for the FOV option.
 *
 * FOV runs from FOV_MIN (Game Boy Advance view) to FOV_MAX (the widest view, which is
 * the original screen-width based zoom). Steps in between are spaced evenly
 * in log-zoom, so each step changes the visible area by the same ratio.
 */

/** FOV option steps: 0 = GBA view, 10 = widest (the original screen-width zoom). */
export const FOV_MIN = 0;
export const FOV_MAX = 10;
/** New players start on the GBA view. */
export const FOV_DEFAULT = FOV_MIN;

/** Game Boy Advance screen: 240x160 px of 16 px metatiles = 15x10 tiles. */
export const GBA_TILES_W = 15;
export const GBA_TILES_H = 10;

/**
 * Widest view: the original breakpoint zoom (whole-number zoom showing about
 * `targetTiles` tiles across).
 * @param {number} w - canvas width in px
 * @param {number} tile - tile size in world px
 * @returns {number}
 */
export function maxFovZoom(w, tile) {
  let targetTiles;
  if (w >= 2560) targetTiles = 42;
  else if (w >= 1920) targetTiles = 32;
  else if (w >= 1366) targetTiles = 26;
  else if (w >= 1024) targetTiles = 20;
  else if (w >= 768) targetTiles = 16;
  else targetTiles = 12;
  return Math.max(1, Math.round(w / (targetTiles * tile)));
}

/**
 * Narrowest view: zoom at which at least the GBA's 15x10 tiles are
 * visible (the canvas aspect rarely matches, so one axis shows more).
 * @param {number} w
 * @param {number} h
 * @param {number} tile
 * @returns {number}
 */
export function gbaFovZoom(w, h, tile) {
  return Math.min(w / (GBA_TILES_W * tile), h / (GBA_TILES_H * tile));
}

/**
 * Camera zoom for an FOV step.
 * @param {number} w - canvas width in px
 * @param {number} h - canvas height in px
 * @param {number} fov - FOV_MIN..FOV_MAX (non-numbers mean FOV_DEFAULT)
 * @param {number} tile - tile size in world px
 * @returns {number}
 */
export function fovZoom(w, h, fov, tile) {
  const zMax = maxFovZoom(w, tile);
  const n = fov == null ? NaN : Number(fov);
  const f = Number.isFinite(n) ? Math.min(FOV_MAX, Math.max(FOV_MIN, n)) : FOV_DEFAULT;
  if (f === FOV_MAX) return zMax;
  // On tiny canvases the GBA view can be wider than the widest view; never
  // zoom out past the widest view.
  const zGba = Math.max(zMax, gbaFovZoom(w, h, tile));
  const t = (FOV_MAX - f) / (FOV_MAX - FOV_MIN);
  const z = zMax * Math.pow(zGba / zMax, t);
  // Snap so a tile covers a whole number of screen pixels (keeps pixel art
  // crisp and avoids seams between tiles at fractional zoom).
  return Math.max(zMax, Math.round(z * tile) / tile);
}

/**
 * Camera scroll nudged so the world grid lands on whole screen pixels.
 *
 * Phaser draws world point `wx` at screen `O + zoom * (wx - scroll - origin)`
 * (O is the rounded camera centre). Tile corners are multiples of the tile
 * size, and `fovZoom` keeps `tile * zoom` whole, so the corners are on whole
 * pixels when `zoom * (scroll + origin)` is whole. At fractional zoom Phaser
 * only rounds scroll to whole *world* pixels, which leaves tiles at
 * sub-pixel screen offsets: their edges then sample the neighbouring tile in
 * the tileset and show seams.
 * @param {number} scroll - camera scrollX / scrollY
 * @param {number} zoom
 * @param {number} origin - camera width * originX (or height * originY)
 * @param {'round'|'ceil'|'floor'} [mode]
 * @returns {number}
 */
export function snapScroll(scroll, zoom, origin, mode = 'round') {
  if (!(zoom > 0)) return scroll;
  return Math[mode]((scroll + origin) * zoom) / zoom - origin;
}

function snapAxis(scroll, zoom, origin, clamp) {
  const v = snapScroll(scroll, zoom, origin);
  if (!clamp || clamp(v) === v) return v;
  // Rounding pushed past the camera bounds: snap the other way instead.
  for (const mode of ['ceil', 'floor']) {
    const w = snapScroll(scroll, zoom, origin, mode);
    if (clamp(w) === w) return w;
  }
  return scroll;
}

/**
 * Wrap a Phaser camera's preRender so, after follow / roundPixels / bounds
 * have set the scroll, it is snapped with `snapScroll`. At whole-number zoom
 * with an even canvas size this changes nothing.
 * @param {Phaser.Cameras.Scene2D.Camera} cam
 * @returns {() => void} uninstall
 */
export function installPixelSnap(cam) {
  if (!cam || cam._pixelSnapOrig) return () => {};
  const orig = cam.preRender;
  cam._pixelSnapOrig = orig;
  let last = null;
  cam.preRender = function (...args) {
    // Give follow/lerp back the unsnapped scroll so smooth-cam keeps its
    // sub-pixel progress, unless something else moved the camera since.
    if (last && this.scrollX === last.sx && this.scrollY === last.sy) {
      this.scrollX = last.x;
      this.scrollY = last.y;
    }
    const r = orig.apply(this, args);
    const x = this.scrollX;
    const y = this.scrollY;
    const sx = snapAxis(x, this.zoomX, this.width * this.originX, this.useBounds ? (v) => this.clampX(v) : null);
    const sy = snapAxis(y, this.zoomY, this.height * this.originY, this.useBounds ? (v) => this.clampY(v) : null);
    this.scrollX = sx;
    this.scrollY = sy;
    last = { x, y, sx, sy };
    return r;
  };
  return () => {
    if (cam.preRender !== orig) cam.preRender = orig;
    delete cam._pixelSnapOrig;
  };
}
