import { ITEM_IDS } from '@spriteworld/data';
import bag, { pcItemRoom, bagItemCount, PC_ITEM_SLOTS, MAX_ITEM_STACK } from './bag.js';
import { registerItemDefs, resolveItemId, getDefaultMartItems } from '../../data/itemDefs.js';
import itemDefsFixture from '../../testing/itemDefsFixture.js';

beforeAll(() => registerItemDefs(itemDefsFixture));

const fresh = () => bag.state();

describe('item string ids', () => {
  test('resolveItemId maps ids, display names and aliases to the string id', () => {
    expect(resolveItemId('potion')).toBe(ITEM_IDS.POTION);
    expect(resolveItemId('Potion')).toBe('potion');
    expect(resolveItemId('Poké Ball')).toBe('poke_ball');
    expect(resolveItemId('Pokeball')).toBe('poke_ball');
    expect(resolveItemId('HM01 Cut')).toBe('hm01_cut');
    expect(resolveItemId('Test Parcel')).toBe('test_parcel');
    expect(resolveItemId('not an item')).toBeNull();
    expect(resolveItemId(1)).toBeNull();
  });

  test('every default mart item is registered', () => {
    expect(getDefaultMartItems().length).toBeGreaterThan(0);
    for (const id of getDefaultMartItems()) expect(resolveItemId(id)).toBe(id);
  });
});

describe('bag mutations', () => {
  test('PICKUP stores entries by string id in the right list', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, { name: 'Potion', qty: 2 });
    bag.mutations.PICKUP(state, { id: ITEM_IDS.POTION, qty: 1 });
    bag.mutations.PICKUP(state, 'Poké Ball');
    bag.mutations.PICKUP(state, { id: ITEM_IDS.BICYCLE });
    expect(state.medicine).toEqual([{ id: 'potion', label: 'Potion', quantity: 3 }]);
    expect(state.pokeballs).toEqual([{ id: 'poke_ball', label: 'Poké Ball', quantity: 1 }]);
    expect(state.keyItems).toEqual([{ id: 'bicycle', label: 'Bicycle' }]);
  });

  test('getting 5 Poké Balls puts 5 balls in the bag, and 5 more makes 10', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, { name: 'Poké Ball', qty: 5 });
    expect(state.pokeballs).toEqual([{ id: 'poke_ball', label: 'Poké Ball', quantity: 5 }]);
    expect(bagItemCount(state, 'poke_ball')).toBe(5);
    bag.mutations.PICKUP(state, { id: ITEM_IDS.POKE_BALL, qty: 5 });
    expect(state.pokeballs).toEqual([{ id: 'poke_ball', label: 'Poké Ball', quantity: 10 }]);
  });

  test('LOAD keeps string-id entries as-is', () => {
    const state = fresh();
    bag.mutations.LOAD(state, { bag: {
      medicine: [{ id: 'potion', label: 'Potion', quantity: 4 }],
      registeredItem: 'bicycle',
    } });
    expect(state.medicine).toEqual([{ id: 'potion', label: 'Potion', quantity: 4 }]);
    expect(state.registeredItem).toBe('bicycle');
  });

  test('LOAD migrates legacy numeric-id saves via their label', () => {
    const state = fresh();
    bag.mutations.LOAD(state, { bag: {
      medicine:  [{ id: 1, label: 'Potion', quantity: 4 }],
      pokeballs: [{ id: 29, label: 'Poké Ball', quantity: 10 }],
      keyItems:  [{ id: 90, label: 'Test Parcel' }],
      registeredItem: 60,
    } });
    expect(state.medicine).toEqual([{ id: 'potion', label: 'Potion', quantity: 4 }]);
    expect(state.pokeballs).toEqual([{ id: 'poke_ball', label: 'Poké Ball', quantity: 10 }]);
    expect(state.keyItems).toEqual([{ id: 'test_parcel', label: 'Test Parcel' }]);
    // Numeric registeredItem has no name to migrate from — it is cleared.
    expect(state.registeredItem).toBeNull();
  });

  test('LOAD migrates legacy name-only entries and drops unknown items', () => {
    const state = fresh();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    bag.mutations.LOAD(state, { bag: {
      items: [{ name: 'Potion', quantity: 1 }, { id: 999, label: 'Mystery Thing', quantity: 1 }],
    } });
    expect(state.items).toEqual([{ id: 'potion', label: 'Potion', quantity: 1 }]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test('USE_ITEM decrements by id or name and removes at zero', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, { id: 'potion', qty: 2 });
    bag.mutations.USE_ITEM(state, 'potion');
    bag.mutations.USE_ITEM(state, 'Potion');
    expect(state.medicine).toEqual([]);
  });

  test('USE_ITEM never takes a key item', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, 'Test Parcel');
    bag.mutations.USE_ITEM(state, 'Test Parcel');
    expect(state.keyItems).toEqual([{ id: 'test_parcel', label: 'Test Parcel' }]);
  });

  test('REMOVE_ITEM takes a key item out of the bag and unregisters it', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, 'Test Parcel');
    bag.mutations.PICKUP(state, { id: ITEM_IDS.BICYCLE });
    bag.mutations.REGISTER_ITEM(state, 'Test Parcel');
    bag.mutations.REMOVE_ITEM(state, { id: 'Test Parcel' });
    expect(state.keyItems).toEqual([{ id: 'bicycle', label: 'Bicycle' }]);
    expect(state.registeredItem).toBeNull();
  });

  test('REMOVE_ITEM takes qty of a stack, clamped to what the bag holds; an item not held changes nothing', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, { id: 'potion', qty: 5 });
    bag.mutations.REMOVE_ITEM(state, { id: 'Potion', qty: 3 });
    expect(state.medicine).toEqual([{ id: 'potion', label: 'Potion', quantity: 2 }]);
    bag.mutations.REMOVE_ITEM(state, { id: 'poke_ball', qty: 1 });
    bag.mutations.REMOVE_ITEM(state, { id: 'not an item' });
    bag.mutations.REMOVE_ITEM(state, { id: 'potion', qty: 9 });
    expect(state.medicine).toEqual([]);
    expect(state.pokeballs).toEqual([]);
  });
});

