// overworld store module: which placed overworld items (Tiled object names) the player has picked up.
import overworld from './overworld.js';

const fresh = () => overworld.state();
const m = overworld.mutations;

describe('overworld state', () => {
  test('starts with nothing collected, in a new array per game', () => {
    const a = fresh();
    expect(a.collectedItems).toEqual([]);
    a.collectedItems.push('x');
    expect(fresh().collectedItems).toEqual([]);
  });
});

describe('COLLECT_ITEM', () => {
  test('records each item once, in pickup order', () => {
    const s = fresh();
    m.COLLECT_ITEM(s, 'route1_potion');
    m.COLLECT_ITEM(s, 'route2_ball');
    m.COLLECT_ITEM(s, 'route1_potion');
    expect(s.collectedItems).toEqual(['route1_potion', 'route2_ball']);
  });
});

describe('LOAD', () => {
  test('replaces the collected items with the saved list', () => {
    const s = fresh();
    m.COLLECT_ITEM(s, 'old');
    m.LOAD(s, { collectedItems: ['a', 'b'] });
    expect(s.collectedItems).toEqual(['a', 'b']);
  });

  test('an empty saved list clears the previous items', () => {
    const s = fresh();
    m.COLLECT_ITEM(s, 'old');
    m.LOAD(s, { collectedItems: [] });
    expect(s.collectedItems).toEqual([]);
  });

  test.each([
    ['no list', {}],
    ['a non-array list', { collectedItems: 'a,b' }],
    ['a null list', { collectedItems: null }],
  ])('ignores a save with %s', (_label, saved) => {
    const s = fresh();
    m.COLLECT_ITEM(s, 'kept');
    m.LOAD(s, saved);
    expect(s.collectedItems).toEqual(['kept']);
  });
});

describe('RESET', () => {
  test('forgets every collected item', () => {
    const s = fresh();
    m.COLLECT_ITEM(s, 'a');
    m.RESET(s);
    expect(s.collectedItems).toEqual([]);
    m.COLLECT_ITEM(s, 'a');
    expect(s.collectedItems).toEqual(['a']);
  });
});
