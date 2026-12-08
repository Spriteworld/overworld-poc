import { gameState } from '@Data/gameState.js';
import store from '../../store/index.js';
import { PartyScreen, FIELD_PARTY_MENU } from '@spriteworld/battle';
import { gameGeneration } from '@Utilities/monInfo.js';
import { ASSETS_BASE } from '../../battle/assetsBase.js';
import { SX, SY, SW, SH } from './layout.js';
import { KIT_SCALE } from './kit.js';
import { partyToMonViews } from './monViewAdapter.js';
import { getDex } from '@Data/dex.js';

/** Logical px the party screen keeps clear inside the sub panel's frame. */
const INSET = 4;

/**
 * The pause menu's POKéMON screen: battle-pr's shared `PartyScreen` (the same cards, detail pane and summary as
 * the battle's party menu; battle-pr docs/SharedPartyUI.md), laid out in the sub panel at KIT_SCALE.
 * SWITCH / SUMMARY / CANCEL on a card; SWITCH swaps two party slots through the store.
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
      menu: FIELD_PARTY_MENU,
      swap: 'switch',
      index: party[this.cursor] ? this.cursor : first,
      onSwap: (a, b) => {
        store.commit('party/SWAP', { a, b });
        screen.setParty(this._party(), b);
      },
      onClose: () => { this._closed = true; },
    });
    if (summary != null && party[summary]) screen.openSummary(summary);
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
