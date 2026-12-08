import { getSpeciesDisplayName } from '@spriteworld/pokemon-data';
import ChoicePrompt from './ChoicePrompt.js';
import QuantityPrompt from './QuantityPrompt.js';
import { isKeyItem } from '../data/itemDefs.js';
import { pcItemRoom } from '../store/modules/bag.js';
import { monHp } from './monInfo.js';
import store from '../store/index.js';
import { getDex } from '@Data/dex.js';

const PARTY_MAX = 6;
const LIST_ROWS = 6; // visible rows in the withdraw / item lists (they can hold more)
const BAG_POCKETS = ['items', 'medicine', 'pokeballs', 'tms', 'keyItems'];

/**
 * The display name of a stored Pokémon: its nickname, else the species name.
 * @param {object} mon
 * @returns {string}
 */
export function pcMonName(mon) {
  if (mon?.nickname) return mon.nickname;
  try {
    return getSpeciesDisplayName(getDex().getPokemonById(mon.species)) || `#${mon.species}`;
  } catch {
    return `#${mon?.species}`;
  }
}

/**
 * Why the party member at `slot` can't be deposited, or null if it can. As in FRLG (pokemon_storage_system.c),
 * the party must keep at least one Pokémon that can battle (not fainted, not an egg).
 * @param {object[]} party
 * @param {number} slot
 * @returns {string|null}
 */
export function depositBlockedReason(party, slot) {
  if (party.length <= 1) return "Can't deposit the last POKéMON!";
  const othersAlive = party.some((mon, i) => i !== slot && mon && !mon.isEgg && monHp(mon).current > 0);
  return othersAlive ? null : "That's your last POKéMON!";
}

/**
 * The PC menus opened from a computer object.
 *
 * `personalComputer` (the bedroom PC; FRLG `BedroomPC` in `src/player_pc.c`) is item storage only:
 *
 *   "{PLAYER} booted up the PC."
 *   What would you like to do?    ITEM STORAGE / TURN OFF
 *   ITEM STORAGE:                 WITHDRAW ITEM / DEPOSIT ITEM / CANCEL
 *
 * `pokecenterComputer` (FRLG `data/scripts/pc.inc`):
 *
 *   "{PLAYER} booted up the PC."
 *   Which PC should be accessed?  SOMEONE'S PC (BILL'S PC once `not_someones_pc` is set) / {PLAYER}'s PC / LOG OFF
 *   POKéMON Storage System:       WITHDRAW POKéMON / DEPOSIT POKéMON / SEE YA!
 *   {PLAYER}'s PC:                the same item storage menus; TURN OFF goes back to "Which PC…"
 *
 * The box is the flat `party.box` list (no box grid yet); withdrawn Pokémon go to the end of the party. Item storage
 * is `bag.pcItems` (30 slots, 999 a slot). MAILBOX, PROF. OAK's PC and the Hall of Fame PC aren't built. Runs in
 * OverworldUI with its textbox; the caller blocks player input and restores it in `onClose`.
 */
export default class PcMenu {
  /**
   * @param {Phaser.Scene} scene OverworldUI
   * @param {{type?: string, onClose: Function}} opts `type` is the computer object's type
   */
  constructor(scene, { type = 'pokecenterComputer', onClose }) {
    this._scene    = scene;
    this._onClose  = onClose;
    this._prompt   = null;
    this._closed   = false;
    this._bedroom  = type === 'personalComputer';
    const booted = `${store.state.game.playerName} booted up the PC.`;
    this._say(booted, () => (this._bedroom ? this._playerPcMenu() : this._topMenu()));
  }

  // ─── Pokémon Center PC ──────────────────────────────────────────────────────

  _topMenu() {
    const player = store.state.game.playerName;
    const pcName = store.state.game.gameFlags?.not_someones_pc ? "BILL'S PC" : "SOMEONE'S PC";
    this._ask('Which PC should be accessed?', [pcName, `${player}'s PC`, 'LOG OFF'], (idx) => {
      if (idx === 1) { this._say(`Accessed ${player}'s PC.`, () => this._playerPcMenu()); return; }
      if (idx !== 0) { this._close(); return; }
      const accessed = pcName === "BILL'S PC" ? "Accessed BILL's PC." : "Accessed Someone's PC.";
      this._say(accessed, () => this._say('POKéMON Storage System opened.', () => this._storageMenu()));
    });
  }

  _storageMenu() {
    this._ask('What would you like to do?', ['WITHDRAW POKéMON', 'DEPOSIT POKéMON', 'SEE YA!'], (idx) => {
      if (idx === 0) this._withdraw();
      else if (idx === 1) this._deposit();
      else this._topMenu();
    });
  }

  _withdraw() {
    const { list, box } = store.state.party;
    if (list.length >= PARTY_MAX) { this._say("Can't take any more POKéMON.", () => this._storageMenu()); return; }
    if (!box.length) { this._say('There are no POKéMON in the BOX.', () => this._storageMenu()); return; }

    this._ask('Withdraw which POKéMON?', [...this._monChoices(box), 'CANCEL'], (idx) => {
      if (idx >= box.length) { this._storageMenu(); return; }
      const name = pcMonName(box[idx]);
      store.commit('party/WITHDRAW_FROM_BOX', { index: idx });
      this._say(`${name} is selected.\n${name} was added to your party.`, () => this._storageMenu());
    }, { maxRows: LIST_ROWS });
  }

