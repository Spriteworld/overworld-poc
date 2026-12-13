import Phaser from 'phaser';
import {
  Window, addText, centreTextOn, capsInk, capsCentreY, scrollTop, hpColor, partyLayout, PARTY_METRICS,
  pokemonSprite, pokemonIcon, ballSprite, typeIcon, ensureTexture, iconScale, outlinedTexture, placeIconOnInk, inkCentre, inkBox,
} from '@spriteworld/battle';
import { gameState } from '@Data/gameState.js';
import { getDex } from '@Data/dex.js';
import { getGameDef } from '@Data/gameDef.js';
import { MAP_REGISTRY, TOWN_MAPS } from '@/worlds/registry.js';
import { gameGeneration } from '@Utilities/monInfo.js';
import { ASSETS_BASE } from '../../battle/assetsBase.js';
import { SX, SY, SW, SH } from './layout.js';
import { KIT_SCALE } from './kit.js';
import {
  dexEntries, dexNumber, dexName, baseStatRows, entryInfoRows, evolutionRows, learnsetRows,
} from './pokedexData.js';
import { areaMarks, encounterIndex, speciesAreas, townMapBounds } from './pokedexArea.js';

/** The detail pages, in order (◄ / ► change them). */
export const DEX_PAGES = Object.freeze(['stats', 'info', 'moves', 'area', 'evolutions']);
/** The pages a seen entry keeps back until one is caught. */
export const CAUGHT_PAGES = Object.freeze(['moves', 'evolutions']);
const PAGE_LABELS = { stats: 'STATS', info: 'INFO', moves: 'MOVES', area: 'AREA', evolutions: 'EVOLUTIONS' };

/** Logical px kept clear inside the sub panel's frame (as the POKéMON screen). */
const INSET = 4;
/** A list row's height (logical px). */
const ROW = 16;
/**
 * The AREA page's marks: a dark red at `AREA_ALPHA` over the map, fading to `AREA_ALPHA_LOW` and back,
 * `AREA_FLASH_MS` each way. Dark so it shows on the red town blocks as well as the land and sea.
 */
const AREA_MARK = 0x980010;
const AREA_ALPHA = 0.75;
const AREA_ALPHA_LOW = 0.3;
const AREA_FLASH_MS = 1000;

// Where each species is met: built from every registered map's encounter tables the first time the AREA page
// shows, and again only if more maps register.
let _areaIndex = null;
let _areaMapCount = -1;
function areaIndex() {
  const count = Object.keys(MAP_REGISTRY).length;
  if (!_areaIndex || _areaMapCount !== count) {
    _areaIndex = encounterIndex(MAP_REGISTRY);
    _areaMapCount = count;
  }
  return _areaIndex;
}
/** The base stat a full bar stands for. */
const STAT_BAR_MAX = 180;
/** A MOVES row's height (logical px). */
const MOVE_ROW = 14;
/** An AREA place row's height (logical px). */
const AREA_ROW = 10;
/** The keys, by what has focus. */
const HINTS = { list: 'Z VIEW   ▲▼ POKéMON   X BACK', entry: '◄► PAGE   ▲▼ SCROLL   X BACK' };

/**
 * The pause menu's POKéDEX: drawn with battle's UI kit in the POKéMON screen's frame (`partyLayout`), so it
 * follows the window theme like the party screen and the summary. The list window sits where the party cards are
 * (the theme's cursor, number, a ball when caught, icon, name); the entry window where the detail pane is (front
 * sprite on an info card, number and name, types, then a tab bar over STATS / INFO / MOVES / AREA / EVOLUTIONS);
 * the message box shows the seen / owned counts and the keys.
 *
 * The list has focus first: ▲▼ move the cursor and the entry pane shows the cursor entry. Z on a seen entry gives
 * the entry focus: ◄► change the page and ▲▼ scroll a page longer than the pane (MOVES, AREA's places); X gives the
 * list focus back.
 *
 * Laid out in logical px in a container at KIT_SCALE. OverworldUI's InputManager drives it through PauseMenu:
 * ▲ / ▼ `nav`, ◄ / ► `tabNav`, Z `confirm`, X `back`.
 */
