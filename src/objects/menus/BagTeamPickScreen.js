import { gameState } from '@Data/gameState.js';
import store from '../../store/index.js';
import { applyRareCandy } from '@Data/items/rareCandyEffect.js';
import {
  getSpeciesDisplayName, ITEM_IDS, VITAMIN_STATS, applyVitamin, applyPpUp,
} from '@spriteworld/pokemon-data';
import {
  SX, SY, SW, SH, PAD,
  TEXT_STYLE, TEXT_STYLE_BOLD, TEXT_STYLE_BODY, TEXT_STYLE_HINT, TEXT_STYLE_SM,
} from './layout.js';
import { monHp, moveName, movePp, gameGeneration } from '@Utilities/monInfo.js';
import { getDex } from '@Data/dex.js';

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

const ROW_H   = 44;
const START_Y = SY + 52;

/**
 * Use a bag item on a party Pokémon: Rare Candy, the vitamins (data `applyVitamin`) and PP Up / PP Max
 * (data `applyPpUp`, after a move is picked). Party members are stored Pokémon; the result is committed with
 * `party/APPLY_RARE_CANDY` or `party/SET_MON` and the item is used up only when it had an effect.
 */
export default class BagTeamPickScreen {
  constructor(menu) {
    this.menu   = menu;
    this.cursor = 0;
    /** Party index whose move is being picked (PP items), or null while picking the Pokémon. */
    this.movePickFor = null;
    this.moveCursor  = 0;
  }

  _party() {
    return gameState.party.filter(Boolean);
  }

  _itemId() {
    const useItem = this.menu.pendingUseItem;
    return useItem?.id ?? useItem;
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

  build() {
    if (this.movePickFor != null) { this._buildMovePick(); return; }

    const { scene, reg } = this.menu;
    const useItem  = this.menu.pendingUseItem;
    const itemLabel = useItem?.label ?? useItem;
    const party    = this._party();

    if (!this.menu.dex) this.menu.dex = getDex();
    const dex = this.menu.dex;

    reg(scene.add.text(SX + PAD, SY + 4, `USE ${itemLabel.toUpperCase()}`, TEXT_STYLE_BOLD));
    reg(scene.add.text(SX + PAD, SY + 26, 'Choose a Pokémon', TEXT_STYLE_BODY));

    party.forEach((mon, i) => {
      const y          = START_Y + i * ROW_H;
      const isSelected = i === this.cursor;
      const entry      = dex.getPokemonById(mon.species);
      const name       = entry ? getSpeciesDisplayName(entry).toUpperCase() : `#${mon.species}`;
      const hp         = monHp(mon);
      const fainted    = hp.current <= 0;
      const color      = fainted ? '#888888' : '#181818';

      this._drawRow(SX + PAD, y, SW - PAD * 2, isSelected);
      reg(scene.add.text(SX + PAD + 10, y + 6, `${name}  Lv.${mon.level}`, { ...TEXT_STYLE_BOLD, color }));
      reg(scene.add.text(SX + PAD + 10, y + 24,
        fainted ? 'Fainted' : `HP ${hp.current} / ${hp.max}`,
        { ...TEXT_STYLE_SM, color: fainted ? '#cc0000' : '#555555' }
      ));
    });

    reg(scene.add.text(SX + SW - 16, SY + SH - 32, '▲▼ choose   Z  use   X  back', TEXT_STYLE_HINT)).setOrigin(1, 0);
  }

  _drawRow(x, y, w, isSelected) {
    const g = this.menu.scene.add.graphics();
    g.fillStyle(isSelected ? 0xddeeff : 0xf0f0f0, 1);
    g.fillRoundedRect(x, y, w, ROW_H - 4, 4);
    if (isSelected) {
      g.lineStyle(2, 0x3399ff, 1);
      g.strokeRoundedRect(x, y, w, ROW_H - 4, 4);
    }
    this.menu.reg(g);
  }

  /** The move list for PP Up / PP Max. */
  _buildMovePick() {
    const { scene, reg } = this.menu;
    const mon = this._party()[this.movePickFor];
    const itemLabel = this.menu.pendingUseItem?.label ?? this._itemId();

    reg(scene.add.text(SX + PAD, SY + 4, `USE ${String(itemLabel).toUpperCase()}`, TEXT_STYLE_BOLD));
    reg(scene.add.text(SX + PAD, SY + 26, `Boost which of ${this._monName(mon)}'s moves?`, TEXT_STYLE_BODY));

    (mon?.moves ?? []).forEach((m, i) => {
      const y  = START_Y + i * ROW_H;
      const pp = movePp(m);
      this._drawRow(SX + PAD, y, SW - PAD * 2, i === this.moveCursor);
      reg(scene.add.text(SX + PAD + 10, y + 6, moveName(m).toUpperCase(), TEXT_STYLE_BOLD));
      reg(scene.add.text(SX + PAD + 10, y + 24, `PP ${pp.current} / ${pp.max}`, { ...TEXT_STYLE_SM, color: '#555555' }));
    });

    reg(scene.add.text(SX + SW - 16, SY + SH - 32, '▲▼ choose   Z  use   X  back', TEXT_STYLE_HINT)).setOrigin(1, 0);
  }

  nav(delta) {
    if (this.movePickFor != null) {
      const len = this._party()[this.movePickFor]?.moves?.length ?? 0;
      this.moveCursor = Math.max(0, Math.min(len - 1, this.moveCursor + delta));
    } else {
      const len   = this._party().length;
      this.cursor = Math.max(0, Math.min(len - 1, this.cursor + delta));
    }
    this.menu._clearSubTexts();
    this.build();
  }

  /** X while picking a move goes back to the Pokémon list. Returns true when consumed. */
  back() {
    if (this.movePickFor == null) return false;
    this.movePickFor = null;
    this.menu._clearSubTexts();
    this.build();
    return true;
  }

  confirm() {
    const party   = this._party();
    const itemId  = this._itemId();
    if (this.movePickFor != null) { this._usePpItem(party[this.movePickFor], this.moveCursor, itemId); return; }

    const mon = party[this.cursor];
    if (!mon) return;
    if (itemId === ITEM_IDS.RARE_CANDY) { this._useRareCandy(mon); return; }
    if (itemId in VITAMIN_STATS)        { this._useVitamin(mon, itemId); return; }
    if (PP_ITEMS.includes(itemId)) {
      this.movePickFor = this.cursor;
      this.moveCursor  = 0;
      this.menu._clearSubTexts();
      this.build();
    }
  }

  _useRareCandy(mon) {
    const result = applyRareCandy(mon);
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

  /** Reset and return to the bag. */
  _finish() {
    this.menu.pendingUseItem = null;
    this.cursor              = 0;
    this.movePickFor         = null;
    this.moveCursor          = 0;
    this.menu._transitionTo('bag');
  }
}
