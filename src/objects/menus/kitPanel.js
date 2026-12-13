import Phaser from 'phaser';
import {
  Window, Menu, addText, centreTextOn, capsInk, capsCentreY, scrollTop, ensureTexture, PARTY_METRICS,
} from '@spriteworld/battle';
import { ASSETS_BASE } from '../../battle/assetsBase.js';
import { SX, SY, SW, SH } from './layout.js';
import { KIT_SCALE } from './kit.js';

/**
 * The sub panel's screens drawn with battle's UI kit, as the POKéMON screen and the Pokédex: one container at
 * KIT_SCALE holding kit windows laid out in logical px, so every screen follows the window theme (MenuThemes.md
 * "What uses the kit"). The bag, the trainer screen, the options, ONLINE and DEBUG share the pieces here: a pager
 * (◄ NAME ► with a pip per page), a list with a highlight bar, a keys box and a message box along the bottom.
 */

/** Logical px the screens keep clear inside the sub panel's frame (as the POKéMON screen). */
export const INSET = 4;
/** The sub panel in logical px. */
export const PANEL = Object.freeze({ x: INSET, y: INSET, width: SW / KIT_SCALE - INSET * 2, height: SH / KIT_SCALE - INSET * 2 });
/** An open page's icon in an icon row (`iconRow`, the pager's): the bag's pocket tiles are 14 art px. */
export const ICON_ROW_OPEN = 14;
/** The message box: two lines of the prompt's text. */
export const MESSAGE_H = 42;
/** A tab strip's height (`KitPanel.tabs`). */
export const TAB_H = 24;

/**
 * The column layout (logical px): a pager, a card and a keys box down the left, as wide as the POKéMON screen's
 * cards, a list on the right where its detail pane goes, the message box along the bottom, and a small menu's
 * place over the message box's right end (as the POKéMON screen's action menu). The windows reach the rect's edges
 * as the message box does, `pad` apart.
 * @param {{x: number, y: number, width: number, height: number}} [rect]
 * @param {{menuRows?: number, hintsHeight?: number, pagerHeight?: number}} [opts]
 */
export function columnLayout(rect = PANEL, { menuRows = 3, hintsHeight = 44, pagerHeight = 40 } = {}) {
  const { pad, menuWidth, menuRow } = PARTY_METRICS;
  const left = Math.round(Math.max(132, Math.min(200, rect.width * 0.4)));
  const top = rect.y;
  const bottom = rect.y + rect.height - MESSAGE_H - pad;
  const x = rect.x;
  const pager = { x, y: top, width: left, height: pagerHeight };
  const hints = { x, y: bottom - hintsHeight, width: left, height: hintsHeight };
  // pagerHeight 0: no pager (a tab strip over the whole layout instead), the card from the top.
  const cardY = pagerHeight ? pager.y + pager.height + pad : top;
  const card = { x, y: cardY, width: left, height: hints.y - pad - cardY };
  const listX = x + left + pad;
  const list = { x: listX, y: top, width: rect.x + rect.width - listX, height: bottom - top };
  const message = { x: rect.x, y: rect.y + rect.height - MESSAGE_H, width: rect.width, height: MESSAGE_H };
  const menuHeight = menuRows * menuRow + 10;
  const menu = { x: rect.x + rect.width - menuWidth - 2, y: rect.y + rect.height - menuHeight - 2, width: menuWidth, height: menuHeight };
  return { pager, card, hints, list, message, menu };
}

/** Colour `a` moved `t` (0–1) of the way to colour `b` (0xrrggbb numbers). */
export function mixColor(a, b, t) {
  const ch = (shift) => {
    const x = (a >> shift) & 0xff;
    const y = (b >> shift) & 0xff;
    return Math.round(x + (y - x) * t) << shift;
  };
  return ch(16) | ch(8) | ch(0);
}

/** How far the cursor row's bar is pulled from the theme's highlight towards the text colour: fill, then edge. */
export const CURSOR_BAR_MIX = Object.freeze({ fill: 0.18, edge: 0.55 });

/** Text as the Gen 3 menus show it: capitals, with POKé's é kept small. */
export function gen3Caps(label) {
  return String(label ?? '').toUpperCase().replace(/É/g, 'é');
}