export default class PokedexScreen {
  constructor(menu) {
    this.menu    = menu;
    /** The cursor entry (0-based) and the first row shown. */
    this.cursor  = 0;
    this.top     = 0;
    /** The detail page (index into DEX_PAGES). */
    this.page    = 0;
    /** What ▲▼ move: the list's cursor ('list') or the page's rows ('entry'). */
    this.focus   = 'list';
    /** The page's first row shown, and the most it can be (set as the page is drawn). */
    this.scroll  = 0;
    this._scrollMax = 0;
    this.entries = null;
    this._source = null;
  }

  /** The cursor entry. */
  get selected() {
    return this.entries?.[this.cursor] ?? null;
  }

  reset() {
    this.cursor = 0;
    this.top    = 0;
    this.page   = 0;
    this.focus  = 'list';
    this.scroll = 0;
  }

  // ─── Navigation ──────────────────────────────────────────────────────────

  /** ▲▼: the list's cursor, or with the entry focused its page's rows. */
  nav(dir) {
    this._loadEntries();
    if (!this.entries.length) return;
    if (this.focus === 'entry') {
      const scroll = Math.max(0, Math.min(this._scrollMax, this.scroll + dir));
      if (scroll === this.scroll) return;
      this.scroll = scroll;
    } else {
      const cursor = Math.max(0, Math.min(this.entries.length - 1, this.cursor + dir));
      if (cursor === this.cursor) return;
      this.cursor = cursor;
      this.scroll = 0;
    }
    this.rebuild();
  }

  /** ◄►: the page, with the entry focused. */
  tabNav(dir) {
    if (this.focus !== 'entry') return;
    const n = DEX_PAGES.length;
    this.page = (this.page + dir + n) % n;
    this.scroll = 0;
    this.rebuild();
  }

  /** Z: focus the cursor entry's pages, when it has been seen. */
  confirm() {
    const entry = this.selected;
    if (this.focus === 'entry' || !entry || !gameState.pokedex[entry.nat_dex_id]?.seen) return;
    this.focus = 'entry';
    this.scroll = 0;
    this.rebuild();
  }

  /**
   * X: back from the entry's pages to the list.
   * @returns {boolean} true when it did; false when the list had focus, so the Pokédex closes
   */
  back() {
    if (this.focus !== 'entry') return false;
    this.focus = 'list';
    this.scroll = 0;
    this.rebuild();
    return true;
  }

  /** The listed entries: the regional Pokédex, or every species once the national_dex flag is set. */
  _loadEntries() {
    const national = !!gameState.gameFlags?.national_dex;
    const dex = getDex();
    if (this.entries && this._source?.dex === dex && this._source.national === national) return;
    this.entries = dexEntries(dex, national);
    this._source = { dex, national };
    this.cursor = Math.max(0, Math.min(this.entries.length - 1, this.cursor));
  }

  // ─── Build ───────────────────────────────────────────────────────────────

  rebuild() {
    this.menu._clearSubTexts();
    this.build();
  }

  build() {
    this._loadEntries();
    const { scene } = this.menu;
    const root = new Phaser.GameObjects.Container(scene, SX, SY).setScale(KIT_SCALE);
    this.menu.reg(root);
    this._root = root;
    this._theme = this.menu.theme;
    const rect = { x: INSET, y: INSET, width: SW / KIT_SCALE - INSET * 2, height: SH / KIT_SCALE - INSET * 2 };
    const L = partyLayout(rect);
    this._list({ x: L.cards[0].x, y: L.pane.y, width: L.cardSize.width, height: L.pane.height });
    this._entry(L.pane);
    this._message(L.message);
  }

  /** Add a game object to the screen. */
  _add(obj) {
    this._root.add(obj);
    return obj;
  }

