import store from '../../store/index.js';
import { stopSfx, resumeBgm } from '@Utilities/AudioManager.js';
import { PARTY_METRICS } from '@spriteworld/battle';
import { KitPanel, PANEL, MESSAGE_H, TAB_H, gen3Caps } from './kitPanel.js';
import TabCursor from './TabCursor.js';
import { windowThemeChoices, windowThemeKey, windowThemeLabel } from '@Utilities/windowTheme.js';
import { playerSprites } from '../../data/gameDef.js';
import { FOV_MIN, FOV_MAX, FOV_DEFAULT } from '@Utilities/fovZoom.js';
import { UI_SCALES } from '@Utilities/uiScale.js';
import { NICKNAME_MODES, BATTLE_STYLES } from '../../store/modules/game.js';

const TEXT_SPEEDS = ['normal', 'fast', 'instant'];
const TEXT_SPEED_LABELS = { normal: 'Normal', fast: 'Fast', instant: 'Instant' };
export const NICKNAME_LABELS = { ask: 'Ask', off: 'Off', always: 'Always' };
export const BATTLE_STYLE_LABELS = { shift: 'Shift', set: 'Set' };

/** FOV step label: 'GBA' at the narrow end, 'Max' at the widest. */
export function formatFov(v) {
  if (v === FOV_MIN) return 'GBA';
  if (v === FOV_MAX) return 'Max';
  return String(v);
}

/** The value `delta` steps from `current` in `list`, wrapping (an unknown current counts as the first). */
function cycleValue(list, current, delta) {
  const idx = Math.max(0, list.indexOf(current));
  return list[(idx + delta + list.length) % list.length];
}

/**
 * The tabs, left to right, and their options. `help` is what the message box says about a tab while the tab strip
 * has the cursor, and about an option while it has. An option with `requires` shows once that game flag is set.
 */
export const TABS = [
  {
    label: 'Game',
    help: 'How you look, the text and getting around.',
    options: [
      { key: 'character',       label: 'Character',        help: 'How you look, out walking and in battle.' },
      { key: 'textSpeed',       label: 'Text Speed',       help: 'How fast the text in message boxes appears.' },
      { key: 'followerPokemon', label: 'Follower Pokémon', help: 'Your lead POKéMON follows you around.' },
      { key: 'nicknameMode',    label: 'Nicknames',        help: 'Whether to ask for a nickname when you get a POKéMON.' },
      { key: 'alwaysRun',       label: 'Always Run',       help: 'Run without holding the B Button.', requires: 'has_running_shoes' },
      { key: 'autoSurf',        label: 'Auto Surf',        help: 'Walk onto water to SURF, without being asked.', requires: 'has_surf' },
    ],
  },
  {
    label: 'Battle',
    help: 'How battles play and what they show.',
    options: [
      { key: 'battleStyle',   label: 'Battle Style',   help: 'SHIFT offers a switch when a foe faints. SET does not.' },
      { key: 'damageNumbers', label: 'Damage Numbers', help: 'Show the HP each POKéMON loses or gains on it in battle.' },
    ],
  },
  {
    label: 'Graphics',
    help: 'The menus, the windows and how much of the map you see.',
    options: [
      { key: 'uiScale',     label: 'UI Scale',     help: 'How big the menus and message boxes are.' },
      { key: 'windowTheme', label: 'Window Theme', help: 'The look of every window and message box.' },
      { key: 'fov',         label: 'FOV',          help: 'How much of the map you see around you.' },
    ],
  },
  {
    label: 'Sound',
    help: 'How loud the music and the sound effects are.',
    options: [
      { key: 'bgmVolume', label: 'BGM Vol', help: 'How loud the music is.' },
      { key: 'sfxVolume', label: 'SFX Vol', help: 'How loud the sound effects are.' },
    ],
  },
];

/** A row's height (logical px). */
const ROW = 16;
/** Logical px of the value column at a row's right: ◄ value ► across it. */
const VALUE_W = 132;
/** The volumes' bar (logical px). */
const BAR_W = 80;

/**
 * OPTION: a tab strip over the open tab's options, and the message box saying what the cursor tab or option is
 * about. ▲▼ move through the options and up onto the tab strip (from the first option, or round from the last); on
 * the strip ◄► change the tab and ▼ or A go into it. On an option ◄► (or A) change its value.
 */
export default class OptionScreen {
  constructor(menu) {
    this.menu = menu;
    /** The open tab (TABS index) and the cursor option in it, or on the strip. */
    this.tabs = new TabCursor(TABS.length, tab => this._visibleOptions(tab).length);
    /** The first list row shown. */
    this._top = 0;
  }

