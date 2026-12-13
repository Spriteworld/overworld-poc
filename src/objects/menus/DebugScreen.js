import Scenes from '@Scenes';
import { PARTY_METRICS } from '@spriteworld/battle';
import { WORLD_FILES, WORLD_MAP_KEYS, INSIDE_MAP_SCENE_KEYS } from '@/worlds/registry.js';
import { KitPanel, PANEL, TAB_H, columnLayout, mapLabel } from './kitPanel.js';
import TabCursor from './TabCursor.js';
import { safeSetPosition } from '@Utilities/safeSetPosition.js';
import store from '../../store/index.js';

const SKIP_SCENES = ['Preload', 'Base', 'OverworldUI', 'TimeOverlay'];
const TILE_PX = 32;

const TABS = ['WARP', 'DEBUG', 'FLAGS'];

/** What each tab is for, in the message box. */
const TAB_HELP = Object.freeze({
  WARP:  'Go straight to a place: a spot on the world map, or a map of its own.',
  DEBUG: 'Turn a debug setting on or off. The map reloads when you leave.',
  FLAGS: 'Turn a game flag on or off. The map reloads when you leave.',
});

/** A list row's height (logical px). */
const ROW = 16;
/** ON and OFF's colours. */
const ON_COLOR = '#309030';
const OFF_COLOR = '#c03030';

/**
 * Debug screen for the pause menu, in battle's UI kit: a tab strip (`KitPanel.tabs`, as OPTION's) over the cursor
 * entry on a card, the keys, the tab's entries in a list on the right and what the tab does in the message box.
 *
 * Tabs:
 *   WARP  — teleport to any zone in kanto.world (dynamic list)
 *   DEBUG — toggle game.config.debug booleans; reloads the map in-place
 *   FLAGS — toggle the game flags (store.state.game.gameFlags) booleans; reloads the map in-place
 *
 * Navigation (a `TabCursor`, `sidesInList`):
 *   ◀/▶  switch tabs, on the strip or in the list
 *   ▲/▼  scroll items within a tab, the strip between the last and the first
 *   Z    confirm (warp / toggle)
 *   X    back to main pause menu
 */
export default class DebugScreen {
  constructor(menu) {
    this._menu     = menu;
    this._scene    = menu.scene; // OverworldUI scene
    /** The open tab and the cursor entry in it, or on the strip. */
    this.tabs      = new TabCursor(TABS.length, tab => this._itemsOf(tab).length, { sidesInList: true });
    this._top      = 0;
    this._items    = [];
    /** The tab `_items` is for. */
    this._itemsTab = null;
    this._dirty    = false;
  }

  /** Called by PauseMenu._transitionTo — resets to first tab. */
  build() {
    this.tabs.reset();
    this._top      = 0;
    this._dirty    = false;
    this._loadTab();
    this._render();
  }

  // ─── Tab item construction ────────────────────────────────────────────────

  _loadTab() {
    this._items = this._itemsFor(this.tabs.tab);
    this._itemsTab = this.tabs.tab;
  }

  /** A tab's entries: the loaded ones for the loaded tab. */
  _itemsOf(tab) {
    return tab === this._itemsTab ? this._items : this._itemsFor(tab);
  }

  _itemsFor(tab) {
    switch (TABS[tab]) {
      case 'WARP':  return this._warpItems();
      case 'DEBUG': return this._debugItems();
      case 'FLAGS': return this._flagItems();
      default:      return [];
    }
  }

  _warpItems() {
    const extra = [
      { type: 'warp', label: 'Test' },
    ];

    const maps = WORLD_FILES.flatMap(wf => wf.maps);
    const minX  = Math.min(...maps.map(m => m.x));
    const minY  = Math.min(...maps.map(m => m.y));
    const world = maps.map(entry => {
      const label = WORLD_MAP_KEYS[entry.fileName] ?? entry.fileName;
      const tileX = Math.floor((entry.x - minX) / TILE_PX + (entry.width  / TILE_PX) / 2);
      const tileY = Math.floor((entry.y - minY) / TILE_PX + (entry.height / TILE_PX) / 2);
      return { type: 'warp-world', label, tileX, tileY };
    });

    const inside = INSIDE_MAP_SCENE_KEYS.map(key => ({ type: 'warp', label: key }));

    return [...extra, ...world, ...inside];
  }

