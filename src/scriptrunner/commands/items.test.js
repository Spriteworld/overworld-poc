jest.mock('../../store/index.js', () => ({
  __esModule: true,
  default: { state: { bag: {} }, commit: jest.fn() },
}));

import { EventEmitter } from 'node:events';
import store from '../../store/index.js';
import { registerItemDefs } from '../../data/itemDefs.js';
import { ITEM_GET_EVENT } from '../../utilities/itemGet.js';
import items from './items.js';

// ─── Factories ────────────────────────────────────────────────────────────────

/** A registered item def built from a fake BaseItem instance. */
const def = (id, name, category) => ({
  instance: { getId: () => id, getName: () => name, getCategory: () => category, getAliases: () => [] },
});

const emptyBag = () => ({ items: [], medicine: [], pokeballs: [], tms: [], keyItems: [] });

function makeRunner({ debug = false } = {}) {
  return { _scene: {}, _step: jest.fn(), _branch: jest.fn(), _debug: () => debug };
}

const THEN = [{ cmd: 'text', text: 'You have it!' }];
const ELSE = [{ cmd: 'text', text: 'You do not.' }];

beforeAll(() => {
  registerItemDefs({
    items: [
      def('potion',     'Potion',      'medicine'),
      def('poke_ball',  'Poké Ball',   'balls'),
      def('tm28_dig',   'TM28 Dig',    'tm'),
      def('bicycle',    'Bicycle',     'key'),
      def('nugget',     'Nugget',      'other'),
    ],
  });
});

beforeEach(() => {
  store.commit.mockClear();
  store.state.bag = emptyBag();
});

// ─── give_item ────────────────────────────────────────────────────────────────

