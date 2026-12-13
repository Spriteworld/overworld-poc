import PokedexScreen, { DEX_PAGES } from './PokedexScreen.js';
import { gameState } from '@Data/gameState.js';

jest.mock('@Data/gameState.js', () => ({ gameState: { pokedex: {}, gameFlags: {} } }));
jest.mock('@spriteworld/battle', () => ({
  ...jest.requireActual('@spriteworld/battle'),
  pokemonSprite: id => ({ key: `mon_${id}`, path: '' }),
}));

// Navigation only: the drawing is left out (rebuild is counted, not run).
function screen({ seen = [1, 2] } = {}) {
  gameState.pokedex = Object.fromEntries(seen.map(id => [id, { seen: true, caught: false }]));
  const dex = new PokedexScreen({});
  dex.entries = [{ nat_dex_id: 1 }, { nat_dex_id: 2 }, { nat_dex_id: 3 }];
  dex._loadEntries = () => {};
  dex.rebuild = jest.fn();
  return dex;
}

describe('PokedexScreen focus', () => {
  test('the list has focus first: ▲▼ move the cursor, ◄► do nothing', () => {
    const dex = screen();
    dex.nav(1);
    expect(dex.cursor).toBe(1);
    dex.tabNav(1);
    expect(dex.page).toBe(0);
  });

  test('Z on a seen entry focuses its pages: ◄► change the page, ▲▼ scroll as far as the page goes', () => {
    const dex = screen();
    dex.confirm();
    expect(dex.focus).toBe('entry');
    dex.tabNav(-1);
    expect(DEX_PAGES[dex.page]).toBe('evolutions');
    dex._scrollMax = 2;
    dex.nav(1); dex.nav(1); dex.nav(1);
    expect(dex.scroll).toBe(2);
    expect(dex.cursor).toBe(0);
    dex.tabNav(1);
    expect(dex.scroll).toBe(0);
  });

  test('Z on an entry not yet seen does nothing', () => {
    const dex = screen({ seen: [] });
    dex.confirm();
    expect(dex.focus).toBe('list');
  });

  test('X goes back from the pages to the list, then leaves', () => {
    const dex = screen();
    dex.confirm();
    expect(dex.back()).toBe(true);
    expect(dex.focus).toBe('list');
    expect(dex.back()).toBe(false);
  });
});

describe('PokedexScreen pages kept back until caught', () => {
  // Draw the entry pane with the drawing stubbed: which page drew, and what the pane says.
  function drawPage(page, record) {
    gameState.pokedex = { 1: record };
    const dex = new PokedexScreen({ scene: {} });
    dex.entries = [{ nat_dex_id: 1, types: ['grass'] }];
    dex._theme = { colors: {} };
    dex._source = { national: true };
    dex._add = () => ({ inner: { x: 0, y: 0, width: 300, height: 300 }, fillStyle() { return this; }, fillRect() { return this; } });
    const texts = [];
    dex._textOn = (x, y, str) => { texts.push(str); return { displayWidth: 10, setX() {} }; };
    dex._art = () => {};
    dex._typeIcon = () => {};
    for (const p of DEX_PAGES) dex[`_${p}`] = jest.fn();
    dex.page = DEX_PAGES.indexOf(page);
    dex._entry({ x: 0, y: 0, width: 300, height: 300 });
    return { drew: DEX_PAGES.filter(p => dex[`_${p}`].mock.calls.length), texts };
  }

  test.each(['moves', 'evolutions'])('%s: "NOT YET CAUGHT" for a seen entry, the page once caught', (page) => {
    const seen = drawPage(page, { seen: true, caught: false });
    expect(seen.drew).toEqual([]);
    expect(seen.texts).toContain('NOT YET CAUGHT');
    expect(drawPage(page, { seen: true, caught: true }).drew).toEqual([page]);
  });

  test.each(['stats', 'info', 'area'])('%s shows for a seen entry', (page) => {
    expect(drawPage(page, { seen: true, caught: false }).drew).toEqual([page]);
  });
});