  /** Opened from the main menu: the first tab, the cursor on the tab strip. */
  reset() {
    this.tabs.reset();
    this._top = 0;
  }

  show() {
    this.reset();
    this.build();
  }

  /** A tab's options the player has earned (the open tab's by default). */
  _visibleOptions(tab = this.tabs.tab) {
    const flags = store.state.game.gameFlags ?? {};
    return TABS[tab].options.filter(o => !o.requires || flags[o.requires]);
  }

  /** The list rows: the open tab's options, each with its value. */
  _rows() {
    return this._visibleOptions().map(o => ({ label: o.label, value: o.key, help: o.help, detail: this._getValue(o.key) }));
  }

  build() {
    const kit = new KitPanel(this.menu);
    const { pad } = PARTY_METRICS;
    const items = this._rows();
    this.tabs.clamp();
    const { tab, cursor, onTabs } = this.tabs;
    kit.tabs({ x: PANEL.x, y: PANEL.y, width: PANEL.width, height: TAB_H }, TABS.map(t => gen3Caps(t.label)),
      { open: tab, focused: onTabs });
    const listY = PANEL.y + TAB_H + pad;
    const list = {
      x: PANEL.x, y: listY,
      width: PANEL.width, height: PANEL.y + PANEL.height - MESSAGE_H - pad - listY,
    };
    this._top = kit.list(list, items, {
      cursor: onTabs ? -1 : cursor, top: this._top, rowHeight: ROW,
      draw: (item, row) => this._row(kit, item, row),
    });
    const message = { x: PANEL.x, y: PANEL.y + PANEL.height - MESSAGE_H, width: PANEL.width, height: MESSAGE_H };
    kit.message(message, onTabs ? TABS[tab].help : items[cursor]?.help ?? '');
  }

  /** One option's row (KitPanel.list's `draw`). */
  _row(kit, item, row) {
    const label = kit.textOn(row.x, row.cy, gen3Caps(item.label), row.style, { size: 12 });
    const mid = row.right - VALUE_W / 2;
    if (item.value === 'bgmVolume' || item.value === 'sfxVolume') {
      kit.bar(Math.round(mid - BAR_W / 2), row.cy, BAR_W, (store.state.game[item.value] ?? 0) / 20);
    } else {
      kit.textOn(mid, row.cy, gen3Caps(item.detail), row.style, { size: 12, originX: 0.5 });
    }
    if (row.on) {
      kit.textOn(row.right - VALUE_W, row.cy, '◄', row.style, { size: 10, own: true });
      kit.textOn(row.right, row.cy, '►', row.style, { size: 10, own: true, originX: 1 });
    }
    // The player's head after the Character label (the overworld sheet's first frame).
    const sheet = store.state.game.playerSprite;
    if (item.value === 'character' && kit.scene.textures.exists(sheet)) {
      kit.art({ key: sheet, path: '' }, Math.round(row.x + label.displayWidth + 12), row.cy - 2, 16,
        { frame: { width: 32, height: 32 } });
    }
  }

  _getValue(key) {
    if (key === 'character') {
      return playerSprites()[store.state.game.playerSprite]?.label ?? store.state.game.playerSprite;
    }
    if (key === 'textSpeed') {
      return TEXT_SPEED_LABELS[store.state.game.textSpeed] ?? store.state.game.textSpeed;
    }
    if (key === 'bgmVolume') {
      const v = store.state.game.bgmVolume;
      return '█'.repeat(v) + '░'.repeat(20 - v);
    }
    if (key === 'sfxVolume') {
      const v = store.state.game.sfxVolume;
      return '█'.repeat(v) + '░'.repeat(20 - v);
    }
    if (key === 'uiScale') {
      return Math.round(store.state.game.uiScale * 100) + '%';
    }
    if (key === 'fov') {
      return formatFov(store.state.game.fov);
    }
    if (key === 'windowTheme') {
      return windowThemeLabel(windowThemeKey());
    }
    if (key === 'followerPokemon') {
      return store.state.game.gameFlags.follower_pokemon ? 'On' : 'Off';
    }
    if (key === 'nicknameMode') {
      return NICKNAME_LABELS[store.state.game.nicknameMode] ?? NICKNAME_LABELS.ask;
    }
    if (key === 'battleStyle') {
      return BATTLE_STYLE_LABELS[store.state.game.battleStyle] ?? BATTLE_STYLE_LABELS.shift;
    }
    if (key === 'damageNumbers') {
      return store.state.game.damageNumbers !== false ? 'On' : 'Off';
    }
    if (key === 'alwaysRun') {
      return store.state.game.alwaysRun ? 'On' : 'Off';
    }
    if (key === 'autoSurf') {
      return store.state.game.autoSurf ? 'On' : 'Off';
    }
    return '';
  }

