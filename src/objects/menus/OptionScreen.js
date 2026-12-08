import store from '../../store/index.js';
import { stopSfx, resumeBgm } from '@Utilities/AudioManager.js';
import { addText } from '@spriteworld/battle';
import {
  SX, SY, SW, SH,
  TEXT_STYLE_BOLD, TEXT_STYLE_HINT,
} from './layout.js';
import { kitMenu, KIT_SCALE, KIT_TEXT_SIZE } from './kit.js';
import { windowThemeChoices, windowThemeKey, windowThemeLabel } from '@Utilities/windowTheme.js';
import { playerSprites } from '../../data/gameDef.js';
import { FOV_MIN, FOV_MAX, FOV_DEFAULT } from '@Utilities/fovZoom.js';
import { UI_SCALES } from '@Utilities/uiScale.js';

const TEXT_SPEEDS = ['normal', 'fast', 'instant'];
const TEXT_SPEED_LABELS = { normal: 'Normal', fast: 'Fast', instant: 'Instant' };

/** FOV step label: 'GBA' at the narrow end, 'Max' at the widest. */
export function formatFov(v) {
  if (v === FOV_MIN) return 'GBA';
  if (v === FOV_MAX) return 'Max';
  return String(v);
}


const GROUPS = [
  {
    label: 'Game',
    options: [
      { key: 'character',       label: 'Character'        },
      { key: 'textSpeed',       label: 'Text Speed'       },
      { key: 'followerPokemon', label: 'Follower Pokémon'  },
      { key: 'alwaysRun',       label: 'Always Run',       requires: 'has_running_shoes' },
      { key: 'autoSurf',        label: 'Auto Surf',        requires: 'has_surf' },
    ],
  },
  {
    label: 'Graphics & Sound',
    options: [
      { key: 'bgmVolume',    label: 'BGM Vol'  },
      { key: 'sfxVolume',    label: 'SFX Vol'  },
      { key: 'uiScale',     label: 'UI Scale' },
      { key: 'windowTheme', label: 'Window Theme' },
      { key: 'fov',         label: 'FOV'      },
    ],
  },
];

const ROW_H   = 26;
const LIST_X  = SX + 12;
const LIST_Y  = SY + 34;
const LIST_W  = SW - 24;
const LIST_PAD = 12; // authored px between the list window's edge and its rows

export default class OptionScreen {
  constructor(menu) {
    this.menu    = menu;
    this._cursor = 0;
  }

  show() {
    this._cursor = 0;
    this.build();
  }

  _visibleOptions() {
    const flags = store.state.game.gameFlags ?? {};
    const flat = [];
    for (const group of GROUPS) {
      for (const o of group.options) {
        if (!o.requires || flags[o.requires]) flat.push(o);
      }
    }
    return flat;
  }

  /**
   * The list rows: a dim, unselectable header per group, then its options.
   * `optionRow[i]` is the list row of visible option i.
   */
  _rows() {
    const flags = store.state.game.gameFlags ?? {};
    const items = [];
    const optionRow = [];
    for (const group of GROUPS) {
      items.push({ label: group.label, disabled: true });
      for (const o of group.options) {
        if (o.requires && !flags[o.requires]) continue;
        optionRow.push(items.length);
        items.push({ label: o.label, value: o.key, detail: '◀ ' + this._getValue(o.key) + ' ▶' });
      }
    }
    return { items, optionRow };
  }

  build() {
    const { scene, reg } = this.menu;

    reg(scene.add.text(SX + 16, SY + 4, 'OPTIONS', TEXT_STYLE_BOLD));

    const { items, optionRow } = this._rows();
    this._cursor = Math.min(this._cursor, optionRow.length - 1);
    const list = reg(kitMenu(scene, LIST_X, LIST_Y, LIST_W, items.length * ROW_H + LIST_PAD * 2, {
      theme: this.menu.theme,
      items,
      index: optionRow[this._cursor],
      rowHeight: ROW_H,
    }));

    // Character row: the player's head after the label.
    const charIdx = items.findIndex(it => it.value === 'character');
    const spriteKey = store.state.game.playerSprite;
    if (charIdx >= 0 && scene.textures.exists(spriteKey)) {
      const theme = this.menu.theme;
      const probe = addText(scene, 0, 0, items[charIdx].label, theme, 'window', { size: KIT_TEXT_SIZE, add: false });
      const labelW = probe.displayWidth * KIT_SCALE;
      probe.destroy();
      const inner = list.getAt(0).inner; // the list's Window
      const head = scene.add.sprite(
        LIST_X + (inner.x + 8) * KIT_SCALE + labelW + 6,
        LIST_Y + inner.y * KIT_SCALE + charIdx * ROW_H - 4,
        spriteKey, 0,
      );
      head.setCrop(0, 0, 32, 32);
      head.setScale(0.5);
      head.setOrigin(0, 0);
      reg(head);
    }

    reg(scene.add.text(SX + SW - 16, SY + SH - 32,
      '▲▼ select   ◀▶ change   X  back', TEXT_STYLE_HINT)).setOrigin(1, 0);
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
    if (key === 'alwaysRun') {
      return store.state.game.alwaysRun ? 'On' : 'Off';
    }
    if (key === 'autoSurf') {
      return store.state.game.autoSurf ? 'On' : 'Off';
    }
    return '';
  }

  nav(delta) {
    const len = this._visibleOptions().length;
    this._cursor = (this._cursor + delta + len) % len;
    this.menu._clearSubTexts();
    this.build();
  }

  cycle(delta) {
    const visible = this._visibleOptions();
    const { key } = visible[this._cursor];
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
    } else if (key === 'alwaysRun') {
      store.commit('game/SET_ALWAYS_RUN', !store.state.game.alwaysRun);
    } else if (key === 'autoSurf') {
      store.commit('game/SET_AUTO_SURF', !store.state.game.autoSurf);
    }
    this.menu._clearSubTexts();
    this.build();
  }

  confirm() {
    this.cycle(1);
  }
}