  /** A themed text with its top-left at (x, y). */
  _text(x, y, str, style, { size, ...opts }) {
    return this._add(addText(this.menu.scene, x, y, str, this._theme, style, { size, add: false, ...opts }));
  }

  /** A text centred on the line cy (`own`: on a symbol's own ink; `originX` 1 right-aligns at x, 0.5 centres). */
  _textOn(x, cy, str, style, { size, own = false, originX = 0, ...opts }) {
    const t = this._text(x, 0, str, style, { size, ...opts }).setOrigin(originX, 0);
    return centreTextOn(t, cy, { scene: this.menu.scene, theme: this._theme, style, size, own });
  }

  /** Canvas pixels per logical px: the camera's zoom times the containers' scale. */
  _canvasScale() {
    const m = this._root.getWorldTransformMatrix?.();
    const own = m ? Math.hypot(m.a, m.b) : KIT_SCALE;
    const zoom = this.menu.scene.cameras?.main?.zoom ?? 1;
    return (own > 0 ? own : KIT_SCALE) * (zoom > 0 ? zoom : 1);
  }

  /**
   * Pixel art with its drawn part centred on (cx, cy) (a Pokémon icon's sits low in its image), about `size` px
   * across at a whole number of canvas pixels per art pixel (and no taller than `fit`), loaded first when the scene
   * doesn't have it. `times` multiplies that whole number, as far as the drawn part still fits `inkFit` px.
   */
  _art(tex, cx, cy, size, fit = size, { times = 1, inkFit = null } = {}) {
    const { scene } = this.menu;
    const root = this._root;
    const img = this._add(new Phaser.GameObjects.Image(scene, cx, cy, '__DEFAULT').setVisible(false));
    const show = () => {
      if (!img.scene || this._root !== root) return;
      const ink = inkCentre(scene, tex.key);
      img.setTexture(tex.key).setOrigin(ink.x, ink.y).setVisible(true);
      const src = scene.textures.get(tex.key)?.getSourceImage?.();
      const k = this._canvasScale();
      let px = Math.round(iconScale(src, size, fit, k) * k) * times;
      if (inkFit && src?.width && src?.height) {
        const box = inkBox(scene, tex.key);
        const drawn = Math.max(box.width * src.width, box.height * src.height);
        px = Math.max(1, Math.min(px, Math.floor((inkFit * k) / drawn)));
      }
      img.setScale(px / k);
    };
    if (ensureTexture(scene, tex, { basePath: ASSETS_BASE, done: show })) show();
    return img;
  }

  /** A type's icon (outlined, so a dark one reads on a dark window) in a size × size box at (x, top). */
  _typeIcon(type, x, top, size) {
    const { scene } = this.menu;
    const key = typeIcon(type).key;
    if (!scene.textures.exists(key)) return;
    scene.textures.get(key)?.setFilter?.(Phaser.Textures.FilterMode.LINEAR);
    placeIconOnInk(this._add(new Phaser.GameObjects.Image(scene, 0, 0, outlinedTexture(scene, key))), key, x, top, size);
  }

  // ─── List ────────────────────────────────────────────────────────────────

