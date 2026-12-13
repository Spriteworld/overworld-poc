import store from '../../store/index.js';
import { gameState } from '@Data/gameState.js';
import { getGameDef } from '@Data/gameDef.js';
import { getItemDescription } from '@Data/itemDefs.js';
import { KitPanel, PANEL, columnLayout, gen3Caps } from './kitPanel.js';
import { isPartyItem } from './BagTeamPickScreen.js';
import { itemIcon, markIconMissing } from './itemIcon.js';

/** The pockets, in order (◄ / ► change them); `icon` names the pocket's icons (`pocketIcon`). */
export const POCKETS = Object.freeze([
  { label: 'ITEMS',      key: 'items',     icon: 'items'      },
  { label: 'MEDICINE',   key: 'medicine',  icon: 'medicine'   },
  { label: 'POKé BALLS', key: 'pokeballs', icon: 'poke_balls' },
  { label: 'TMs & HMs',  key: 'tms',       icon: 'tms_hms'    },
  { label: 'KEY ITEMS',  key: 'keyItems',  icon: 'key_items'  },
]);

/**
 * A pocket's icon (`worlds/_base/ui/bag`, Pokémon Essentials' pocket icons: scripts/extract_pocket_icons.py): the
 * open pocket's coloured tile, or the grey icon of one that isn't.
 * @param {string} name - a POCKETS entry's `icon`
 * @param {boolean} open
 */
export function pocketIcon(name, open) {
  const file = `pocket_${name}${open ? '' : '_off'}`;
  return { key: `bag-${file}`, path: `ui/bag/${file}.png` };
}

/** The pocket pager's height (logical px): ◄ NAME ► over the row of pocket icons. */
const POCKET_H = 46;

/** Items the bag can use on a party Pokémon (Rare Candy, vitamins, PP Up / PP Max): see BagTeamPickScreen. */
const isOverworldUsable = isPartyItem;

/** The key-item sub-menu (USE / REGISTER / CANCEL), as the POKéMON screen's action menu. */
export const KEY_ITEM_MENU = Object.freeze([
  { label: 'USE',      value: 'use' },
  { label: 'REGISTER', value: 'register' },
  { label: 'CANCEL',   value: 'cancel' },
]);

/** A list row's height (logical px). */
const ROW = 18;

/**
 * Where each part of the bag goes in the sub panel (logical px): kitPanel's column layout, the pocket as its pager.
 * @param {{x: number, y: number, width: number, height: number}} rect
 */
export function bagLayout(rect) {
  const { pager, ...rest } = columnLayout(rect, { menuRows: KEY_ITEM_MENU.length, pagerHeight: POCKET_H });
  return { pocket: pager, ...rest };
}

/** An item's name as the Gen 3 bag shows it: capitals, with POKé's é kept small. */
export function bagName(label) {
  return gen3Caps(label ?? 'ITEM');
}

/**
 * The pause menu's BAG, drawn with battle's UI kit like the POKéMON screen and the Pokédex, so it follows the window
 * theme: the pocket (◄ name ►, over Essentials' pocket icons with this one's in colour) and the cursor item's icon card on the left, the pocket's items on
 * the right, the item's description below. Z uses an item on a Pokémon (BagTeamPickScreen) or opens USE / REGISTER
 * / CANCEL on a key item.
 *
 * OverworldUI's InputManager drives it through PauseMenu (`nav`, `tabNav`, `confirm`, `back`).
 */
export default class BagScreen {
  constructor(menu) {
    this.menu       = menu;
    this._tabIndex  = 0;
    this._scrollTop = 0;
    this._cursor    = 0;
    this._subMenu   = false; // the key-item sub-menu is open
    this._subCursor = 0;
    this._subItem   = null;
    this._subItemId = null;
  }

  /** Opened from the main menu: the first pocket, from the top. */
  show() {
    this._tabIndex  = 0;
    this._scrollTop = 0;
    this._cursor    = 0;
    this._subMenu   = false;
    this.build();
  }

  /** The cursor pocket's entries. */
  _entries() {
    return gameState.bag[POCKETS[this._tabIndex].key] ?? [];
  }

  /** The cursor entry, or null in an empty pocket. */
  get selected() {
    return this._entries()[this._cursor] ?? null;
  }

  rebuild() {
    this.menu._clearSubTexts();
    this.build();
  }

  // ─── Build ───────────────────────────────────────────────────────────────

  build() {
    // Using up the last of an item shortens the pocket under the cursor.
    this._cursor = Math.max(0, Math.min(this._entries().length - 1, this._cursor));
    const kit = new KitPanel(this.menu);
    this._kit = kit;
    const L = bagLayout(PANEL);
    kit.pager(L.pocket, POCKETS[this._tabIndex].label, this._tabIndex, POCKETS.length, {
      icons: (i, open) => pocketIcon(POCKETS[i].icon, open),
    });
    this._card(kit, L.card);
    kit.hints(L.hints, this._hintLines());
    this._list(kit, L.list);
    const entry = this.selected;
    kit.message(L.message, this._subMenu ? `Do what with ${bagName(this._subItem)}?`
      : entry ? (getItemDescription(entry.id) || bagName(entry.label))
        : 'There is nothing in this pocket.', { reserve: this._subMenu ? L.menu.width : 0 });
    if (this._subMenu) kit.menuOn(L.menu, KEY_ITEM_MENU, this._subCursor);
  }

