import Phaser from 'phaser';
import { Window, addText, applyScreen } from '@spriteworld/battle';
import InputManager, { getInputManager, getKeybindLabel, Action } from '@Utilities/InputManager.js';
import { currentWindowTheme } from '@Utilities/windowTheme.js';
import { labelAt } from '@Utilities/townMap.js';
import { TOWN_MAP_SCENE_KEY } from '@Utilities/townMapScreen.js';

// ─── Layout (logical px) ────────────────────────────────────────────────────
// The map image is drawn at half size: 16 px squares become 8, so a 60×40 grid is 480×320. That makes the
// screen about twice as wide as the GBA's 240 px other screens use, so the bars and text are twice their size.
const MAP_SCALE = 0.5;
const PAD = 8;
const BAR_H = 40;
const GAP = 6;
const TEXT = 20;
const HINT = 14;
const BACKDROP = 0x284058;
const FRAME = 0x182838;
const CURSOR = 0xf8d030;
const MARKER = 0xf83820;
const BLINK_MS = 400;
const REPEAT_DELAY = 400;
const REPEAT_EVERY = 80;
const DIRECTIONS = [Action.UP, Action.DOWN, Action.LEFT, Action.RIGHT];
const STEP = {
  [Action.UP]: [0, -1], [Action.DOWN]: [0, 1], [Action.LEFT]: [-1, 0], [Action.RIGHT]: [1, 0],
};

/**
 * The Town Map key item: the world's region map (worlds/_mapbuild/townmap.py) with a blinking marker where the
 * player is, and a cursor that names every square it is moved over (Pokémon Essentials' town map viewer, FRLG's
 * region map). Open it with `openTownMap` (src/utilities/townMapScreen.js), not directly.
 *
 * Input comes through the InputManager, captured while it is open: the d-pad moves the cursor (repeating while
 * held), and B, A or Start close it.
 *
 * Launch data:
 * - `townMap`: `{data, image}` as the world registered it.
 * - `player`: `{x, y, label}`, the player's square (null when it isn't known: no marker, the cursor starts mid-map).
 * - `onDone()`: called after the fade-out.
 */
export default class TownMap extends Phaser.Scene {
  constructor() {
    super({ key: TOWN_MAP_SCENE_KEY });
  }

  init(data = {}) {
    this._map = data.townMap?.data ?? null;
    this._image = data.townMap?.image ?? null;
    this._player = data.player ?? null;
    this._onDone = typeof data.onDone === 'function' ? data.onDone : () => {};
    const grid = this._map?.grid ?? [1, 1];
    this._cursor = this._player
      ? { x: this._player.x, y: this._player.y }
      : { x: Math.floor(grid[0] / 2), y: Math.floor(grid[1] / 2) };
    this._closing = false;
    this._held = null;
    this._repeatAt = 0;
    this._backdrop = null;
  }

  create() {
    this.theme = currentWindowTheme();
    this.cameras.main.setRoundPixels(true);

    // Input first, so nothing reaches the overworld while the image loads.
    this._ownIm = getInputManager() ? null : new InputManager(this);
    this._im = getInputManager() ?? this._ownIm;
    this._release = this._im.capture({ action: (action) => this.handleAction(action) });
    /** False once the scene shuts down: an image still loading then has nothing to draw into. */
    this._open = true;
    this.events.once('shutdown', this._cleanup, this);

    const grid = this._map?.grid ?? [60, 40];
    const size = this._map?.squareSize ?? 16;
    this._sq = size * MAP_SCALE;
    this._mapW = grid[0] * this._sq;
    this._mapH = grid[1] * this._sq;
    this._screen = { width: this._mapW + PAD * 2, height: this._mapH + PAD * 2 + (BAR_H + GAP) * 2 };
    this._fit();
    this.scale.on('resize', this._fit, this);
    this._backdrop = this.add.rectangle(0, 0, 1, 1, BACKDROP, 1).setOrigin(0);
    this._fitBackdrop();

    // The image is loaded the first time only; from then on it's built at once, while the scene is still creating
    // (so `sys.isActive()` is still false: closing is what `_open` tracks).
    const key = `townmap-${(this._map?.region ?? 'region').toLowerCase()}`;
    if (this.textures.exists(key) || !this._image) {
      this._build(key);
    } else {
      this.load.image(key, this._image);
      this.load.once('complete', () => { if (this._open) this._build(key); });
      this.load.start();
    }
    this.cameras.main.fadeIn(200, 0, 0, 0);
  }

  // ─── Input ─────────────────────────────────────────────────────────────────

  /** An InputManager action (any device). */
  handleAction(action) {
    if (this._closing) return;
    if (STEP[action]) {
      this.moveCursor(action);
      this._held = action;
      this._repeatAt = this.game.loop.time + REPEAT_DELAY;
    } else if (action === Action.CANCEL || action === Action.CONFIRM || action === Action.MENU) {
      this.close();
    }
  }

  update(time) {
    if (this._closing || !this._held) return;
    if (!this._im.isDown(this._held)) {
      this._held = DIRECTIONS.find(d => this._im.isDown(d)) ?? null;
      this._repeatAt = time + REPEAT_DELAY;
      return;
    }
    if (time < this._repeatAt) return;
    this._repeatAt = time + REPEAT_EVERY;
    this.moveCursor(this._held);
  }