describe('give_item', () => {
  test('picks up the item with the given quantity and continues', () => {
    const runner = makeRunner();
    items.give_item(runner, { cmd: 'give_item', item: 'potion', qty: 3 });
    expect(store.commit).toHaveBeenCalledWith('bag/PICKUP', { name: 'potion', qty: 3 });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('plays the item-get fanfare and box, and goes on only once it has gone', () => {
    const runner = makeRunner();
    runner._scene.game = { events: new EventEmitter() };
    const shown = [];
    runner._scene.game.events.on(ITEM_GET_EVENT, payload => shown.push(payload));
    items.give_item(runner, { cmd: 'give_item', item: { item: 'potion' }, qty: 4 });
    expect(shown.map(({ id, qty }) => ({ id, qty }))).toEqual([{ id: 'potion', qty: 4 }]);
    expect(runner._step).not.toHaveBeenCalled();
    shown[0].done();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('an unknown item has no fanfare: the script just goes on', () => {
    const runner = makeRunner();
    runner._scene.game = { events: new EventEmitter() };
    const shown = jest.fn();
    runner._scene.game.events.on(ITEM_GET_EVENT, shown);
    items.give_item(runner, { cmd: 'give_item', item: 'no_such_item' });
    expect(shown).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('defaults to one item', () => {
    items.give_item(makeRunner(), { cmd: 'give_item', item: 'Potion' });
    expect(store.commit).toHaveBeenCalledWith('bag/PICKUP', { name: 'Potion', qty: 1 });
  });

  test.each([
    ['{ item }',  { item: 'nugget' }, 'nugget'],
    ['{ name }',  { name: 'Nugget' }, 'Nugget'],
    ['an empty Tiled item object', {}, ''],
    ['a missing item', undefined, ''],
    ['a non-string value', 7, ''],
  ])('reads the item name from %s', (_label, item, name) => {
    items.give_item(makeRunner(), { cmd: 'give_item', item });
    expect(store.commit).toHaveBeenCalledWith('bag/PICKUP', { name, qty: 1 });
  });
});

// ─── remove_item ──────────────────────────────────────────────────────────────

describe('remove_item', () => {
  test('removes the quantity from the bag and continues', () => {
    const runner = makeRunner();
    items.remove_item(runner, { cmd: 'remove_item', item: { item: 'potion' }, qty: 3 });
    expect(store.commit.mock.calls).toEqual([['bag/REMOVE_ITEM', { id: 'potion', qty: 3 }]]);
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('defaults to removing one; a key item goes through REMOVE_ITEM too (USE_ITEM never takes one)', () => {
    items.remove_item(makeRunner(), { cmd: 'remove_item', item: { item: 'oaks_parcel' } });
    expect(store.commit.mock.calls).toEqual([['bag/REMOVE_ITEM', { id: 'oaks_parcel', qty: 1 }]]);
  });

  test('qty 0 removes nothing but still continues', () => {
    const runner = makeRunner();
    items.remove_item(runner, { cmd: 'remove_item', item: 'potion', qty: 0 });
    expect(store.commit).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalled();
  });
});

// ─── if_has_item ──────────────────────────────────────────────────────────────

describe('if_has_item', () => {
  test.each([
    ['items',     'nugget',    'Nugget'],
    ['medicine',  'potion',    'potion'],
    ['pokeballs', 'poke_ball', 'Poké Ball'],
    ['tms',       'tm28_dig',  'TM28 Dig'],
    ['keyItems',  'bicycle',   { item: 'bicycle' }],
  ])('takes "then" when the item is in bag.%s (asked for as %p)', (list, id, asked) => {
    store.state.bag[list] = [{ id, quantity: 1 }];
    const runner = makeRunner();
    items.if_has_item(runner, { cmd: 'if_has_item', item: asked, then: THEN, else: ELSE });
    expect(runner._branch).toHaveBeenCalledWith(THEN);
  });

  test('takes "else" when the bag does not hold the item', () => {
    store.state.bag.medicine = [{ id: 'potion', quantity: 1 }];
    const runner = makeRunner();
    items.if_has_item(runner, { cmd: 'if_has_item', item: 'Bicycle', then: THEN, else: ELSE });
    expect(runner._branch).toHaveBeenCalledWith(ELSE);
  });

  test('takes "else" for an item the world does not register', () => {
    const runner = makeRunner();
    items.if_has_item(runner, { cmd: 'if_has_item', item: 'Master Sword', then: THEN, else: ELSE });
    expect(runner._branch).toHaveBeenCalledWith(ELSE);
  });

  test('missing branches run as empty', () => {
    const runner = makeRunner();
    items.if_has_item(runner, { cmd: 'if_has_item', item: 'potion' });
    expect(runner._branch).toHaveBeenCalledWith([]);
  });

  test('logs the decision in debug mode', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    items.if_has_item(makeRunner({ debug: true }), { cmd: 'if_has_item', item: 'potion' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('if_has_item — item: "potion" (id=potion) 0/1 → fail'));
    log.mockRestore();
  });

  test('qty: "then" only with at least that many', () => {
    store.state.bag.medicine = [{ id: 'potion', quantity: 3 }];
    const runner = makeRunner();
    items.if_has_item(runner, { cmd: 'if_has_item', item: 'potion', qty: 3, then: THEN, else: ELSE });
    items.if_has_item(runner, { cmd: 'if_has_item', item: 'potion', qty: 4, then: THEN, else: ELSE });
    expect(runner._branch.mock.calls).toEqual([[THEN], [ELSE]]);
  });
});

// ─── trade_item ───────────────────────────────────────────────────────────────

describe('trade_item', () => {
  const YES = [{ cmd: 'text', text: 'Thanks!' }];
  const NO  = [{ cmd: 'text', text: 'You need more.' }];

  test('with enough to give: takes them, gives the other item with the fanfare, then runs yes', () => {
    store.state.bag.items = [{ id: 'nugget', quantity: 2 }];
    const runner = makeRunner();
    runner._scene.game = { events: new EventEmitter() };
    const shown = [];
    runner._scene.game.events.on(ITEM_GET_EVENT, payload => shown.push(payload));
    items.trade_item(runner, { cmd: 'trade_item', give: 'Nugget', give_qty: 2, get: 'potion', get_qty: 5, yes: YES, no: NO });

    expect(store.commit.mock.calls).toEqual([
      ['bag/REMOVE_ITEM', { id: 'nugget', qty: 2 }],
      ['bag/PICKUP', { name: 'potion', qty: 5 }],
    ]);
    expect(runner._branch).not.toHaveBeenCalled();
    shown[0].done();
    expect(runner._branch).toHaveBeenCalledWith(YES);
  });

  test('without enough: runs no and changes nothing', () => {
    store.state.bag.items = [{ id: 'nugget', quantity: 1 }];
    const runner = makeRunner();
    items.trade_item(runner, { cmd: 'trade_item', give: 'nugget', give_qty: 2, get: 'potion', yes: YES, no: NO });
    expect(store.commit).not.toHaveBeenCalled();
    expect(runner._branch).toHaveBeenCalledWith(NO);
  });
});