  _list(r) {
    const { scene } = this.menu;
    const theme = this._theme;
    const win = this._add(new Window(scene, r.x, r.y, r.width, r.height, { theme, role: 'menu', add: false }));
    const inner = win.inner;
    const entries = this.entries;
    const visible = Math.max(1, Math.floor(inner.height / ROW));
    this.top = Math.max(0, Math.min(scrollTop(this.cursor, this.top, visible), entries.length - visible));
    const national = this._source.national;
    const x0 = r.x + inner.x + 8;
    const inset = Math.floor((inner.height - visible * ROW) / 2);
    for (let i = this.top; i < Math.min(entries.length, this.top + visible); i++) {
      const entry = entries[i];
      const record = gameState.pokedex[entry.nat_dex_id];
      const cy = r.y + inner.y + inset + (i - this.top) * ROW + ROW / 2;
      const on = i === this.cursor;
      const style = on ? 'windowSelected' : record?.seen ? 'window' : 'windowDim';
      if (on) this._textOn(x0 - 8, cy, theme.cursor.char, this.focus === 'list' ? 'window' : 'windowDim', { size: 10, own: true });
      this._textOn(x0, cy, dexNumber(entry, i, national).slice(3), on ? 'windowSelected' : 'windowDim', { size: 10 });
      if (record?.caught) this._art(ballSprite('poke_ball'), x0 + 22, cy, 9);
      this._art(pokemonIcon(record?.seen ? entry.nat_dex_id : 0), x0 + 40, cy, 22, ROW + 4);
      this._textOn(x0 + 52, cy, dexName(entry, record?.seen), style, { size: 12 });
    }
    // More above / below, where the kit's Menu puts its markers.
    if (this.top > 0) this._text(r.width + r.x - 10, r.y + inner.y - 4, '▲', 'window', { size: 8 });
    if (this.top + visible < entries.length) this._text(r.width + r.x - 10, r.y + inner.y + inner.height - 6, '▼', 'window', { size: 8 });
  }

  // ─── Entry ───────────────────────────────────────────────────────────────

  _entry(pane) {
    const { scene } = this.menu;
    const theme = this._theme;
    const win = this._add(new Window(scene, pane.x, pane.y, pane.width, pane.height, { theme, add: false }));
    const entry = this.selected;
    this._scrollMax = 0;
    if (!entry) return;
    const pi = win.inner;
    const px = pane.x + pi.x;
    const py = pane.y + pi.y;
    const pw = pi.width;
    const record = gameState.pokedex[entry.nat_dex_id];
    const seen = !!record?.seen;

    // ── Header: the sprite on an info card; number and name, then types ──
    const CARD = 72;
    this._add(new Window(scene, px, py, CARD, CARD, { theme, role: 'info', add: false }));
    // Twice the summary's sprite, as far as its drawn part fits the card.
    this._art(pokemonSprite(seen ? entry.nat_dex_id : 0), px + CARD / 2, py + CARD / 2, 64, 64, { times: 2, inkFit: CARD - 8 });
    const hx = px + CARD + 6;
    const nameLine = py + 24;
    const number = this._textOn(hx, nameLine, dexNumber(entry, this.cursor, this._source.national), 'windowDim', { size: 10 });
    this._textOn(hx + number.displayWidth + 6, nameLine, dexName(entry, seen), 'window', { size: 13 });
    if (seen) {
      let tx = hx;
      const size = 11;
      const line = py + 44;
      for (const type of entry.types ?? []) {
        this._typeIcon(type, tx, Math.round(line - size / 2), size);
        const label = this._textOn(tx + size + 3, line, String(type).toUpperCase(), 'window', { size: 10 });
        tx += size + 3 + label.displayWidth + 8;
      }
    }

    const tabs = { x: px, y: py + CARD + 6, width: pw, height: 16 };
    const pageTop = tabs.y + tabs.height + 4;
    const page = { x: px + 2, y: pageTop, width: pw - 4, height: py + pi.height - pageTop - 2 };
    if (!seen) {
      this._textOn(page.x + page.width / 2, page.y + page.height / 2 - 12, 'NOT YET SEEN', 'windowDim', { size: 12, originX: 0.5 });
      return;
    }

    // ── Tab bar (the summary's), each tab as wide as its label plus an equal share of the rest ──
    const g = this._add(new Phaser.GameObjects.Graphics(scene));
    const labels = DEX_PAGES.map((p, i) => this._textOn(0, tabs.y + (tabs.height - 2) / 2, PAGE_LABELS[p],
      i === this.page ? 'windowSelected' : 'windowDim', { size: 10, originX: 0.5 }));
    const spare = (tabs.width - labels.reduce((sum, t) => sum + t.displayWidth, 0)) / DEX_PAGES.length;
    let x = tabs.x;
    labels.forEach((label, i) => {
      const tabW = label.displayWidth + spare;
      const on = i === this.page;
      // The tab's highlight shows the pages have focus.
      if (on && this.focus === 'entry') g.fillStyle(theme.colors.highlight, 1).fillRect(x + 1, tabs.y, tabW - 2, tabs.height);
      g.fillStyle(on ? theme.colors.exp : theme.colors.hpBack, 1).fillRect(x + 1, tabs.y + tabs.height - 2, tabW - 2, 2);
      label.setX(Math.round(x + tabW / 2));
      x += tabW;
    });

    const which = DEX_PAGES[this.page];
    if (CAUGHT_PAGES.includes(which) && !record?.caught) {
      this._textOn(page.x + page.width / 2, page.y + page.height / 2 - 12, 'NOT YET CAUGHT', 'windowDim', { size: 12, originX: 0.5 });
      return;
    }
    if (which === 'stats') this._stats(entry, page, g);
    else if (which === 'info') this._info(entry, page);
    else if (which === 'moves') this._moves(entry, page);
    else if (which === 'area') this._area(entry, page);
    else this._evolutions(entry, page, g);
  }

