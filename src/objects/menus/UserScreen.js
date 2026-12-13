import { gameState, getPlaytime, saveGame } from '@Data/gameState.js';
import store from '../../store/index.js';
import { formatTid } from '@Utilities';
import { MAX_NAME_LEN, sanitizeName } from '@Utilities/sanitizeName.js';
import { openNamingScreen } from '@Utilities/namingScreen.js';
import { multiplayerClient } from '@/multiplayer/Client.js';
import { getGameDef } from '@Data/gameDef.js';
import { trainerSpritePath } from '../../battle/toBattleConfig.js';
import { KitPanel, PANEL, columnLayout, gen3Caps, mapLabel } from './kitPanel.js';

/** The screen's choices: each name is changed on its own. */
export const USER_ACTIONS = Object.freeze([
  { label: 'CHANGE NAME', value: 'player', help: 'Change the name you go by, here and online.' },
  { label: "CHANGE RIVAL'S NAME", value: 'rival', help: "Change your rival's name." },
]);

/** A row's height (logical px). */
const ROW = 18;

/** Play time as H:MM:SS. */
export function formatPlaytime(seconds) {
  const secs = Math.max(0, Math.floor(seconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/**
 * The trainer screen (the main menu's row with the player's name), drawn with battle's UI kit as a trainer card:
 * the player's battle picture, name and ID on the left; rival, money, Pokédex, time, place and badges on the right;
 * below them the names that can be changed, each explained in the message box.
 */
export default class UserScreen {
  constructor(menu) {
    this.menu = menu;
    /** The cursor in USER_ACTIONS. */
    this.cursor = 0;
  }

  /** The card's facts, label and value. */
  _factRows() {
    const game = store.state.game;
    const flags = game.gameFlags ?? {};
    const facts = [
      { label: 'RIVAL', value: gen3Caps(game.rivalName || '—') },
      { label: 'MONEY', value: `$${(game.money ?? 0).toLocaleString('en-US')}` },
    ];
    if (flags.has_pokedex) {
      const entries = Object.values(store.getters?.['pokedex/entries'] ?? {});
      const seen = entries.filter(e => e?.seen || e?.caught).length;
      const caught = entries.filter(e => e?.caught).length;
      facts.push({ label: 'POKéDEX', value: `${caught} OWN  ${seen} SEEN` });
    }
    facts.push(
      { label: 'TIME', value: formatPlaytime(getPlaytime()) },
      { label: 'PLACE', value: mapLabel(this.menu.scene.registry?.get?.('map') ?? gameState.currentMap) },
    );
    return facts;
  }

  build() {
    const kit = new KitPanel(this.menu);
    const L = columnLayout(PANEL);
    const pad = L.card.y - (L.pager.y + L.pager.height);
    this._card(kit, { ...L.card, y: L.pager.y, height: L.card.y + L.card.height - L.pager.y });
    kit.hints(L.hints, ['▲▼  CHOOSE', 'Z  CHANGE', 'X  BACK']);

    // The facts over the actions, in the list's place.
    const actionsH = USER_ACTIONS.length * ROW + 12;
    const actions = { ...L.list, y: L.list.y + L.list.height - actionsH, height: actionsH };
    const facts = { ...L.list, height: actions.y - pad - L.list.y };
    this._drawFacts(kit, facts);
    kit.list(actions, USER_ACTIONS, {
      cursor: this.cursor, rowHeight: ROW,
      draw: (action, row) => kit.textOn(row.x, row.cy, action.label, row.style, { size: 12 }),
    });
    kit.message(L.message, USER_ACTIONS[this.cursor].help);
  }

  /** The player's battle picture, name and ID No. */
  _card(kit, r) {
    const inner = kit.window(r, 'info').inner;
    const game = store.state.game;
    const cx = r.x + r.width / 2;
    const ART = 96;
    const artY = Math.round(r.y + inner.y + (inner.height - (ART + 40)) / 2 + ART / 2);
    const sprite = game.playerSprite;
    const path = trainerSpritePath(sprite, getGameDef().playerSprites);
    if (path) kit.art({ key: `trainer-${sprite}`, path }, cx, artY, ART);
    const nameY = artY + ART / 2 + 14;
    kit.textOn(cx, nameY, gen3Caps(game.playerName), 'info', { size: 14, originX: 0.5 });
    kit.textOn(cx, nameY + 18, `ID No. ${formatTid(game.trainerId)}`, 'infoDim', { size: 11, originX: 0.5 });
  }

  /** The facts, label and value a row each, and a pip per badge under them. */
  _drawFacts(kit, r) {
    const inner = kit.window(r).inner;
    const facts = this._factRows();
    const badges = getGameDef().badgeFlags ?? [];
    const rows = facts.length + (badges.length ? 1 : 0);
    const step = Math.min(22, inner.height / rows);
    const x = r.x + inner.x + 6;
    const right = r.x + inner.x + inner.width - 6;
    const top = r.y + inner.y + (inner.height - step * rows) / 2;
    facts.forEach((f, i) => {
      const cy = top + step * (i + 0.5);
      kit.textOn(x, cy, f.label, 'windowDim', { size: 11 });
      kit.textOn(right, cy, f.value, 'window', { size: 12, originX: 1 });
    });
    if (badges.length) {
      const flags = store.state.game.gameFlags ?? {};
      const cy = top + step * (facts.length + 0.5);
      kit.textOn(x, cy, 'BADGES', 'windowDim', { size: 11 });
      const span = badges.length * 8 + (badges.length - 1) * 5;
      kit.pips(right - span / 2, Math.round(cy - 4), badges.length, i => !!flags[badges[i]], { size: 8, gap: 5 });
    }
  }

  /** Move the cursor (wrapping) and redraw. */
  nav(delta) {
    if (this._renaming) return;
    const len = USER_ACTIONS.length;
    this.cursor = (this.cursor + delta + len) % len;
    this.menu._clearSubTexts();
    this.build();
  }

  /**
   * Confirm = the naming screen for the chosen name: the trainer's, or the rival's (`{rival}` in text and the
   * rival's name in battle). A blank or unchanged name keeps it. A change is saved to the active slot at once and
   * the panel is rebuilt so it shows without closing the menu.
   */
  async confirm() {
    if (this._renaming) return;
    this._renaming = true;
    try {
      await this.rename(USER_ACTIONS[this.cursor].value);
    } finally {
      this._renaming = false;
    }
  }

  /**
   * Ask for one name and keep it.
   * @param {'player'|'rival'} which
   */
  async rename(which) {
    const { scene } = this.menu;
    if (which === 'player') {
      const player = await askName(scene, 'YOUR NAME?', store.state.game.playerName);
      if (!player) return;
      store.state.game.playerName = player;
      // Push to the relay so peers see the new name without us reconnecting.
      // No-op if we're offline.
      multiplayerClient.updateProfile({ name: player });
    } else {
      const rival = await askName(scene, "RIVAL's name?", store.state.game.rivalName);
      if (!rival) return;
      store.state.game.rivalName = rival;
    }
    saveGame(); // writes sw_game_slot<activeSlot> synchronously

    this.menu._clearSubTexts();
    this.build();
  }
}

/**
 * A name from the naming screen: null when left blank, '' when unusable or unchanged, else the name made safe for
 * the text boxes (src/utilities/sanitizeName.js). Up to MAX_NAME_LEN, as names have always been allowed here
 * (FR gives the player and rival 7).
 * @param {Phaser.Scene} scene
 * @param {string} title
 * @param {string} [current]
 * @returns {Promise<string|null>}
 */
async function askName(scene, title, current = '') {
  const raw = await openNamingScreen(scene, { title, maxChars: MAX_NAME_LEN });
  if (raw == null) return null;
  const name = sanitizeName(raw);
  return name && name !== current ? name : '';
}