  _deposit() {
    const { list } = store.state.party;
    this._ask('Deposit which POKéMON?', [...this._monChoices(list), 'CANCEL'], (idx) => {
      if (idx >= list.length) { this._storageMenu(); return; }
      const blocked = depositBlockedReason(list, idx);
      if (blocked) { this._say(blocked, () => this._deposit()); return; }
      const name = pcMonName(list[idx]);
      store.commit('party/MOVE_TO_BOX', { slot: idx });
      this._say(`${name} was deposited.`, () => this._storageMenu());
    });
  }

  _monChoices(mons) {
    return mons.map(mon => ({ label: pcMonName(mon), detail: mon.isEgg ? '' : `Lv${mon.level}` }));
  }

  // ─── Player's PC: item storage ──────────────────────────────────────────────

  /** The bedroom PC's top menu, also {PLAYER}'s PC from a Pokémon Center. TURN OFF leaves it. */
  _playerPcMenu() {
    this._ask('What would you like to do?', ['ITEM STORAGE', 'TURN OFF'], (idx) => {
      if (idx === 0) this._itemStorageMenu();
      else if (this._bedroom) this._close();
      else this._topMenu();
    });
  }

  _itemStorageMenu() {
    this._ask('What would you like to do?', ['WITHDRAW ITEM', 'DEPOSIT ITEM', 'CANCEL'], (idx) => {
      if (idx === 0) this._withdrawItem();
      else if (idx === 1) this._depositItem();
      else this._playerPcMenu();
    });
  }

  _withdrawItem() {
    const items = store.state.bag.pcItems;
    if (!items.length) { this._say('There are no items.', () => this._itemStorageMenu()); return; }

    this._ask('Withdraw which item?', [...this._itemChoices(items), 'CANCEL'], (idx) => {
      if (idx >= items.length) { this._itemStorageMenu(); return; }
      const { id, label, quantity } = items[idx];
      this._howMany(`Withdraw how many\n${label}(s)?`, quantity, (qty) => {
        store.commit('bag/WITHDRAW_FROM_PC', { id, qty });
        this._say(`Withdrew ${qty}\n${label}(s).`, () => this._withdrawItem());
      }, () => this._withdrawItem());
    }, { maxRows: LIST_ROWS });
  }

  _depositItem() {
    const bag   = store.state.bag;
    const items = BAG_POCKETS.flatMap(key => bag[key].map(e => ({ ...e, quantity: key === 'keyItems' ? 1 : e.quantity })));
    if (!items.length) { this._say('There are no items.', () => this._itemStorageMenu()); return; }

    this._ask('Deposit which item?', [...this._itemChoices(items), 'CANCEL'], (idx) => {
      if (idx >= items.length) { this._itemStorageMenu(); return; }
      const { id, label, quantity } = items[idx];
      const max = Math.min(quantity, pcItemRoom(bag.pcItems, id));
      if (max <= 0) { this._say("There's no room to\nstore items.", () => this._depositItem()); return; }
      this._howMany(`Deposit how many\n${label}(s)?`, max, (qty) => {
        store.commit('bag/DEPOSIT_TO_PC', { id, qty });
        this._say(`Deposited ${qty}\n${label}(s).`, () => this._depositItem());
      }, () => this._depositItem());
    }, { maxRows: LIST_ROWS });
  }

  _itemChoices(items) {
    return items.map(({ id, label, quantity }) => ({ label, detail: isKeyItem(id) ? '' : `×${quantity}` }));
  }

  /** Ask for a quantity from 1 to `max` (skipped when `max` is 1). */
  _howMany(text, max, onConfirm, onCancel) {
    if (max <= 1) { onConfirm(1); return; }
    const events = this._scene.game.events;
    events.once('textbox-ready', () => {
      events.emit('textbox-intercept');
      const tb = this._scene.textbox;
      const hasBox = Number.isFinite(tb?._bx) && Number.isFinite(tb?._boxW) && Number.isFinite(tb?._by);
      const h = QuantityPrompt.height(false);
      const x = hasBox ? tb._bx + tb._boxW - 128 : this._scene.scale.width - 148;
      const y = (hasBox ? tb._by : this._scene.scale.height - 113) - h - 4;
      this._prompt = new QuantityPrompt(this._scene, {
        maxQty: max, x, y,
        onConfirm: (qty) => { this._prompt = null; if (!this._closed) onConfirm(qty); },
        onCancel:  () => { this._prompt = null; if (!this._closed) onCancel(); },
      });
    });
    events.emit('textbox-changedata', text);
  }

  // ─── Textbox helpers ────────────────────────────────────────────────────────

  /** Show `text`; `next` runs once the player dismisses it. */
  _say(text, next) {
    const events = this._scene.game.events;
    events.once('textbox-disable', () => { if (!this._closed) next(); });
    events.emit('textbox-changedata', text);
  }

  /** Show `text` with a choice menu beside it (the textbox stays open); `onChoice` gets the index. */
  _ask(text, choices, onChoice, opts) {
    const events = this._scene.game.events;
    events.once('textbox-ready', () => {
      events.emit('textbox-intercept');
      this._prompt = new ChoicePrompt(this._scene, choices, (idx) => {
        this._prompt = null;
        if (!this._closed) onChoice(idx);
      }, opts);
    });
    events.emit('textbox-changedata', text);
  }

  _close() {
    if (this._closed) return;
    this._closed = true;
    this._scene.game.events.emit('textbox-disable');
    this._onClose?.();
  }
}