  /**
   * ▲▼: the next option, the tab strip coming between the last option and the first. The list scrolls back to
   * the top with the cursor on the strip.
   */
  nav(delta) {
    this.tabs.nav(delta);
    if (this.tabs.onTabs) this._top = 0;
    this._rebuild();
  }

  _rebuild() {
    this.menu._clearSubTexts();
    this.build();
  }

  /** ◄►: on the tab strip the next tab, wrapping; on an option its next value. */
  cycle(delta) {
    if (this.tabs.tabNav(delta)) {
      this._top = 0;
      this._rebuild();
      return;
    }
    const { key } = this._visibleOptions()[this.tabs.cursor];
    if (key === 'character') {
      const sprites = Object.keys(playerSprites());
      if (sprites.length) {
        const idx  = sprites.indexOf(store.state.game.playerSprite);
        const next = sprites[(idx + delta + sprites.length) % sprites.length];
        store.commit('game/SET_PLAYER_SPRITE', next);
        this.menu.scene.game.events.emit('player-sprite-change', next);
      }
    } else if (key === 'textSpeed') {
      const idx  = TEXT_SPEEDS.indexOf(store.state.game.textSpeed);
      const next = TEXT_SPEEDS[(idx + delta + TEXT_SPEEDS.length) % TEXT_SPEEDS.length];
      store.commit('game/SET_TEXT_SPEED', next);
    } else if (key === 'bgmVolume') {
      const prev = store.state.game.bgmVolume;
      const next = Math.min(20, Math.max(0, prev + delta));
      store.commit('game/SET_BGM_VOLUME', next);
      this.menu.scene.game.events.emit('bgm-volume-change', next);
      if (prev === 0 && next > 0) resumeBgm(this.menu.scene);
    } else if (key === 'sfxVolume') {
      const next = Math.min(20, Math.max(0, store.state.game.sfxVolume + delta));
      store.commit('game/SET_SFX_VOLUME', next);
      if (next === 0) stopSfx(this.menu.scene);
    } else if (key === 'uiScale') {
      const cur  = store.state.game.uiScale;
      const idx  = UI_SCALES.reduce(
        (best, v, i) => Math.abs(v - cur) < Math.abs(UI_SCALES[best] - cur) ? i : best,
        0,
      );
      const next = UI_SCALES[Math.min(UI_SCALES.length - 1, Math.max(0, idx + delta))];
      store.commit('game/SET_UI_SCALE', next);
      this.menu.scene.game.events.emit('ui-scale-change', next);
    } else if (key === 'fov') {
      const next = Math.min(FOV_MAX, Math.max(FOV_MIN, (store.state.game.fov ?? FOV_DEFAULT) + delta));
      store.commit('game/SET_FOV', next);
    } else if (key === 'windowTheme') {
      const keys = windowThemeChoices();
      const idx  = keys.indexOf(windowThemeKey());
      const next = keys[(idx + delta + keys.length) % keys.length];
      store.commit('game/SET_WINDOW_THEME', next);
      // OverworldUI re-skins the menu (rebuilding this screen) and the textbox.
      this.menu.scene.game.events.emit('window-theme-change', next);
      return;
    } else if (key === 'followerPokemon') {
      const next = !store.state.game.gameFlags.follower_pokemon;
      store.commit('game/PATCH_FLAGS', { follower_pokemon: next });
      this.menu.scene.game.events.emit('follower-pokemon-change', next);
    } else if (key === 'nicknameMode') {
      store.commit('game/SET_NICKNAME_MODE', cycleValue(NICKNAME_MODES, store.state.game.nicknameMode, delta));
    } else if (key === 'battleStyle') {
      store.commit('game/SET_BATTLE_STYLE', cycleValue(BATTLE_STYLES, store.state.game.battleStyle, delta));
    } else if (key === 'damageNumbers') {
      store.commit('game/SET_DAMAGE_NUMBERS', store.state.game.damageNumbers === false);
    } else if (key === 'alwaysRun') {
      store.commit('game/SET_ALWAYS_RUN', !store.state.game.alwaysRun);
    } else if (key === 'autoSurf') {
      store.commit('game/SET_AUTO_SURF', !store.state.game.autoSurf);
    }
    this._rebuild();
  }

  /** A: on the tab strip, into the tab's options; on an option, its next value. */
  confirm() {
    if (!this.tabs.onTabs) this.cycle(1);
    else if (this.tabs.enter()) this._rebuild();
  }
}
