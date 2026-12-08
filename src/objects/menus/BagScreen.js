import store from '../../store/index.js';
import { gameState } from '@Data/gameState.js';
import { getGameDef } from '@Data/gameDef.js';
import {
  SX, SY, SW, SH,
  TEXT_STYLE_BOLD, TEXT_STYLE_BODY, TEXT_STYLE_HINT, UI_COLORS,
} from './layout.js';
import { kitMenu } from './kit.js';
import { isPartyItem } from './BagTeamPickScreen.js';

const TABS = [
  { label: 'Items',     key: 'items'     },
  { label: 'Medicine',  key: 'medicine'  },
  { label: 'Poké Balls', key: 'pokeballs' },
  { label: 'TMs & HMs', key: 'tms'       },
  { label: 'Key Items', key: 'keyItems'  },
];

/** Items the bag can use on a party Pokémon (Rare Candy, vitamins, PP Up / PP Max): see BagTeamPickScreen. */
const isOverworldUsable = isPartyItem;

/** Submenu options shown when selecting a key item. */
const KEY_ITEM_OPTIONS = ['Use', 'Register', 'Cancel'];

const TAB_W    = Math.floor(SW / TABS.length);
const TAB_Y    = SY + 16;
const LIST_Y   = SY + 54;
const ROW_H    = 22;
const LIST_PAD = 12; // authored px between the list window's edge and its rows
const MAX_ROWS = Math.floor((SH - LIST_Y - 48 - LIST_PAD * 2) / ROW_H);

export default class BagScreen {
  constructor(menu) {
    this.menu          = menu;
    this._tabIndex     = 0;
    this._scrollTop    = 0;
    this._cursor       = 0;
    this._subMenu      = false; // submenu open for key item
    this._subCursor    = 0;
    this._subItem      = null;
  }

  /** Called by PauseMenu._transitionTo — resets state on fresh open. */
  show() {
    this._tabIndex  = 0;
    this._scrollTop = 0;
    this._cursor    = 0;
    this._subMenu   = false;
    this.build();
  }

  build() {
    const { scene, reg } = this.menu;
    const { key } = TABS[this._tabIndex];
    const isKeyTab = key === 'keyItems';
    const entries  = gameState.bag[key] ?? [];
    const registered = gameState.bag.registeredItem;

    // Title
    reg(scene.add.text(SX + 16, SY + 4, 'BAG', TEXT_STYLE_BOLD));

    // Tab bar
    TABS.forEach(({ label }, i) => {
      const cx     = SX + i * TAB_W + TAB_W / 2;
      const active = i === this._tabIndex;
      const style  = active ? TEXT_STYLE_BOLD : { ...TEXT_STYLE_BODY, color: UI_COLORS.dim };
      reg(scene.add.text(cx, TAB_Y, label, style)).setOrigin(0.5, 0);
      if (active) {
        const ul = scene.add.graphics();
        ul.lineStyle(2, UI_COLORS.line);
        ul.lineBetween(cx - 28, TAB_Y + 18, cx + 28, TAB_Y + 18);
        reg(ul);
      }
    });

    // Separator
    const sep = scene.add.graphics();
    sep.lineStyle(1, UI_COLORS.rule);
    sep.lineBetween(SX + 8, LIST_Y - 6, SX + SW - 8, LIST_Y - 6);
    reg(sep);

    // Item rows: a kit Menu showing the visible slice (the screen scrolls, so
    // the scroll position survives rebuilds).
    const visible = entries.slice(this._scrollTop, this._scrollTop + MAX_ROWS);
    if (visible.length === 0) {
      reg(scene.add.text(SX + 16, LIST_Y, 'Nothing here.', TEXT_STYLE_BODY));
    } else {
      const hideQty = key === 'tms' && getGameDef().infiniteTMs;
      const items = visible.map((entry) => {
        const label = entry.label ?? 'Item';
        if (isKeyTab) return { label: label + (entry.id === registered ? ' ★' : ''), value: entry.id };
        return {
          label,
          value: entry.id,
          // Dim what can't be used from the overworld.
          disabled: !isOverworldUsable(entry.id),
          detail: hideQty ? undefined : `x${entry.quantity ?? 1}`,
        };
      });
      reg(kitMenu(scene, SX + 8, LIST_Y, SW - 16, MAX_ROWS * ROW_H + LIST_PAD * 2, {
        theme: this.menu.theme,
        items,
        index: this._cursor - this._scrollTop,
        rowHeight: ROW_H,
        rows: MAX_ROWS,
      }));
    }

    // Scroll arrows
    if (this._scrollTop > 0) {
      reg(scene.add.text(SX + SW - 30, LIST_Y + 4, '▲', TEXT_STYLE_HINT));
    }
    if (this._scrollTop + MAX_ROWS < entries.length) {
      reg(scene.add.text(SX + SW - 30, LIST_Y + MAX_ROWS * ROW_H + LIST_PAD * 2 - 22, '▼', TEXT_STYLE_HINT));
    }

    // Hint bar
    const hint = isKeyTab
      ? '◀▶ switch tab   ▲▼ select   Z  options   X  back'
      : ((key === 'items' || key === 'medicine') && entries.some(e => isOverworldUsable(e.id)))
        ? '◀▶ switch tab   ▲▼ select   Z  use   X  back'
        : '◀▶ switch tab   ▲▼ scroll   X  back';
    reg(scene.add.text(SX + SW - 16, SY + SH - 32, hint, TEXT_STYLE_HINT)).setOrigin(1, 0);

    // Submenu overlay
    if (this._subMenu) {
      this._buildSubMenu(reg, scene);
    }
  }

