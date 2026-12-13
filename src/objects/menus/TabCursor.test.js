import TabCursor, { ON_TABS } from './TabCursor.js';

/** Three tabs with 2, 0 and 3 rows. */
const make = (sizes = [2, 0, 3]) => new TabCursor(sizes.length, tab => sizes[tab]);

describe('TabCursor.reset', () => {
  test('opens on the first tab with the cursor on the strip', () => {
    const c = make();
    c.tab = 2;
    c.cursor = 1;
    c.reset();
    expect(c.tab).toBe(0);
    expect(c.cursor).toBe(ON_TABS);
    expect(c.onTabs).toBe(true);
  });
});

describe('TabCursor.nav', () => {
  test('goes down from the strip through the rows and back round to the strip', () => {
    const c = make();
    c.nav(1);
    expect(c.cursor).toBe(0);
    c.nav(1);
    expect(c.cursor).toBe(1);
    c.nav(1);
    expect(c.cursor).toBe(ON_TABS);
  });

  test('goes up from the strip to the last row', () => {
    const c = make();
    c.tab = 2;
    c.nav(-1);
    expect(c.cursor).toBe(2);
  });

  test('stays on the strip in a tab with no rows', () => {
    const c = make();
    c.tab = 1;
    c.nav(1);
    expect(c.cursor).toBe(ON_TABS);
  });
});

describe('TabCursor.tabNav', () => {
  test('changes the tab on the strip, wrapping both ways', () => {
    const c = make();
    expect(c.tabNav(-1)).toBe(true);
    expect(c.tab).toBe(2);
    expect(c.tabNav(1)).toBe(true);
    expect(c.tab).toBe(0);
  });

  test('leaves the tab alone with the cursor in the list', () => {
    const c = make();
    c.cursor = 1;
    expect(c.tabNav(1)).toBe(false);
    expect(c.tab).toBe(0);
  });
});

describe('TabCursor.enter', () => {
  test('goes into the open tab on its first row', () => {
    const c = make();
    expect(c.enter()).toBe(true);
    expect(c.cursor).toBe(0);
  });

  test('does nothing in a tab with no rows or from the list', () => {
    const c = make();
    c.tab = 1;
    expect(c.enter()).toBe(false);
    expect(c.cursor).toBe(ON_TABS);
    c.tab = 0;
    c.cursor = 1;
    expect(c.enter()).toBe(false);
    expect(c.cursor).toBe(1);
  });
});

describe('TabCursor.clamp', () => {
  test('pulls the cursor onto the last row when rows went away', () => {
    const sizes = [3];
    const c = new TabCursor(1, () => sizes[0]);
    c.cursor = 2;
    sizes[0] = 2;
    c.clamp();
    expect(c.cursor).toBe(1);
  });

  test('puts the cursor on the strip when the tab has no rows left', () => {
    const sizes = [1];
    const c = new TabCursor(1, () => sizes[0]);
    c.cursor = 0;
    sizes[0] = 0;
    c.clamp();
    expect(c.cursor).toBe(ON_TABS);
  });
});

describe('TabCursor without a strip', () => {
  const bag = (sizes = [3, 0, 2]) => new TabCursor(sizes.length, tab => sizes[tab], { strip: false });

  test('starts on the first row and never on a strip', () => {
    const c = bag();
    expect(c.cursor).toBe(0);
    expect(c.onTabs).toBe(false);
    expect(c.enter()).toBe(false);
  });

  test('▲▼ stop at the list ends and say whether the cursor moved', () => {
    const c = bag();
    expect(c.nav(-1)).toBe(false);
    expect(c.nav(1)).toBe(true);
    expect(c.nav(5)).toBe(true);
    expect(c.cursor).toBe(2);
    expect(c.nav(1)).toBe(false);
  });

  test('◄► change the tab from the list, onto its first row (row 0 when it is empty)', () => {
    const c = bag();
    c.nav(2);
    expect(c.tabNav(1)).toBe(true);
    expect(c.tab).toBe(1);
    expect(c.cursor).toBe(0);
    c.clamp();
    expect(c.cursor).toBe(0);
  });
});

describe('TabCursor with sidesInList', () => {
  test('◄► change the tab from the list, onto the strip when the new tab is empty', () => {
    const sizes = [2, 0, 1];
    const c = new TabCursor(3, tab => sizes[tab], { sidesInList: true });
    c.nav(1);
    expect(c.tabNav(2)).toBe(true);
    expect(c.cursor).toBe(0);
    expect(c.tabNav(-1)).toBe(true);
    expect(c.cursor).toBe(ON_TABS);
  });
});