  /** STATS: each base stat with a bar, then the total. */
  _stats(entry, page, g) {
    const theme = this._theme;
    const { rows, total } = baseStatRows(entry, gameGeneration());
    const row = Math.min(20, Math.floor(page.height / (rows.length + 1)));
    const size = 11;
    const valueRight = page.x + Math.round(page.width * 0.5);
    const barX = valueRight + 8;
    const barW = page.x + page.width - barX;
    rows.forEach(({ label, value }, i) => {
      const cy = page.y + i * row + Math.round(row / 2);
      this._textOn(page.x, cy, label, 'windowDim', { size });
      this._textOn(valueRight, cy, String(value), 'window', { size, originX: 1 });
      const ratio = Math.min(1, value / STAT_BAR_MAX);
      g.fillStyle(theme.colors.hpBack, 1).fillRect(barX, cy - 1.5, barW, 3);
      const fill = Math.round(barW * ratio);
      if (fill > 0) g.fillStyle(hpColor(theme, ratio), 1).fillRect(barX, cy - 1.5, fill, 3);
    });
    const ty = page.y + rows.length * row;
    g.fillStyle(theme.colors.hpBack, 1).fillRect(page.x, ty + 1, page.width, 1);
    const cy = ty + Math.round(row / 2) + 2;
    this._textOn(page.x, cy, 'TOTAL', 'windowDim', { size });
    this._textOn(valueRight, cy, String(total), 'window', { size, originX: 1 });
  }

  /** INFO: type, height, weight and the rest of the entry's data. */
  _info(entry, page) {
    const rows = entryInfoRows(entry);
    const size = 11;
    const row = Math.min(20, Math.max(size + 5, Math.floor(page.height / Math.max(1, rows.length))));
    const valueX = page.x + Math.round(page.width * 0.4);
    rows.forEach(({ label, value }, i) => {
      const cy = page.y + i * row + Math.round(row / 2);
      if (cy + size / 2 > page.y + page.height) return;
      this._textOn(page.x, cy, label, 'windowDim', { size });
      this._textOn(valueX, cy, value, 'window', { size });
    });
  }

  /** MOVES: the level-up moves, each with its type and level, a row each; ▲▼ scroll them when they don't fit. */
  _moves(entry, page) {
    const rows = learnsetRows(entry.nat_dex_id, getDex());
    if (!rows.length) {
      this._textOn(page.x + page.width / 2, page.y + page.height / 2 - 12, 'NO LEVEL-UP MOVES', 'windowDim', { size: 12, originX: 0.5 });
      return;
    }
    this._scrolled(page, rows.length, MOVE_ROW, (i, cy) => {
      const { level, name, type } = rows[i];
      if (type) this._typeIcon(type, page.x, Math.round(cy - 4.5), 9);
      this._textOn(page.x + 12, cy, `Lv.${level}`, 'windowDim', { size: 9 });
      this._textOn(page.x + 44, cy, name, 'window', { size: 11 });
    });
  }

