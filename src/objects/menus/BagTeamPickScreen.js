import { gameState } from '@Data/gameState.js';
import store from '../../store/index.js';
import { applyRareCandy } from '@Data/items/rareCandyEffect.js';
import { timeOfDay } from '../../battle/toBattleConfig.js';
import {
  getSpeciesDisplayName, ITEM_IDS, VITAMIN_STATS, applyVitamin, applyPpUp,
} from '@spriteworld/data';
import { PartyScreen, PARTY_METRICS } from '@spriteworld/battle';
import { moveName, movePp, gameGeneration } from '@Utilities/monInfo.js';
import { getDex } from '@Data/dex.js';
import { ASSETS_BASE } from '../../battle/assetsBase.js';
import { SX, SY, SW, SH } from './layout.js';
import { KIT_SCALE, kitMenu } from './kit.js';
import { partyToMonViews } from './monViewAdapter.js';

/** Items used on a party Pokémon from the bag, and whether they then need a move picked. */
const PP_ITEMS = ['pp_up', 'pp_max'];

/** The stat names in "X's ATTACK rose." (stored stat key → text). Gen 1/2 Calcium raises SPECIAL. */
const STAT_TEXT = {
  hp: 'HP', attack: 'ATTACK', defense: 'DEFENSE', spAttack: 'SP. ATK', spDefense: 'SP. DEF', speed: 'SPEED',
};

/** True when the bag item is used by picking a party Pokémon (BagScreen sends these here). */
export function isPartyItem(id) {
  return id === ITEM_IDS.RARE_CANDY || id in VITAMIN_STATS || PP_ITEMS.includes(id);
}

/** Logical px the party screen keeps clear inside the sub panel's frame (as the POKéMON screen). */
const INSET = 4;
/** The PP items' move menu: wide enough for a move name and its PP. */
const MOVE_MENU_W = 132;

/**
 * Use a bag item on a party Pokémon: Rare Candy, the vitamins (data `applyVitamin`) and PP Up / PP Max
 * (data `applyPpUp`, after a move is picked). The Pokémon is picked on battle's `PartyScreen`, the POKéMON screen's
 * cards and detail pane, with the item's question in its prompt; a PP item then lists the Pokémon's moves over the
 * prompt's right end. Party members are stored Pokémon; the result is committed with `party/APPLY_RARE_CANDY` or
 * `party/SET_MON` and the item is used up only when it had an effect.
 */
export default class BagTeamPickScreen {
  constructor(menu) {
    this.menu   = menu;
    this.cursor = 0;
    /** Party index whose move is being picked (PP items), or null while picking the Pokémon. */
    this.movePickFor = null;
    this.moveCursor  = 0;
    /** The shared party screen while the route is up. */
    this.screen = null;
  }

  _itemId() {
    const useItem = this.menu.pendingUseItem;
    return useItem?.id ?? useItem;
  }

  _itemName() {
    const useItem = this.menu.pendingUseItem;
    return String(useItem?.label ?? useItem ?? 'ITEM').toUpperCase().replace(/É/g, 'é');
  }

  _monName(mon) {
    if (mon?.nickname) return mon.nickname;
    if (!this.menu.dex) this.menu.dex = getDex();
    const entry = this.menu.dex.getPokemonById(mon?.species);
    return entry ? getSpeciesDisplayName(entry) : 'Pokémon';
  }

  _toast(text) {
    this.menu.scene.game.events.emit('toast', text);
  }

  /** The party as mon views (slots as stored, so a view's index is the party slot). */
  _views() {
    if (!this.menu.dex) this.menu.dex = getDex();
    return partyToMonViews(gameState.party, this.menu.dex, gameGeneration());
  }

  build() {
    const { menu } = this;
    const scale = KIT_SCALE;
    const rect = { x: INSET, y: INSET, width: SW / scale - INSET * 2, height: SH / scale - INSET * 2 };
    const screen = new PartyScreen(menu.scene, {
      theme: menu.theme, rect, shade: false, generation: gameGeneration(), basePath: ASSETS_BASE, add: false,
    });
    screen.setPosition(SX, SY).setScale(scale);
    menu.reg(screen);
    this.screen = screen;
    const party = this._views();
    const first = Math.max(0, party.findIndex(Boolean));
    const picking = this.movePickFor != null;
    screen.open(party, {
      prompt: picking ? `Boost which of ${this._monName(gameState.party[this.movePickFor])}'s moves?`
        : `Use ${this._itemName()} on which POKéMON?`,
      menu: null,
      index: party[picking ? this.movePickFor : this.cursor] ? (picking ? this.movePickFor : this.cursor) : first,
      onPick: (index) => { this.cursor = index; this._pick(index); },
    });
    if (picking) this._moveMenu(rect);
  }