  /** Move the cursor a square, staying on the map. */
  moveCursor(action) {
    const [dx, dy] = STEP[action];
    const grid = this._map?.grid ?? [1, 1];
    this._cursor.x = Phaser.Math.Clamp(this._cursor.x + dx, 0, grid[0] - 1);
    this._cursor.y = Phaser.Math.Clamp(this._cursor.y + dy, 0, grid[1] - 1);
    this.render();
  }

  /** Fade out, close, then tell the opener. */
  close() {
    if (this._closing) return;
    this._closing = true;
    this._release?.();
    this._release = null;
    this.cameras.main.once('camerafadeoutcomplete', () => {
      const done = this._onDone;
      this.scene.stop();
      done();
    });
    this.cameras.main.fadeOut(200, 0, 0, 0);
  }

  _cleanup() {
    this._open = false;
    this._release?.();
    this._release = null;
    this._ownIm?.destroy();
    this._ownIm = null;
    this.scale.off('resize', this._fit, this);
    this._blink?.remove();
    this._blink = null;
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  _build(key) {
    const theme = this.theme;
    const w = this._screen.width - PAD * 2;
    this._mapX = PAD;
    this._mapY = PAD + BAR_H + GAP;

    // Header: the region, and how to close.
    this._head = new Window(this, PAD, PAD, w, BAR_H, { theme });
    const hi = this._head.inner;
    const region = addText(this, hi.x, BAR_H / 2, (this._map?.region ?? '').toUpperCase(), theme, 'window',
      { size: TEXT, add: false }).setOrigin(0, 0.5);
    const hint = addText(this, w - hi.x, BAR_H / 2, `${getKeybindLabel(Action.CANCEL)} Close`, theme, 'window',
      { size: HINT, add: false }).setOrigin(1, 0.5);
    this._head.add([region, hint]);

    // The map, framed.
    this.add.rectangle(this._mapX - 1, this._mapY - 1, this._mapW + 2, this._mapH + 2).setOrigin(0)
      .setStrokeStyle(2, FRAME);
    // The whole image (`__BASE`): the Pokédex's AREA page and the quest log add cropped frames to the same texture
    // (townMapImage.js), and Phaser makes the first frame added a texture's default.
    if (this.textures.exists(key)) {
      this.add.image(this._mapX, this._mapY, key, '__BASE').setOrigin(0).setScale(MAP_SCALE);
    }

    // Footer: the name of the square under the cursor, and its landmark.
    const fy = this._mapY + this._mapH + GAP;
    this._foot = new Window(this, PAD, fy, w, BAR_H, { theme });
    const fi = this._foot.inner;
    this._nameText = addText(this, fi.x, BAR_H / 2, '', theme, 'window', { size: TEXT, add: false }).setOrigin(0, 0.5);
    this._poiText = addText(this, w - fi.x, BAR_H / 2, '', theme, 'window', { size: TEXT, add: false })
      .setOrigin(1, 0.5);
    this._foot.add([this._nameText, this._poiText]);

    this._cursorBox = this.add.rectangle(0, 0, this._sq + 4, this._sq + 4).setStrokeStyle(2, CURSOR);

    // You are here: a blinking target on the player's square (a white disc wider than the square with a red
    // centre, so it shows on a red town), above the cursor so the cursor never hides it.
    if (this._player) {
      const c = this._squareCentre(this._player.x, this._player.y);
      this._marker = this.add.container(c.x, c.y, [
        this.add.circle(0, 0, this._sq * 0.85, 0xffffff).setStrokeStyle(1.5, FRAME),
        this.add.circle(0, 0, this._sq * 0.45, MARKER),
      ]);
      this._blink = this.time.addEvent({
        delay: BLINK_MS, loop: true, callback: () => this._marker.setVisible(!this._marker.visible),
      });
    }

    this.render();
  }

  _squareCentre(x, y) {
    return { x: this._mapX + (x + 0.5) * this._sq, y: this._mapY + (y + 0.5) * this._sq };
  }

  /** Place the cursor and name its square. */
  render() {
    if (!this._cursorBox) return;
    const c = this._squareCentre(this._cursor.x, this._cursor.y);
    this._cursorBox.setPosition(c.x, c.y);
    const { name, poi } = this._map ? labelAt(this._map, this._cursor.x, this._cursor.y) : { name: '', poi: '' };
    const here = this._player && this._cursor.x === this._player.x && this._cursor.y === this._player.y;
    this._nameText.setText(here && this._player.label ? this._player.label : name);
    this._poiText.setText(poi && poi !== name ? poi : '');
  }

  // ─── Layout ────────────────────────────────────────────────────────────────

  _fit() {
    this._view = applyScreen(this.cameras.main, this.scale.width, this.scale.height, { screen: this._screen }).view;
    if (this._backdrop) this._fitBackdrop();
  }

  _fitBackdrop() {
    const v = this._view;
    this._backdrop.setPosition(v.x - 1, v.y - 1).setSize(v.width + 2, v.height + 2);
  }
}