  /**
   * Draw rows `scroll` onwards of `n`, `row` px apart from the top of `area`, as many as fit, with ▲ / ▼ at its
   * right edge when there are more; sets how far ▲▼ can scroll.
   * @param {(i: number, cy: number) => void} draw - draws row i centred on cy
   */
  _scrolled(area, n, row, draw) {
    const fit = Math.max(1, Math.floor(area.height / row));
    this._scrollMax = Math.max(0, n - fit);
    this.scroll = Math.max(0, Math.min(this._scrollMax, this.scroll));
    for (let i = this.scroll; i < Math.min(n, this.scroll + fit); i++) {
      draw(i, area.y + (i - this.scroll) * row + Math.round(row / 2));
    }
    const right = area.x + area.width - 6;
    if (this.scroll > 0) this._text(right, area.y - 3, '▲', 'window', { size: 8 });
    if (this.scroll < this._scrollMax) this._text(right, area.y + fit * row - 5, '▼', 'window', { size: 8 });
  }

  /**
   * AREA: the Town Map with every place the species is met in the wild marked, beside the places by
   * name with how it is met there ('ROUTE 21 (S/F)').
   */
  _area(entry, page) {
    if (getGameDef().encounterTables === 'random') {
      this._textOn(page.x + page.width / 2, page.y + page.height / 2 - 12, 'WILD POKéMON ARE RANDOM', 'windowDim', { size: 12, originX: 0.5 });
      return;
    }
    const { scene } = this.menu;
    const theme = this._theme;
    const areas = speciesAreas(areaIndex(), entry.species, TOWN_MAPS);
    const tm = areas.find(a => a.townMap)?.townMap ?? TOWN_MAPS[0] ?? null;

    // The map, cropped to the part with places on it, as tall as the page and at most about half its width.
    let listX = page.x;
    if (tm?.data) {
      const data = tm.data;
      const b = townMapBounds(data);
      const s = Math.min(page.height / b.height, (page.width * 0.55) / b.width);
      const mapW = b.width * s;
      const mapH = b.height * s;
      const mx = page.x;
      const my = page.y + Math.round((page.height - mapH) / 2);
      const frame = this._add(new Phaser.GameObjects.Graphics(scene));
      frame.fillStyle(theme.colors.hpBack, 1).fillRect(mx - 1, my - 1, mapW + 2, mapH + 2);
      const key = `townmap-${(data.region ?? 'region').toLowerCase()}`;
      const sq = data.squareSize ?? 16;
      const img = this._add(new Phaser.GameObjects.Image(scene, mx, my, '__DEFAULT').setOrigin(0).setVisible(false));
      const root = this._root;
      const show = () => {
        if (!img.scene || this._root !== root || !scene.textures.exists(key)) return;
        const scale = s / sq;
        img.setTexture(key).setScale(scale).setCrop(b.x * sq, b.y * sq, b.width * sq, b.height * sq)
          .setPosition(mx - b.x * sq * scale, my - b.y * sq * scale).setVisible(true);
      };
      // The image's URL is the world's own import (as the Town Map scene loads it), so it goes to the loader as is.
      if (scene.textures.exists(key)) show();
      else if (tm.image && scene.load) {
        scene.load.once(`filecomplete-image-${key}`, show);
        scene.load.image(key, tm.image);
        if (!scene.load.isLoading?.()) scene.load.start();
      }

      // Each route's line, town's block and landmark, slowly flashing. The shapes never overlap, so the
      // whole fades as one shade.
      const marks = this._add(new Phaser.GameObjects.Graphics(scene)).setAlpha(AREA_ALPHA);
      marks.fillStyle(AREA_MARK, 1);
      for (const q of areaMarks(areas.filter(a => a.townMap === tm), b)) {
        marks.fillRect(mx + (q.x - b.x) * s, my + (q.y - b.y) * s, q.w * s, q.h * s);
      }
      const flash = scene.tweens?.add({
        targets: marks, alpha: { from: AREA_ALPHA, to: AREA_ALPHA_LOW },
        duration: AREA_FLASH_MS, ease: 'Sine.easeInOut', yoyo: true, repeat: -1,
      });
      if (flash) marks.once(Phaser.GameObjects.Events.DESTROY, () => flash.remove());
      listX = mx + mapW + 6;
    }

    // The places by name.
    const listW = page.x + page.width - listX;
    if (!areas.length) {
      this._textOn(listX + listW / 2, page.y + page.height / 2, 'AREA UNKNOWN', 'windowDim', { size: 10, originX: 0.5 });
      return;
    }
    // Centred beside the map when they fit; ▲▼ scroll them when they don't. Clear of the scroll markers.
    const textW = listW - 8;
    const height = Math.min(page.height, areas.length * AREA_ROW);
    const list = { x: listX, y: page.y + Math.floor((page.height - height) / 2), width: listW, height };
    this._scrolled(list, areas.length, AREA_ROW, (i, cy) => {
      const t = this._textOn(listX, cy, areas[i].text, 'window', { size: 8 });
      if (t.displayWidth > textW) t.setScale((t.scaleX * textW) / t.displayWidth, t.scaleY);
    });
  }

