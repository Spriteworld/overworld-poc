import Phaser from 'phaser';
import { Window, addText, centreTextOn, ensureTexture } from '@spriteworld/battle';
import store from '../store/index.js';
import { currentWindowTheme } from './windowTheme.js';
import { duckBgm, playSfx } from './AudioManager.js';
import { KIT_SCALE } from '../objects/menus/kit.js';
import { itemIcon, markIconMissing } from '../objects/menus/itemIcon.js';
import { ASSETS_BASE } from '../battle/assetsBase.js';
import { getItemLabel, isKeyItem } from '../data/itemDefs.js';
import { gen3Caps } from '../objects/menus/kitPanel.js';

/** The game event OverworldUI shows the item-get box on: `{id, qty, done}`. Emit it through `itemGet`. */
export const ITEM_GET_EVENT = 'item-get';

/** The fanfare's SE key (worlds/_base/sounds.json: soundfx/item_get.wav, PokéRogue's item fanfare). */
export const ITEM_GET_SE = 'item_get';

/** How long the box is up and the music ducked: the fanfare is heard for about 2.03 s of its 2.36 (ms). */
export const ITEM_GET_MS = 2100;

/** A key item's fanfare (soundfx/key_item_get.mp3, PokéRogue's BW minor fanfare), so it sounds apart from the rest. */
export const KEY_ITEM_GET_SE = 'key_item_get';

/** How long a key item's box is up and the music ducked: its fanfare is heard for about 1.57 s of its 1.91 (ms). */
export const KEY_ITEM_GET_MS = 1700;

/** Which fanfare an item gets and how long its box stays up: a key item's own, or the usual one. */
export function fanfareFor(id) {
  return isKeyItem(id) ? { se: KEY_ITEM_GET_SE, ms: KEY_ITEM_GET_MS } : { se: ITEM_GET_SE, ms: ITEM_GET_MS };
}

/**
 * Things the player gets that aren't in the bag, by the flag a script sets when they get them: the flag going true
 * (cmd set_flag) plays the key-item fanfare and shows a box with the name (`keyGet`).
 */
export const FLAG_GETS = {
  has_pokedex: 'Pokédex', // Oak's lab; the pause menu shows POKéDEX from then on
};

// Logical px (× KIT_SCALE × the UI scale on screen, as the textbox).
const BOX_H = 36;
const ICON = 24;
const GAP = 6;
const TEXT = 12;
const POP_MS = 180;
const SHAKE_DEG = 9;
const SHAKE_MS = 70;
const SHAKES = 3;
const HIDE_MS = 220;
/** Above the map, below the textbox (textbox.js draws at MAX_SAFE_INTEGER - 10) so a message shown with it stays on top. */
const DEPTH = Number.MAX_SAFE_INTEGER - 20;

/**
 * The player got an item: play the fanfare (a key item has its own, `fanfareFor`) and pop a box up in the middle of the screen with the item's icon, name
 * and quantity, shake it, then shrink it away. OverworldUI listens; `done` is called once the box has gone (straight
 * away when nothing is listening, e.g. in a test), so a script can wait for it (give_item).
 * @param {Phaser.Game} game
 * @param {string} id - item id
 * @param {{qty?: number, done?: () => void}} [opts]
 */
export function itemGet(game, id, { qty = 1, done = () => {} } = {}) {
  if (!id || !game?.events?.listenerCount?.(ITEM_GET_EVENT)) {
    done();
    return;
  }
  game.events.emit(ITEM_GET_EVENT, { id, qty, done });
}

/**
 * The player got something that isn't a bag item (`FLAG_GETS`): the key-item fanfare and a box with just its name.
 * `done` as for `itemGet`.
 * @param {Phaser.Game} game
 * @param {string} name - as written, e.g. 'Pokédex'
 * @param {{done?: () => void}} [opts]
 */
export function keyGet(game, name, { done = () => {} } = {}) {
  if (!name || !game?.events?.listenerCount?.(ITEM_GET_EVENT)) {
    done();
    return;
  }
  game.events.emit(ITEM_GET_EVENT, { name, done });
}

/** What the box says: the item's name in Gen 3 caps and how many (`POTION ×2`); a key item without a count. */
export function itemGetLabel(id, qty = 1) {
  const name = gen3Caps(getItemLabel(id));
  return isKeyItem(id) ? name : `${name} ×${qty}`;
}

