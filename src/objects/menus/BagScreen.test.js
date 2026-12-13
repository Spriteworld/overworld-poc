import fs from 'fs';
import path from 'path';
import BagScreen, { POCKETS, bagLayout, bagName, pocketIcon } from './BagScreen.js';
import { itemIcon } from './itemIcon.js';
import { gameState } from '@Data/gameState.js';
import store from '../../store/index.js';

jest.mock('@Data/gameState.js', () => ({ gameState: { bag: {}, party: [], gameFlags: {} } }));
jest.mock('../../store/index.js', () => ({ __esModule: true, default: { commit: jest.fn() } }));

/** The bag with a pocket each of items, medicine and key items; drawing left out (rebuild is counted, not run). */
function screen() {
  gameState.bag = {
    items:    [{ id: 'escape_rope', label: 'Escape Rope', quantity: 1 }, { id: 'rare_candy', label: 'Rare Candy', quantity: 2 }],
    medicine: [{ id: 'potion', label: 'Potion', quantity: 5 }],
    pokeballs: [],
    tms: [],
    keyItems: [{ id: 'bicycle', label: 'Bicycle' }],
    registeredItem: null,
  };
  const emit = jest.fn();
  const menu = { scene: { game: { events: { emit } } }, close: jest.fn(), _transitionTo: jest.fn(), pendingUseItem: null };
  const bag = new BagScreen(menu);
  bag.rebuild = jest.fn();
  return { bag, menu, emit };
}

describe('BagScreen navigation', () => {
  test('◄► change the pocket, wrapping, and start it from the top', () => {
    const { bag } = screen();
    bag.nav(1);
    expect(bag.tabs.cursor).toBe(1);
    bag.tabNav(1);
    expect(POCKETS[bag.tabs.tab].key).toBe('medicine');
    expect(bag.tabs.cursor).toBe(0);
    bag.tabNav(-1); bag.tabNav(-1);
    expect(POCKETS[bag.tabs.tab].key).toBe('keyItems');
  });

  test('▲▼ stop at the ends of the pocket', () => {
    const { bag } = screen();
    bag.nav(-1);
    expect(bag.tabs.cursor).toBe(0);
    bag.nav(1); bag.nav(1); bag.nav(1);
    expect(bag.tabs.cursor).toBe(1);
    expect(bag.selected.id).toBe('rare_candy');
  });

  test('Z on an item a Pokémon can take asks which Pokémon', () => {
    const { bag, menu } = screen();
    bag.nav(1);
    bag.confirm();
    expect(menu.pendingUseItem).toEqual({ id: 'rare_candy', label: 'Rare Candy' });
    expect(menu._transitionTo).toHaveBeenCalledWith('bag-team-pick');
  });

  test("Z on an item the bag can't use says so and stays", () => {
    const { bag, menu, emit } = screen();
    bag.confirm();
    expect(emit).toHaveBeenCalledWith('toast', "Can't use Escape Rope here.");
    expect(menu._transitionTo).not.toHaveBeenCalled();
  });

  test('a key item: Z opens USE / REGISTER / CANCEL, ▲▼ wrap in it, X closes it before leaving', () => {
    const { bag } = screen();
    bag.tabNav(-1);
    bag.confirm();
    expect(bag._subMenu).toBe(true);
    bag.tabNav(1); // the pocket stays while the menu is open
    expect(POCKETS[bag.tabs.tab].key).toBe('keyItems');
    bag.nav(-1);
    expect(bag._subCursor).toBe(2);
    expect(bag.back()).toBe(true);
    expect(bag._subMenu).toBe(false);
    expect(bag.back()).toBe(false);
  });

  test('REGISTER registers the key item; USE uses it and closes the menu', () => {
    const { bag, menu, emit } = screen();
    bag.tabNav(-1);
    bag.confirm(); bag.nav(1); bag.confirm();
    expect(store.commit).toHaveBeenCalledWith('bag/REGISTER_ITEM', 'bicycle');
    expect(bag._subMenu).toBe(false);
    bag.confirm(); bag.confirm();
    expect(emit).toHaveBeenCalledWith('use-key-item', 'bicycle');
    expect(menu.close).toHaveBeenCalled();
  });

  test('an empty pocket: nothing to move to or pick', () => {
    const { bag, menu } = screen();
    bag.tabNav(1); bag.tabNav(1);
    bag.nav(1);
    bag.confirm();
    expect(bag.selected).toBeNull();
    expect(menu._transitionTo).not.toHaveBeenCalled();
  });
});

describe('bagLayout', () => {
  const L = bagLayout({ x: 4, y: 4, width: 392, height: 292 });

  test('the left column (pocket, card, keys) and the list share a top and bottom, above the message box', () => {
    expect(L.pocket.y).toBe(L.list.y);
    expect(L.hints.y + L.hints.height).toBe(L.list.y + L.list.height);
    expect(L.card.y).toBeGreaterThan(L.pocket.y + L.pocket.height);
    expect(L.hints.y).toBeGreaterThan(L.card.y + L.card.height);
    expect(L.message.y).toBeGreaterThan(L.list.y + L.list.height);
    expect(L.message.y + L.message.height).toBe(4 + 292);
  });

  test('the list fills the width the left column leaves, inside the panel', () => {
    expect(L.list.x).toBeGreaterThan(L.pocket.x + L.pocket.width);
    expect(L.list.x + L.list.width).toBeLessThanOrEqual(4 + 392);
  });

  test('the pocket window is tall and wide enough for ◄ NAME ► over the row of pocket icons', () => {
    // A 12px name line, then the open pocket's 14px tile and four 10px icons 4px apart, inside the window's border.
    expect(L.pocket.height).toBeGreaterThanOrEqual(12 + 14 + 16);
    expect(L.pocket.width).toBeGreaterThanOrEqual(14 + 4 * (10 + 4) + 16);
  });

  test('the key-item menu sits in the bottom right, over the message box', () => {
    expect(L.menu.x + L.menu.width).toBeLessThanOrEqual(4 + 392);
    expect(L.menu.y + L.menu.height).toBeLessThanOrEqual(4 + 292);
    expect(L.menu.y + L.menu.height).toBeGreaterThan(L.message.y);
  });
});

describe('item names and icons', () => {
  test('names in Gen 3 capitals, POKé kept', () => {
    expect(bagName('Poké Ball')).toBe('POKé BALL');
    expect(bagName('Potion')).toBe('POTION');
  });

  test('an icon by id; a TM or HM by its number', () => {
    expect(itemIcon('potion')).toEqual({ key: 'item-icon-potion', path: 'items/icons/potion.png', name: 'potion' });
    expect(itemIcon('hm01_cut').name).toBe('hm01');
    expect(itemIcon('tm24_thunderbolt').name).toBe('tm24');
    expect(itemIcon(undefined).name).toBe('question_mark');
  });
});

describe('pocket icons', () => {
  test('every pocket has an open tile and a grey icon in worlds/_base/ui/bag', () => {
    for (const { icon } of POCKETS) {
      for (const open of [true, false]) {
        const tex = pocketIcon(icon, open);
        expect(fs.existsSync(path.resolve(__dirname, '../../../worlds/_base', tex.path))).toBe(true);
      }
    }
  });

  test('the open and grey icons are different textures', () => {
    expect(pocketIcon('key_items', true)).toEqual({ key: 'bag-pocket_key_items', path: 'ui/bag/pocket_key_items.png' });
    expect(pocketIcon('key_items', false)).toEqual({
      key: 'bag-pocket_key_items_off', path: 'ui/bag/pocket_key_items_off.png',
    });
  });
});