  /** EVOLUTIONS: the family as rows, indented by stage, each with how it evolves; the shown species highlighted. */
  _evolutions(entry, page, g) {
    const theme = this._theme;
    const rows = evolutionRows(entry.nat_dex_id, getDex());
    if (rows.length === 1) {
      this._textOn(page.x + page.width / 2, page.y + page.height / 2 - 12, 'DOES NOT EVOLVE', 'windowDim', { size: 12, originX: 0.5 });
      return;
    }
    const row = Math.max(14, Math.min(24, Math.floor(page.height / rows.length)));
    rows.forEach(({ id, depth, how }, i) => {
      const top = page.y + i * row;
      if (top + row > page.y + page.height + 1) return;
      const cy = top + Math.round(row / 2);
      const seen = !!gameState.pokedex[id]?.seen;
      const on = id === entry.nat_dex_id;
      if (on) g.fillStyle(theme.colors.highlight, 1).fillRect(page.x, top + 1, page.width, row - 2);
      const x = page.x + 2 + depth * 12;
      this._art(pokemonIcon(seen ? id : 0), x + 10, cy, 22, row + 2);
      let name = '???';
      try { name = dexName(getDex().getEntry(id), seen); } catch { /* not in the world */ }
      this._textOn(x + 22, cy, name, on ? 'windowSelected' : seen ? 'window' : 'windowDim', { size: 11 });
      if (how) this._textOn(page.x + page.width - 2, cy, how.toUpperCase(), 'windowDim', { size: 9, originX: 1 });
    });
  }

  // ─── Message box ─────────────────────────────────────────────────────────

  _message(m) {
    const { scene } = this.menu;
    const theme = this._theme;
    const msg = this._add(new Window(scene, m.x, m.y, m.width, m.height, { theme, role: 'message', add: false }));
    const size = PARTY_METRICS.promptSize;
    const y = m.y + Math.round(capsCentreY(capsInk(scene, theme, 'message', size), m.height, msg.inner.y));
    let seen = 0;
    let owned = 0;
    for (const e of this.entries) {
      const r = gameState.pokedex[e.nat_dex_id];
      if (r?.seen) seen++;
      if (r?.caught) owned++;
    }
    this._text(m.x + msg.inner.x + 2, y, `SEEN ${seen}   OWN ${owned}`, 'message', { size });
    this._text(m.x + msg.inner.x + msg.inner.width - 2, y, HINTS[this.focus], 'message', { size }).setOrigin(1, 0);
  }
}