  /** The PP item's moves (PP now / max) over the prompt's right end, as the party screen's action menu. */
  _moveMenu(rect) {
    const mon = gameState.party[this.movePickFor];
    const items = (mon?.moves ?? []).map((m) => {
      const pp = movePp(m);
      return { label: moveName(m).toUpperCase(), value: 'move', detail: `${pp.current}/${pp.max}` };
    });
    items.push({ label: 'CANCEL', value: 'cancel' });
    const { menuRow } = PARTY_METRICS;
    const h = items.length * menuRow + 10;
    const x = rect.x + rect.width - MOVE_MENU_W - 2;
    const y = rect.y + rect.height - h - 2;
    this._moveItems = items;
    this.menu.reg(kitMenu(this.menu.scene, SX + x * KIT_SCALE, SY + y * KIT_SCALE, MOVE_MENU_W * KIT_SCALE, h * KIT_SCALE, {
      theme: this.menu.theme, items, index: this.moveCursor, rowHeight: menuRow * KIT_SCALE, textSize: 11,
    }));
  }

  rebuild() {
    this.menu._clearSubTexts();
    this.build();
  }

  nav(delta) {
    if (this.movePickFor != null) {
      const len = (this._moveItems ?? []).length;
      this.moveCursor = (this.moveCursor + delta + len) % Math.max(1, len);
      this.rebuild();
      return;
    }
    this.screen?.handle(delta < 0 ? 'up' : 'down');
    this.cursor = this.screen?.index ?? this.cursor;
  }

  /** X while picking a move goes back to the Pokémon list. Returns true when consumed. */
  back() {
    if (this.movePickFor == null) return false;
    this.movePickFor = null;
    this.rebuild();
    return true;
  }

  confirm() {
    if (this.movePickFor != null) {
      if (this._moveItems?.[this.moveCursor]?.value === 'cancel') { this.back(); return; }
      this._usePpItem(gameState.party[this.movePickFor], this.moveCursor, this._itemId());
      return;
    }
    this.screen?.handle('confirm');
  }

  /** A Pokémon was picked on the party screen. */
  _pick(index) {
    const mon = gameState.party[index];
    const itemId = this._itemId();
    if (!mon) return;
    if (itemId === ITEM_IDS.RARE_CANDY) { this._useRareCandy(mon); return; }
    if (itemId in VITAMIN_STATS)        { this._useVitamin(mon, itemId); return; }
    if (PP_ITEMS.includes(itemId)) {
      this.movePickFor = index;
      this.moveCursor  = 0;
      this.rebuild();
    }
  }

  _useRareCandy(mon) {
    const time = this.menu.scene.game.scene.getScene?.('TimeOverlay')?.time;
    const result = applyRareCandy(mon, undefined, { timeOfDay: timeOfDay(time) });
    if (!result.success) { this._toast(result.message); return; }

    store.commit('party/APPLY_RARE_CANDY', {
      pid:                 mon.pid,
      newLevel:            result.newLevel,
      newExp:              result.newExp,
      readyToEvolve:       result.readyToEvolve,
      newMoves:            result.newMoves,
      pendingMovesToLearn: result.pendingMovesToLearn,
    });
    store.commit('bag/USE_ITEM', ITEM_IDS.RARE_CANDY);
    this._toast(`${this._monName(mon)} ${result.message}`);

    // If evolution triggered, signal OverworldUI to launch EvolutionScene.
    if (result.readyToEvolve != null) {
      this.menu.scene.game.events.emit('overworld-item-result', {
        pid:           mon.pid,
        readyToEvolve: result.readyToEvolve,
      });
    }
    this._finish();
  }

  _useVitamin(mon, itemId) {
    const gen = gameGeneration();
    const { ok, mon: next } = applyVitamin(mon, itemId, gen);
    if (!ok) { this._toast("It won't have any effect."); return; }
    store.commit('party/SET_MON', next);
    store.commit('bag/USE_ITEM', itemId);
    const stat = gen <= 2 && itemId === 'calcium' ? 'SPECIAL' : STAT_TEXT[VITAMIN_STATS[itemId]];
    this._toast(`${this._monName(mon)}'s ${stat} rose.`);
    this._finish();
  }

  _usePpItem(mon, moveIndex, itemId) {
    if (!mon) return;
    const { ok, mon: next } = applyPpUp(mon, moveIndex, itemId, gameGeneration());
    if (!ok) { this._toast("It won't have any effect."); return; }
    store.commit('party/SET_MON', next);
    store.commit('bag/USE_ITEM', itemId);
    this._toast(`${moveName(next.moves[moveIndex]).toUpperCase()}'s PP increased.`);
    this._finish();
  }

  /** Reset and return to the bag, where it was. */
  _finish() {
    this.menu.pendingUseItem = null;
    this.cursor              = 0;
    this.movePickFor         = null;
    this.moveCursor          = 0;
    this.screen              = null;
    this.menu._transitionTo('bag', { keep: true });
  }
}
