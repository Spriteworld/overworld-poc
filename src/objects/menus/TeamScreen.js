import { gameState } from '@Data/gameState.js';
import store from '../../store/index.js';
import { PartyScreen, FIELD_PARTY_MENU } from '@spriteworld/battle';
import { gameGeneration, genderSymbol, monIsShiny } from '@Utilities/monInfo.js';
import { openNamingScreen } from '@Utilities/namingScreen.js';
import { MAX_NAME_LEN, sanitizeName } from '@Utilities/sanitizeName.js';
import { ASSETS_BASE } from '../../battle/assetsBase.js';
import { SX, SY, SW, SH } from './layout.js';
import { KIT_SCALE } from './kit.js';
import { partyToMonViews } from './monViewAdapter.js';
import { getDex } from '@Data/dex.js';

/** Logical px the party screen keeps clear inside the sub panel's frame. */
const INSET = 4;

/** A card's sub-menu: battle's field menu with NICKNAME before CANCEL. */
export const TEAM_MENU = Object.freeze([
  ...FIELD_PARTY_MENU.filter(item => item.value !== 'cancel'),
  { label: 'NICKNAME', value: 'nickname' },
  ...FIELD_PARTY_MENU.filter(item => item.value === 'cancel'),
]);

/**
 * The pause menu's POKéMON screen: battle's shared `PartyScreen` (the same cards, detail pane and summary as
 * the battle's party menu; battle docs/SharedPartyUI.md), laid out in the sub panel at KIT_SCALE.
 * SWITCH / SUMMARY / NICKNAME / CANCEL on a card; SWITCH swaps two party slots through the store, NICKNAME opens
 * the naming screen for the Pokémon.
 *
 * OverworldUI's InputManager drives it: PauseMenu passes each action to `handle`.
 */
export default class TeamScreen {
  constructor(menu) {
    this.menu   = menu;
    /** The cursor card, kept across rebuilds (theme change, reopening). */
    this.cursor = 0;
    /** The shared screen while the team route is up. */
    this.screen = null;
    this._closed = false;
    this._naming = false;
  }

  reset() {
    this.cursor = 0;
    this.screen = null;
  }

  /** The current party as mon views. */
  _party() {
    if (!this.menu.dex) this.menu.dex = getDex();
    return partyToMonViews(gameState.party, this.menu.dex, gameGeneration());
  }

  /**
   * Build the screen (the menu has cleared the sub panel).
   * @param {{summary?: number|null}} [opts] - open straight on this slot's summary
   */
  build({ summary = null } = {}) {
    if (this.screen) this.cursor = this.screen.index;
    const { menu } = this;
    const scale = KIT_SCALE;
    const screen = new PartyScreen(menu.scene, {
      theme: menu.theme,
      rect: { x: INSET, y: INSET, width: SW / scale - INSET * 2, height: SH / scale - INSET * 2 },
      shade: false,
      generation: gameGeneration(),
      basePath: ASSETS_BASE,
      summaryHint: '◄► PAGE   ▲▼ POKéMON   X BACK',
      add: false,
    });
    screen.setPosition(SX, SY).setScale(scale);
    menu.reg(screen);
    this.screen = screen;
    this._closed = false;
    const party = this._party();
    const first = Math.max(0, party.findIndex(Boolean));
    screen.open(party, {
      prompt: 'Choose a POKéMON.',
      menu: TEAM_MENU,
      swap: 'switch',
      index: party[this.cursor] ? this.cursor : first,
      onSwap: (a, b) => {
        store.commit('party/SWAP', { a, b });
        screen.setParty(this._party(), b);
      },
      onPick: (index, value) => {
        if (value === 'nickname') this.nickname(index);
      },
      onClose: () => { this._closed = true; },
    });
    if (summary != null && party[summary]) screen.openSummary(summary);
  }

  /**
   * NICKNAME: the naming screen for the Pokémon in this slot, starting from its nickname. Leaving it blank keeps
   * the name it has. The naming screen takes the input while it is open, so the menu underneath gets none.
   * @param {number} index - the party slot
   * @returns {Promise<void>}
   */
  async nickname(index) {
    const mon = gameState.party[index];
    if (!mon || this._naming) return;
    this._naming = true;
    const screen = this.screen;
    try {
      const typed = await openNamingScreen(this.menu.scene, {
        title: `${screen?.party[index]?.name ?? 'POKéMON'}'s nickname?`,
        maxChars: MAX_NAME_LEN,
        initial: mon.nickname ?? '',
        mon: { species: mon.species, shiny: monIsShiny(mon), gender: genderSymbol(mon) },
      });
      if (sanitizeName(typed ?? '')) store.commit('party/SET_NICKNAME', { pid: mon.pid, nickname: typed });
    } finally {
      this._naming = false;
    }
    if (this.screen === screen && screen?.active) screen.setParty(this._party(), index);
  }

  /**
   * A UI action from the pause menu.
   * @param {'up'|'down'|'left'|'right'|'confirm'|'cancel'} action
   * @returns {boolean} false when the screen asked to close (cancel on the list)
   */
  handle(action) {
    if (!this.screen) return false;
    this._closed = false;
    this.screen.handle(action);
    this.cursor = this.screen.index;
    return !this._closed;
  }
}