/**
 * Draw and run the item-get box on a UI scene (OverworldUI): the icon on the left, `itemGetLabel` beside it. Something
 * that isn't a bag item (`keyGet`: `name`, no `id`) has just its name and the key-item fanfare. A box still showing from
 * before is finished first.
 * @param {Phaser.Scene} scene
 * @param {{id?: string, qty?: number, name?: string}} item
 * @param {() => void} [done]
 * @returns {{container: Phaser.GameObjects.Container, label: Phaser.GameObjects.Text, finish: () => void}}
 */
export function showItemGet(scene, { id, qty = 1, name }, done = () => {}) {
  scene._itemGet?.finish();

  const k = KIT_SCALE * (store.state.game.uiScale ?? 1); // canvas px per logical px
  const theme = currentWindowTheme();
  // Sized to what it says, centred on the container's origin (so it pops and shakes about its middle).
  const text = id ? itemGetLabel(id, qty) : gen3Caps(name ?? '');
  const label = addText(scene, 0, 0, text, theme, 'window', { size: TEXT, add: false });
  const box = new Window(scene, 0, 0, BOX_H, BOX_H, { theme, add: false });
  const padL = box.inner.x;
  const padR = box.windowWidth - box.inner.x - box.inner.width;
  const iconW = id ? ICON + GAP : 0; // no icon for what isn't an item
  const w = Math.ceil(padL + iconW + label.displayWidth + padR);
  box.resize(w, BOX_H);
  box.setPosition(-Math.round(w / 2), -BOX_H / 2);
  const left = box.x + padL;
  const icon = new Phaser.GameObjects.Image(scene, left + ICON / 2, 0, '__DEFAULT').setVisible(false);
  label.setOrigin(0, 0).setX(left + iconW);
  centreTextOn(label, 0, { scene, theme, style: 'window', size: TEXT });
  const container = scene.add.container(0, 0, [box, icon, label]).setDepth(DEPTH).setScrollFactor(0);
  const place = () => container.setPosition(Math.round(scene.scale.width / 2), Math.round(scene.scale.height * 0.4));
  place();
  scene.scale.on('resize', place);

  // The icon at whole canvas px per art px, as the bag draws it.
  const show = (key) => {
    if (!icon.scene || !scene.textures.exists(key)) return;
    const src = scene.textures.get(key).getSourceImage();
    icon.setTexture(key).setVisible(true)
      .setScale(Math.max(1, Math.floor((ICON * k) / Math.max(src.width ?? ICON, src.height ?? ICON))) / k);
  };
  const tex = itemIcon(id);
  const fallback = itemIcon('question_mark');
  const failed = (file) => {
    if (!id || file?.key !== tex.key) return;
    scene.load.off('loaderror', failed);
    markIconMissing(id);
    if (ensureTexture(scene, fallback, { basePath: ASSETS_BASE, done: show })) show(fallback.key);
  };
  if (id) {
    if (!scene.textures.exists(tex.key) && scene.load?.on) {
      scene.load.on('loaderror', failed);
      scene.load.once(`filecomplete-image-${tex.key}`, () => scene.load.off('loaderror', failed));
    }
    if (ensureTexture(scene, tex, { basePath: ASSETS_BASE, done: show })) show(tex.key);
  }

  const fanfare = id ? fanfareFor(id) : { se: KEY_ITEM_GET_SE, ms: KEY_ITEM_GET_MS };
  playSfx(scene, fanfare.se);
  duckBgm(scene, fanfare.ms);

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    scene.tweens.killTweensOf(container);
    scene.time.removeEvent(hideAt);
    scene.scale.off('resize', place);
    scene.load?.off?.('loaderror', failed);
    container.destroy();
    if (scene._itemGet === handle) scene._itemGet = null;
    done();
  };

  // Pop in, shake, and at the end shrink away.
  container.setScale(0);
  scene.tweens.chain({
    targets: container,
    tweens: [
      { scale: k, duration: POP_MS, ease: 'Back.Out' },
      { angle: { from: -SHAKE_DEG, to: SHAKE_DEG }, duration: SHAKE_MS, yoyo: true, repeat: SHAKES, ease: 'Sine.InOut' },
      { angle: 0, duration: SHAKE_MS / 2 },
    ],
  });
  const hideAt = scene.time.delayedCall(fanfare.ms - HIDE_MS, () => {
    scene.tweens.killTweensOf(container);
    container.setAngle(0);
    scene.tweens.add({ targets: container, scale: 0, alpha: 0, duration: HIDE_MS, ease: 'Back.In', onComplete: finish });
  });

  const handle = { container, label, finish };
  scene._itemGet = handle;
  return handle;
}