describe('PC item storage', () => {
  const pc = (state, id) => state.pcItems.find(e => e.id === id)?.quantity ?? 0;
  const inBag = (state, id) => bagItemCount(state, id);

  test('DEPOSIT_TO_PC and WITHDRAW_FROM_PC move stacks between the bag and the PC', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, { id: ITEM_IDS.POTION, qty: 5 });
    bag.mutations.DEPOSIT_TO_PC(state, { id: ITEM_IDS.POTION, qty: 3 });
    expect(inBag(state, ITEM_IDS.POTION)).toBe(2);
    expect(pc(state, ITEM_IDS.POTION)).toBe(3);

    bag.mutations.DEPOSIT_TO_PC(state, { id: ITEM_IDS.POTION, qty: 9 }); // clamped to the 2 left
    expect(inBag(state, ITEM_IDS.POTION)).toBe(0);
    expect(state.medicine.concat(state.items).some(e => e.id === ITEM_IDS.POTION)).toBe(false);
    expect(pc(state, ITEM_IDS.POTION)).toBe(5);

    bag.mutations.WITHDRAW_FROM_PC(state, { id: ITEM_IDS.POTION, qty: 4 });
    expect(inBag(state, ITEM_IDS.POTION)).toBe(4);
    expect(pc(state, ITEM_IDS.POTION)).toBe(1);
    bag.mutations.WITHDRAW_FROM_PC(state, { id: ITEM_IDS.POTION, qty: 4 });
    expect(state.pcItems).toHaveLength(0);
    expect(inBag(state, ITEM_IDS.POTION)).toBe(5);
  });

  test('key items can be stored; depositing the registered one unregisters it', () => {
    const state = fresh();
    bag.mutations.PICKUP(state, { id: ITEM_IDS.BICYCLE });
    bag.mutations.REGISTER_ITEM(state, ITEM_IDS.BICYCLE);
    bag.mutations.DEPOSIT_TO_PC(state, { id: ITEM_IDS.BICYCLE, qty: 1 });
    expect(state.keyItems).toHaveLength(0);
    expect(state.registeredItem).toBeNull();
    expect(pc(state, ITEM_IDS.BICYCLE)).toBe(1);
    bag.mutations.WITHDRAW_FROM_PC(state, { id: ITEM_IDS.BICYCLE });
    expect(state.keyItems.map(e => e.id)).toEqual([ITEM_IDS.BICYCLE]);
  });

  test('the PC holds 30 different items and 999 of each', () => {
    const state = fresh();
    bag.mutations.ADD_PC_ITEM(state, { id: ITEM_IDS.POTION, qty: 1200 });
    expect(pc(state, ITEM_IDS.POTION)).toBe(MAX_ITEM_STACK);
    expect(pcItemRoom(state.pcItems, ITEM_IDS.POTION)).toBe(0);

    state.pcItems = Array.from({ length: PC_ITEM_SLOTS }, (_, i) => ({ id: `x${i}`, label: '', quantity: 1 }));
    expect(pcItemRoom(state.pcItems, ITEM_IDS.POTION)).toBe(0);
    bag.mutations.PICKUP(state, { id: ITEM_IDS.POTION, qty: 1 });
    bag.mutations.DEPOSIT_TO_PC(state, { id: ITEM_IDS.POTION, qty: 1 });
    expect(inBag(state, ITEM_IDS.POTION)).toBe(1);
  });

  test('LOAD restores PC items and RESET clears them', () => {
    const state = fresh();
    bag.mutations.LOAD(state, { bag: { pcItems: [{ id: 'potion', label: 'Potion', quantity: 2 }, { id: 'nope', quantity: 1 }] } });
    expect(state.pcItems).toEqual([{ id: 'potion', label: 'Potion', quantity: 2 }]);
    bag.mutations.RESET(state);
    expect(state.pcItems).toEqual([]);
  });
});
