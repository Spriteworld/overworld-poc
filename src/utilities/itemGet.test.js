import { EventEmitter } from 'node:events';
import { registerItemDefs } from '../data/itemDefs.js';
import {
  fanfareFor, FLAG_GETS, itemGet, itemGetLabel, keyGet, ITEM_GET_EVENT, ITEM_GET_MS, ITEM_GET_SE, KEY_ITEM_GET_MS, KEY_ITEM_GET_SE,
} from './itemGet.js';

const def = (id, name, category) => ({
  instance: { getId: () => id, getName: () => name, getCategory: () => category, getAliases: () => [] },
});

beforeAll(() => {
  registerItemDefs({
    items: [
      def('potion', 'Potion', 'medicine'),
      def('poke_ball', 'Poké Ball', 'balls'),
      def('town_map', 'Town Map', 'key'),
    ],
  });
});

describe('itemGetLabel', () => {
  test('the name in Gen 3 caps, and how many', () => {
    expect(itemGetLabel('potion', 2)).toBe('POTION ×2');
    expect(itemGetLabel('poke_ball')).toBe('POKé BALL ×1');
  });

  test('a key item has no count, as in the bag', () => {
    expect(itemGetLabel('town_map')).toBe('TOWN MAP');
  });
});

describe('fanfareFor', () => {
  test('a key item has its own fanfare and length', () => {
    expect(fanfareFor('town_map')).toEqual({ se: KEY_ITEM_GET_SE, ms: KEY_ITEM_GET_MS });
  });

  test('everything else has the usual one', () => {
    expect(fanfareFor('potion')).toEqual({ se: ITEM_GET_SE, ms: ITEM_GET_MS });
    expect(fanfareFor('poke_ball')).toEqual({ se: ITEM_GET_SE, ms: ITEM_GET_MS });
  });

  test('the two fanfares are different sounds', () => {
    expect(KEY_ITEM_GET_SE).not.toBe(ITEM_GET_SE);
  });
});

describe('itemGet', () => {
  test('asks the UI to show the box, which calls done when it has gone', () => {
    const game = { events: new EventEmitter() };
    const seen = [];
    game.events.on(ITEM_GET_EVENT, payload => seen.push(payload));
    const done = jest.fn();
    itemGet(game, 'potion', { qty: 3, done });
    expect(seen.map(({ id, qty }) => ({ id, qty }))).toEqual([{ id: 'potion', qty: 3 }]);
    expect(done).not.toHaveBeenCalled();
    seen[0].done();
    expect(done).toHaveBeenCalledTimes(1);
  });

  const listening = () => {
    const events = new EventEmitter();
    events.on(ITEM_GET_EVENT, () => {});
    return { events };
  };

  test.each([
    ['no game', () => undefined, 'potion'],
    ['no UI listening', () => ({ events: new EventEmitter() }), 'potion'],
    ['no item', listening, undefined],
  ])('with %s, done is called straight away', (_label, game, id) => {
    const done = jest.fn();
    itemGet(game(), id, { done });
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe('keyGet', () => {
  test('asks the UI for a box with just the name, which calls done when it has gone', () => {
    const game = { events: new EventEmitter() };
    const seen = [];
    game.events.on(ITEM_GET_EVENT, payload => seen.push(payload));
    const done = jest.fn();
    keyGet(game, FLAG_GETS.has_pokedex, { done });
    expect(seen.map(({ id, name }) => ({ id, name }))).toEqual([{ id: undefined, name: 'Pokédex' }]);
    expect(done).not.toHaveBeenCalled();
    seen[0].done();
    expect(done).toHaveBeenCalledTimes(1);
  });

  test('with nothing listening, done is called straight away', () => {
    const done = jest.fn();
    keyGet({ events: new EventEmitter() }, 'Pokédex', { done });
    expect(done).toHaveBeenCalledTimes(1);
  });
});