  _debugItems() {
    const items = [];
    const dbg   = this._scene.game.config.debug || {};
    for (const [k, v] of Object.entries(dbg)) {
      if (typeof v === 'boolean') {
        items.push({ type: 'debug', key: k, label: k });
      } else if (v && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (typeof sv === 'boolean') {
            items.push({ type: 'debug', key: `${k}.${sk}`, label: `${k}.${sk}` });
          }
        }
      }
    }
    return items;
  }

  _flagItems() {
    const flags = store.state.game.gameFlags || {};
    return Object.entries(flags)
      .filter(([, v]) => typeof v === 'boolean')
      .map(([k]) => ({ type: 'flag', key: k, label: k }));
  }

  // ─── Rendering ───────────────────────────────────────────────────────────

  _render() {
    this._menu._clearSubTexts();

    // Snapshot the Vuex flags into a plain object once per render so that
    // _read() calls don't hit the reactive proxy repeatedly.
    this._flagsSnapshot = TABS[this.tabs.tab] === 'FLAGS'
      ? Object.assign({}, store.state.game.gameFlags)
      : null;

    const kit = new KitPanel(this._menu);
    this.tabs.clamp();
    const { cursor, onTabs } = this.tabs;
    const tab = TABS[this.tabs.tab];
    kit.tabs({ x: PANEL.x, y: PANEL.y, width: PANEL.width, height: TAB_H }, TABS, { open: this.tabs.tab, focused: onTabs });
    const { pad } = PARTY_METRICS;
    const below = PANEL.y + TAB_H + pad;
    const L = columnLayout({ ...PANEL, y: below, height: PANEL.y + PANEL.height - below }, { pagerHeight: 0 });
    this._card(kit, L.card);
    kit.hints(L.hints, ['◄ ►  TAB', '▲▼  CHOOSE', `Z  ${tab === 'WARP' ? 'WARP' : 'SWITCH'}    X  BACK`]);
    this._top = kit.list(L.list, this._items, {
      cursor: onTabs ? -1 : cursor, top: this._top, rowHeight: ROW, empty: 'NOTHING HERE',
      draw: (item, row) => {
        const isWarp = item.type === 'warp' || item.type === 'warp-world';
        kit.textOn(row.x, row.cy, isWarp ? mapLabel(item.label) : item.label, row.style, { size: isWarp ? 12 : 11 });
        if (!isWarp) this._onOff(kit, row.right, row.cy, this._read(item), { size: 11, originX: 1 });
      },
    });
    kit.message(L.message, TAB_HELP[tab]);
  }

  /** ON or OFF in green or red. */
  _onOff(kit, x, cy, on, opts) {
    const t = kit.textOn(x, cy, on ? 'ON' : 'OFF', 'window', opts);
    t.setColor?.(on ? ON_COLOR : OFF_COLOR);
    return t;
  }

  /**
   * The cursor entry (on the tab strip, the tab's first): where a warp goes, or a setting's name and whether it is
   * on.
   */
  _card(kit, r) {
    const inner = kit.window(r, 'info').inner;
    const item = this._items[Math.max(0, this.tabs.cursor)];
    if (!item) return;
    const cx = r.x + r.width / 2;
    const cy = r.y + inner.y + inner.height / 2;
    const wrap = inner.width - 8;
    if (item.type === 'warp' || item.type === 'warp-world') {
      kit.textOn(cx, cy - 16, 'WARP TO', 'infoDim', { size: 10, originX: 0.5 });
      kit.textOn(cx, cy, mapLabel(item.label), 'info', { size: 12, originX: 0.5, wrap, align: 'center' });
      const where = item.type === 'warp-world' ? `WORLD  ${item.tileX}, ${item.tileY}` : 'ITS OWN MAP';
      kit.textOn(cx, cy + 16, where, 'infoDim', { size: 10, originX: 0.5 });
      return;
    }
    kit.textOn(cx, cy - 18, item.type === 'flag' ? 'FLAG' : 'DEBUG', 'infoDim', { size: 10, originX: 0.5 });
    kit.textOn(cx, cy - 2, item.label, 'info', { size: 11, originX: 0.5, wrap, align: 'center' });
    this._onOff(kit, cx, cy + 18, this._read(item), { size: 14, originX: 0.5 });
  }

  // ─── Flag read / write ────────────────────────────────────────────────────

  _read(item) {
    if (item.type === 'flag') {
      return !!(this._flagsSnapshot ?? store.state.game.gameFlags)[item.key];
    }
    const parts = item.key.split('.');
    let v = this._scene.game.config.debug;
    for (const p of parts) v = v?.[p];
    return !!v;
  }

  /** Set a debug setting (game.config.debug). Flags go to the store instead (confirm()). */
  _write(item, val) {
    const parts = item.key.split('.');
    let obj = this._scene.game.config.debug;
    for (let i = 0; i < parts.length - 1; i++) obj = obj[parts[i]];
    obj[parts[parts.length - 1]] = val;
  }

  /** Keep the debug settings across reloads. (Flags are saved with the game.) */
  _persistDebug() {
    localStorage.setItem('spriteworld_debug', JSON.stringify(this._scene.game.config.debug));
  }

  // ─── Navigation / interaction ─────────────────────────────────────────────

  /** ◄►: the next tab, from the strip or the list (the cursor on its first entry). */
  tabNav(dir) {
    this.tabs.tabNav(dir);
    this._top = 0;
    this._loadTab();
    this._render();
  }

  /** ▲▼: the next entry, the tab strip between the last and the first. */
  nav(dir) {
    this.tabs.nav(dir);
    if (this.tabs.onTabs) this._top = 0;
    this._render(); // the list scrolls to keep the cursor in view
  }

  /** Z: on the strip, into the tab; on an entry, warp or switch it. */
  confirm() {
    if (this.tabs.onTabs) {
      if (this.tabs.enter()) this._render();
      return;
    }
    const item = this._items[this.tabs.cursor];
    if (!item) return;

    if (item.type === 'warp-world') {
      const mapName  = this._scene.registry.get('map');
      const mapScene = this._scene.scene.get(mapName);
      if (!mapScene) return;
      const char = mapScene.characters.get('player');
      const loc = { x: item.tileX, y: item.tileY, charLayer: 'ground' };

      if (mapName === 'KantoWorld') {
        // Teleport within the merged world with a camera fade.
        char.disableMovement();
        mapScene.cameras.main.fadeOut(500, 0, 0, 0);
        mapScene.cameras.main.once('camerafadeoutcomplete', () => {
          safeSetPosition(mapScene, char.name, { x: loc.x, y: loc.y }, loc.charLayer, { sweepIndex: false })
            .then(() => {
              char.look('down');
              mapScene.cameras.main.fadeIn(500, 0, 0, 0);
              char.enableMovement();
            });
        });
      } else {
        // Start KantoWorld and place the player at the target zone.
        mapScene.scene.start('KantoWorld', { playerLocation: loc });
      }

      this._menu.close();
      this._scene.registry.set('player_input', true);
      return;
    }

    if (item.type === 'warp') {
      const mapName  = this._scene.registry.get('map');
      const mapScene = this._scene.scene.get(mapName);
      if (!mapScene) return;
      const char = mapScene.characters.get('player');
      mapScene.mapPlugins.warp.warpPlayerToMap(char, item.label);
      this._menu.close();
      this._scene.registry.set('player_input', true);
      return;
    }

    const newVal = !this._read(item);
    if (item.type === 'flag') {
      store.commit('game/PATCH_FLAGS', { [item.key]: newVal });
    } else {
      this._write(item, newVal);
      this._persistDebug();
    }
    this._dirty = true;
    this._render();
  }

  _reloadMap() {
    const mapName  = this._scene.registry.get('map');
    const mapScene = this._scene.scene.get(mapName);
    if (!mapScene) return;
    const char  = mapScene.characters.get('player');
    const pos   = mapScene.gridEngine.getPosition('player');
    const layer = mapScene.gridEngine.getCharLayer('player');
    mapScene.mapPlugins.warp.warpPlayerToMapWithoutFade(char, mapName, {
      x:         pos.x,
      y:         pos.y,
      dir:       char.getFacingDirection(),
      charLayer: layer,
    });
  }
}