/** A map's scene key as words: `KantoPalletTown` → `KANTO PALLET TOWN`; '—' for none. */
export function mapLabel(key) {
  if (!key) return '—';
  return gen3Caps(String(key)
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2'));
}

/**
 * One build of a kit screen: the container and the theme, and the pieces drawn into it. Make a new one per build
 * (after `menu._clearSubTexts()`, which destroys the last).
 */
export class KitPanel {
  /** @param {object} menu - the PauseMenu (scene, theme, reg) */
  constructor(menu) {
    this.menu = menu;
    this.scene = menu.scene;
    this.theme = menu.theme;
    this.root = new Phaser.GameObjects.Container(this.scene, SX, SY).setScale(KIT_SCALE);
    menu.reg(this.root);
  }

  /** True while this build is on screen (a texture that loads later draws only then). */
  get live() {
    return !!this.root.scene;
  }

  add(obj) {
    this.root.add(obj);
    return obj;
  }

  text(x, y, str, style, { size, ...opts } = {}) {
    return this.add(addText(this.scene, x, y, str, this.theme, style, { size, add: false, ...opts }));
  }

  /** A text centred on the line cy (`originX` 1 right-aligns at x, 0.5 centres). */
  textOn(x, cy, str, style, { size, own = false, originX = 0, ...opts } = {}) {
    const t = this.text(x, 0, str, style, { size, ...opts }).setOrigin(originX, 0);
    return centreTextOn(t, cy, { scene: this.scene, theme: this.theme, style, size, own });
  }

  /** A kit window on r ('menu', 'info', 'message' or the default role). */
  window(r, role) {
    return this.add(new Window(this.scene, r.x, r.y, r.width, r.height, { theme: this.theme, role, add: false }));
  }

  graphics() {
    return this.add(new Phaser.GameObjects.Graphics(this.scene));
  }

  /** A colour from the theme's text colour for a style (`#rrggbb` → number). */
  ink(style) {
    const css = this.theme.text?.[style]?.color ?? '#484848';
    return Number.parseInt(css.slice(1), 16);
  }

  /** Canvas pixels per logical px: the camera's zoom times the container's scale. */
  canvasScale() {
    const m = this.root.getWorldTransformMatrix?.();
    const own = m ? Math.hypot(m.a, m.b) : KIT_SCALE;
    const zoom = this.scene.cameras?.main?.zoom ?? 1;
    return (own > 0 ? own : KIT_SCALE) * (zoom > 0 ? zoom : 1);
  }

  /**
   * Pixel art centred on (cx, cy), at the most whole canvas pixels per art pixel that keep it within `size`
   * logical px (`frame` crops a sheet to its first `frame.width` × `frame.height`). Loaded first when the scene
   * doesn't have it; `fallback` is drawn instead when it can't be, and `onMissing` told.
   * @param {{key: string, path: string}} tex
   */
  art(tex, cx, cy, size, { fallback = null, onMissing = null, frame = null } = {}) {
    const { scene } = this;
    const img = this.add(new Phaser.GameObjects.Image(scene, cx, cy, '__DEFAULT').setVisible(false));
    const show = (key) => {
      if (!img.scene || !this.live || !scene.textures.exists(key)) return;
      img.setTexture(key, frame ? 0 : undefined).setVisible(true);
      const src = scene.textures.get(key)?.getSourceImage?.();
      const w = frame?.width ?? src?.width ?? 24;
      const h = frame?.height ?? src?.height ?? 24;
      if (frame) img.setCrop(0, 0, w, h).setDisplayOrigin(w / 2, h / 2);
      const k = this.canvasScale();
      img.setScale(Math.max(1, Math.floor((size * k) / Math.max(w, h))) / k);
    };
    if (fallback && scene.load?.on && !scene.textures.exists(tex.key)) {
      const failed = (file) => {
        if (file?.key !== tex.key) return;
        scene.load.off('loaderror', failed);
        onMissing?.(tex);
        if (ensureTexture(scene, fallback, { basePath: ASSETS_BASE, done: show })) show(fallback.key);
      };
      scene.load.on('loaderror', failed);
      scene.load.once(`filecomplete-image-${tex.key}`, () => scene.load.off('loaderror', failed));
    }
    if (ensureTexture(scene, tex, { basePath: ASSETS_BASE, done: show })) show(tex.key);
    return img;
  }

  /** A row of pips centred on cx: the `index`th filled, or each that `index(i)` says (the badges). */
  pips(cx, y, count, index, { size = 6, gap = 5 } = {}) {
    const filled = typeof index === 'function' ? index : i => i === index;
    const span = count * size + (count - 1) * gap;
    const x0 = Math.round(cx - span / 2);
    const g = this.graphics();
    for (let i = 0; i < count; i++) {
      const x = x0 + i * (size + gap);
      if (filled(i)) g.fillStyle(this.ink('window'), 1).fillRect(x, y, size, size);
      else {
        g.fillStyle(this.theme.colors.highlight, 1).fillRect(x, y, size, size)
          .lineStyle(1, this.ink('windowDim'), 1).strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
      }
    }
    return g;
  }

  /**
   * A row of icons centred on (cx, cy), one per page: the open one (`index`) `open` px, the rest `other` px, as
   * `icon(i, isOpen)` gives them (the bag's pockets).
   * @param {(i: number, isOpen: boolean) => {key: string, path: string}} icon
   */
  iconRow(cx, cy, count, index, icon, { open = ICON_ROW_OPEN, other = 10, gap = 4 } = {}) {
    const span = open + (count - 1) * (other + gap);
    let x = Math.round(cx - span / 2);
    for (let i = 0; i < count; i++) {
      const size = i === index ? open : other;
      this.art(icon(i, i === index), x + size / 2, cy, size);
      x += size + gap;
    }
  }

  /**
   * ◄ LABEL ►, and under it a pip per page with this one filled (DEBUG's tabs) or, given `icons`, an icon per page
   * with this one's in colour (the bag's pockets: `iconRow`, as tall as the pager is made for it).
   * @param {{icons?: (i: number, isOpen: boolean) => {key: string, path: string}}} [opts]
   */
  pager(r, label, index, count, { icons = null } = {}) {
    const inner = this.window(r).inner;
    const line = r.y + inner.y + 7;
    this.textOn(r.x + inner.x, line, '◄', 'window', { size: 10, own: true });
    this.textOn(r.x + inner.x + inner.width, line, '►', 'window', { size: 10, own: true, originX: 1 });
    this.textOn(r.x + r.width / 2, line, label, 'window', { size: 12, originX: 0.5 });
    if (icons) this.iconRow(r.x + r.width / 2, r.y + inner.y + inner.height - ICON_ROW_OPEN / 2, count, index, icons);
    else this.pips(r.x + r.width / 2, r.y + inner.y + inner.height - 7, count, index);
  }

  /**
   * A tab strip (`TAB_H` tall): each label in an equal cell, the open one on the cursor bar. `focused` (the cursor
   * on the strip, `TabCursor.onTabs`) puts the theme's cursor before the open tab and ◄ ► at the strip's ends;
   * without it the other tabs are dim.
   * @param {object} r
   * @param {string[]} labels - drawn as they are (pass them through gen3Caps first)
   * @param {{open: number, focused: boolean}} opts
   */
  tabs(r, labels, { open, focused }) {
    const inner = this.window(r).inner;
    const cy = r.y + inner.y + inner.height / 2;
    const left = r.x + inner.x + 12;
    const cell = (inner.width - 24) / labels.length;
    const g = this.graphics();
    labels.forEach((name, i) => {
      const isOpen = i === open;
      const mid = left + cell * (i + 0.5);
      if (isOpen) this.cursorBar(g, Math.round(left + cell * i + 2), r.y + inner.y + 1, Math.round(cell - 4), inner.height - 2);
      const style = isOpen ? 'windowSelected' : focused ? 'window' : 'windowDim';
      const label = this.textOn(mid, cy, name, style, { size: 12, originX: 0.5 });
      if (isOpen && focused) {
        this.textOn(Math.round(mid - label.displayWidth / 2 - 10), cy, this.theme.cursor.char, 'window', { size: 10, own: true });
      }
    });
    if (focused) {
      this.textOn(r.x + inner.x + 2, cy, '◄', 'window', { size: 10, own: true });
      this.textOn(r.x + inner.x + inner.width - 2, cy, '►', 'window', { size: 10, own: true, originX: 1 });
    }
  }

  /** The keys, a line each, dim. */
  hints(r, lines) {
    const inner = this.window(r).inner;
    const step = inner.height / lines.length;
    lines.forEach((s, i) => this.textOn(r.x + inner.x + 2, r.y + inner.y + step * (i + 0.5), s, 'windowDim', { size: 9 }));
  }

  /**
   * The message box with up to two lines; one line sits on the box's middle, as the POKéMON screen's prompt.
   * `reserve` keeps that many px clear at the right end (a menu over it).
   */
  message(r, text, { reserve = 0 } = {}) {
    const msg = this.window(r, 'message');
    const size = PARTY_METRICS.promptSize;
    const wrap = msg.inner.width - 4 - (reserve ? reserve + 4 : 0);
    const oneLine = Math.round(capsCentreY(capsInk(this.scene, this.theme, 'message', size), r.height, msg.inner.y));
    const t = this.text(r.x + msg.inner.x + 2, r.y + msg.inner.y + 1, text, 'message', { size, wrap });
    if (t.displayHeight <= size * 1.6) t.setY(r.y + oneLine);
    return t;
  }

  /**
   * A scrolling list in a window: the cursor row on a highlight bar with the theme's cursor before it, ▲ ▼ when
   * there is more. `draw(entry, row)` draws an entry's row: `row` is `{x, right, cy, top, on, style}` (x the text's
   * left edge, right its right edge, style 'windowSelected' on the cursor row). A header entry (`header: true`) is
   * drawn dim and never has the cursor. Returns the first row shown.
   * @param {object} r
   * @param {object[]} entries
   * @param {{cursor: number, top?: number, rowHeight?: number, role?: string, idle?: boolean, empty?: string,
   *   draw: Function, header?: Function}} opts - idle: the cursor dimmed (a menu over the list has the input)
   */
  list(r, entries, { cursor, top = 0, rowHeight = 18, role = 'menu', idle = false, empty = 'NOTHING HERE', draw }) {
    const inner = this.window(r, role).inner;
    const visible = Math.max(1, Math.floor(inner.height / rowHeight));
    const first = Math.max(0, Math.min(scrollTop(cursor, top, visible), entries.length - visible));
    if (entries.length === 0) {
      this.textOn(r.x + r.width / 2, r.y + r.height / 2, empty, 'windowDim', { size: 12, originX: 0.5 });
      return 0;
    }
    const x0 = r.x + inner.x + 8;
    const right = r.x + inner.x + inner.width - 4;
    const inset = Math.floor((inner.height - visible * rowHeight) / 2);
    const g = this.graphics();
    for (let i = first; i < Math.min(entries.length, first + visible); i++) {
      const entry = entries[i];
      const rowTop = r.y + inner.y + inset + (i - first) * rowHeight;
      const cy = rowTop + rowHeight / 2;
      if (entry?.header) {
        this.textOn(x0 - 4, cy, entry.label, 'windowDim', { size: 10 });
        continue;
      }
      const on = i === cursor;
      if (on) {
        this.cursorBar(g, x0 + 2, rowTop + 1, right - x0, rowHeight - 2);
        this.textOn(x0 - 8, cy, this.theme.cursor.char, idle ? 'windowDim' : 'window', { size: 10, own: true });
      }
      draw(entry, { x: x0 + 6, right, cy, top: rowTop, on, style: on ? 'windowSelected' : 'window' });
    }
    if (first > 0) this.text(r.x + r.width - 10, r.y + inner.y - 4, '▲', 'window', { size: 8 });
    if (first + visible < entries.length) this.text(r.x + r.width - 10, r.y + inner.y + inner.height - 6, '▼', 'window', { size: 8 });
    return first;
  }

  /**
   * The cursor row's bar: the theme's highlight pulled towards the text colour so it stands out on the window, with
   * an edge darker (on a dark theme, lighter) still.
   */
  cursorBar(g, x, y, width, height) {
    const ink = this.ink('window');
    const base = this.theme.colors.highlight;
    g.fillStyle(mixColor(base, ink, CURSOR_BAR_MIX.fill), 1).fillRect(x, y, width, height);
    g.lineStyle(1, mixColor(base, ink, CURSOR_BAR_MIX.edge), 1).strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    return g;
  }

  /** A kit Menu on r (logical px) with the cursor on `index`, as the POKéMON screen's action menu. */
  menuOn(r, items, index, { textSize = 11, rowHeight = PARTY_METRICS.menuRow } = {}) {
    const menu = new Menu(this.scene, r, {
      theme: this.theme, input: null, cancel: false, items: [...items], rowHeight, textSize,
    });
    this.scene.children?.remove?.(menu);
    menu.setIndex(index);
    return this.add(menu);
  }

  /** A bar `fraction` full (0–1), outlined, as the option's volume. */
  bar(x, cy, width, fraction, { height = 6 } = {}) {
    const y = Math.round(cy - height / 2);
    const g = this.graphics();
    g.fillStyle(this.theme.colors.highlight, 1).fillRect(x, y, width, height);
    const fill = Math.round((width - 2) * Math.max(0, Math.min(1, fraction)));
    if (fill > 0) g.fillStyle(this.ink('window'), 1).fillRect(x + 1, y + 1, fill, height - 2);
    g.lineStyle(1, this.ink('windowDim'), 1).strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    return g;
  }
}