  /** The item's icon (the question mark when it has none). */
  _icon(kit, id, cx, cy, size) {
    return kit.art(itemIcon(id), cx, cy, size, {
      fallback: itemIcon('question_mark'),
      onMissing: () => markIconMissing(id),
    });
  }

  /** Whether the cursor pocket's counts are hidden: key items, and TMs when they are never used up. */
  _hideQty() {
    const { key } = POCKETS[this._tabIndex];
    return key === 'keyItems' || (key === 'tms' && !!getGameDef().infiniteTMs);
  }

  /** The cursor item: its icon, name and how many, as one group on the card's middle. */
  _card(kit, r) {
    const inner = kit.window(r, 'info').inner;
    const entry = this.selected;
    if (!entry) return; // the list and the message say the pocket is empty
    const cx = r.x + r.width / 2;
    const ART = 48;
    const iconY = Math.round(r.y + inner.y + (inner.height - (ART + 30)) / 2 + ART / 2);
    this._icon(kit, entry.id, cx, iconY, ART);
    const nameY = iconY + ART / 2 + 14;
    kit.textOn(cx, nameY, bagName(entry.label), 'info', { size: 12, originX: 0.5 });
    const sub = entry.id === gameState.bag.registeredItem ? 'REGISTERED'
      : this._hideQty() ? null : `IN BAG  ×${entry.quantity ?? 1}`;
    if (sub) kit.textOn(cx, nameY + 16, sub, 'infoDim', { size: 10, originX: 0.5 });
  }

  /** The keys, for the cursor item. */
  _hintLines() {
    const { key } = POCKETS[this._tabIndex];
    const entry = this.selected;
    const z = !entry ? null
      : key === 'keyItems' ? 'Z  OPTIONS'
        : (key === 'items' || key === 'medicine') && isOverworldUsable(entry.id) ? 'Z  USE' : null;
    return ['◄ ►  POCKET', '▲▼  CHOOSE', z ? `${z}    X  BACK` : 'X  BACK'];
  }

  _list(kit, r) {
    const hideQty = this._hideQty();
    const registered = gameState.bag.registeredItem;
    this._scrollTop = kit.list(r, this._entries(), {
      cursor: this._cursor, top: this._scrollTop, rowHeight: ROW, idle: this._subMenu, empty: 'NO ITEMS',
      draw: (entry, row) => {
        this._icon(kit, entry.id, row.x + 6, row.cy, 18);
        kit.textOn(row.x + 20, row.cy, bagName(entry.label), row.style, { size: 12 });
        const detail = entry.id === registered ? '★' : hideQty ? null : `×${entry.quantity ?? 1}`;
        if (detail) kit.textOn(row.right, row.cy, detail, row.style, { size: 11, originX: 1 });
      },
    });
  }

  // ─── Input ───────────────────────────────────────────────────────────────

  /** Switch to an adjacent pocket (delta = ±1). */
  tabNav(delta) {
    if (this._subMenu) return;
    this._tabIndex  = (this._tabIndex + delta + POCKETS.length) % POCKETS.length;
    this._scrollTop = 0;
    this._cursor    = 0;
    this.rebuild();
  }

  /** Move the cursor (delta = ±1): the sub-menu's while it is open, else the list's. */
  nav(delta) {
    if (this._subMenu) {
      this._subCursor = (this._subCursor + delta + KEY_ITEM_MENU.length) % KEY_ITEM_MENU.length;
      this.rebuild();
      return;
    }
    const entries = this._entries();
    if (entries.length === 0) return;
    const next = Math.max(0, Math.min(entries.length - 1, this._cursor + delta));
    if (next === this._cursor) return;
    this._cursor = next;
    this.rebuild();
  }

  /** Z: the sub-menu's choice; on a key item, open the sub-menu; on a usable item, pick a Pokémon for it. */
  confirm() {
    const { key } = POCKETS[this._tabIndex];

    if (this._subMenu) {
      const option = KEY_ITEM_MENU[this._subCursor].value;
      this._subMenu = false;
      if (option === 'use') {
        this.menu.scene.game.events.emit('use-key-item', this._subItemId);
        this.menu.close();
        return;
      }
      if (option === 'register') {
        store.commit('bag/REGISTER_ITEM', this._subItemId);
        this.menu.scene.game.events.emit('toast', gameState.bag.registeredItem
          ? `${this._subItem} registered to Backspace!`
          : `${this._subItem} unregistered.`);
      }
      this.rebuild();
      return;
    }

    const entry = this.selected;
    if (!entry) return;

    if (key === 'keyItems') {
      this._subMenu   = true;
      this._subCursor = 0;
      this._subItem   = entry.label;
      this._subItemId = entry.id;
      this.rebuild();
      return;
    }

    if (key !== 'items' && key !== 'medicine') return;
    if (!isOverworldUsable(entry.id)) {
      this.menu.scene.game.events.emit('toast', `Can't use ${entry.label} here.`);
      return;
    }
    this.menu.pendingUseItem = { id: entry.id, label: entry.label };
    this.menu._transitionTo('bag-team-pick');
  }

  /** X: close the sub-menu (true), else leave the bag (false). */
  back() {
    if (!this._subMenu) return false;
    this._subMenu = false;
    this.rebuild();
    return true;
  }
}