  _buildSubMenu(reg, scene) {
    const MW = 120;
    const MH = KEY_ITEM_OPTIONS.length * ROW_H + LIST_PAD * 2;
    const MX = SX + SW - MW - 16;
    const MY = Math.min(LIST_Y + (this._cursor - this._scrollTop) * ROW_H, SY + SH - MH - 40);
    reg(kitMenu(scene, MX, MY, MW, MH, {
      theme: this.menu.theme,
      items: KEY_ITEM_OPTIONS.map(label => ({ label })),
      index: this._subCursor,
      rowHeight: ROW_H,
    }));
  }

  /** Switch to an adjacent tab (delta = ±1). */
  tabNav(delta) {
    if (this._subMenu) return;
    this._tabIndex  = (this._tabIndex + delta + TABS.length) % TABS.length;
    this._scrollTop = 0;
    this._cursor    = 0;
    this.menu._clearSubTexts();
    this.build();
  }

  /** Move cursor up/down (delta = ±1). Routes to submenu when open. */
  nav(delta) {
    if (this._subMenu) {
      this._subCursor = (this._subCursor + delta + KEY_ITEM_OPTIONS.length) % KEY_ITEM_OPTIONS.length;
      this.menu._clearSubTexts();
      this.build();
      return;
    }

    const { key } = TABS[this._tabIndex];
    const entries  = gameState.bag[key] ?? [];
    if (entries.length === 0) return;

    this._cursor = Math.max(0, Math.min(entries.length - 1, this._cursor + delta));

    if (this._cursor < this._scrollTop) {
      this._scrollTop = this._cursor;
    } else if (this._cursor >= this._scrollTop + MAX_ROWS) {
      this._scrollTop = this._cursor - MAX_ROWS + 1;
    }

    this.menu._clearSubTexts();
    this.build();
  }

  /** Confirm selection — opens submenu for key items or uses regular items. */
  confirm() {
    const { key } = TABS[this._tabIndex];

    // ── Submenu active: execute the selected option ──
    if (this._subMenu) {
      const option = KEY_ITEM_OPTIONS[this._subCursor];
      if (option === 'Use') {
        this._subMenu = false;
        this.menu.scene.game.events.emit('use-key-item', this._subItemId);
        this.menu.close();
      } else if (option === 'Register') {
        store.commit('bag/REGISTER_ITEM', this._subItemId);
        const registered = gameState.bag.registeredItem;
        const msg = registered
          ? `${this._subItem} registered to Backspace!`
          : `${this._subItem} unregistered.`;
        this.menu.scene.game.events.emit('toast', msg);
        this._subMenu = false;
        this.menu._clearSubTexts();
        this.build();
      } else {
        // Cancel
        this._subMenu = false;
        this.menu._clearSubTexts();
        this.build();
      }
      return;
    }

    // ── Key Items tab: open submenu ──
    if (key === 'keyItems') {
      const entries = gameState.bag[key] ?? [];
      const entry   = entries[this._cursor];
      if (!entry) return;
      this._subMenu   = true;
      this._subCursor = 0;
      this._subItem   = entry.label;
      this._subItemId = entry.id;
      this.menu._clearSubTexts();
      this.build();
      return;
    }

    // ── Regular / medicine items ──
    if (key !== 'items' && key !== 'medicine') return;
    const entries = gameState.bag[key] ?? [];
    const entry   = entries[this._cursor];
    if (!entry) return;

    if (!isOverworldUsable(entry.id)) {
      this.menu.scene.game.events.emit('toast', `Can't use ${entry.label} here.`);
      return;
    }

    this.menu.pendingUseItem = { id: entry.id, label: entry.label };
    this.menu._transitionTo('bag-team-pick');
  }

  /** Close submenu on back; otherwise propagate to parent. Returns true if consumed. */
  back() {
    if (this._subMenu) {
      this._subMenu = false;
      this.menu._clearSubTexts();
      this.build();
      return true;
    }
    return false;
  }
}
