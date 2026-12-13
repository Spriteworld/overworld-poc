import NamingKeyboard, { PAGES, PAGE_ROWS, columnCount, charAt } from './namingKeyboard.js';
import { sanitizeName } from './sanitizeName.js';

const kb = (opts) => new NamingKeyboard(opts);

describe('NamingKeyboard pages', () => {
  it('has FR\'s pages: UPPER first, then lower, then OTHERS', () => {
    expect(PAGES).toEqual(['upper', 'lower', 'others']);
    expect(kb().page).toBe('upper');
    expect(columnCount('upper')).toBe(8);
    expect(columnCount('others')).toBe(6);
    expect(charAt('upper', 0, 0)).toBe('A');
    expect(charAt('lower', 7, 1)).toBe(',');
  });

  it('every row is as wide as its page', () => {
    for (const page of PAGES) {
      for (const row of PAGE_ROWS[page]) expect(Array.from(row)).toHaveLength(columnCount(page));
    }
  });

  it('only has characters a name keeps', () => {
    for (const page of PAGES) {
      for (const ch of PAGE_ROWS[page].join('').replace(/ /g, '')) expect(sanitizeName(`a${ch}`)).toBe(`a${ch}`);
    }
  });
});

describe('NamingKeyboard cursor (FR HandleDpadMovement)', () => {
  it('wraps left and right through the button column', () => {
    const k = kb();
    k.move('left');
    expect([k.x, k.y]).toEqual([8, 0]);
    expect(k.focus).toEqual({ kind: 'page' });
    k.move('right');
    expect([k.x, k.y]).toEqual([0, 0]);
  });

  it('wraps up and down: 4 key rows, 3 buttons', () => {
    const k = kb();
    k.move('up');
    expect(k.y).toBe(3);
    k.move('down');
    expect(k.y).toBe(0);
    k.x = 8; k.y = 0;
    k.move('up');
    expect(k.focus).toEqual({ kind: 'ok' });
    k.move('down');
    expect(k.focus).toEqual({ kind: 'page' });
  });

  it('moving onto the buttons picks the one level with the row', () => {
    const rows = [0, 1, 2, 3].map((y) => { const k = kb(); k.x = 7; k.y = y; k.move('right'); return k.focus.kind; });
    expect(rows).toEqual(['page', 'back', 'back', 'ok']);
  });

  it('moving off BACK returns to the row the cursor came from', () => {
    const k = kb();
    k.x = 7; k.y = 2;
    k.move('right');
    expect(k.focus.kind).toBe('back');
    k.move('left');
    expect([k.x, k.y]).toEqual([7, 2]);
    k.move('right');
    k.move('right');
    expect([k.x, k.y]).toEqual([0, 2]);
  });

  it('moving off PAGE or OK goes to the top or bottom row', () => {
    const k = kb();
    k.toOk();
    k.move('left');
    expect([k.x, k.y]).toEqual([7, 3]);
    k.x = 8; k.y = 0;
    k.move('right');
    expect([k.x, k.y]).toEqual([0, 0]);
  });

  it('on the buttons, BACK reached from PAGE leaves to row 1 and from OK to row 2', () => {
    const k = kb();
    k.x = 8; k.y = 0;
    k.move('down');
    k.move('left');
    expect(k.y).toBe(1);
    k.toOk();
    k.move('up');
    k.move('left');
    expect(k.y).toBe(2);
  });
});

describe('NamingKeyboard keys', () => {
  it('A on a key adds it; the space key adds a space', () => {
    const k = kb();
    expect(k.press()).toBe('char');
    k.x = 6;
    k.press();
    expect(k.text).toBe('A ');
  });

  it('filling the name moves the cursor to OK; more replaces the last character', () => {
    const k = kb({ maxChars: 3 });
    k.press(); k.press();
    expect(k.press()).toBe('full');
    expect(k.focus).toEqual({ kind: 'ok' });
    k.x = 1; k.y = 0;
    k.press();
    expect(k.text).toBe('AAB');
  });

  it('B and the BACK button delete the last character', () => {
    const k = kb({ initial: 'ASH' });
    expect(k.backspace()).toBe(true);
    k.x = 8; k.y = 1;
    expect(k.press()).toBe('back');
    expect(k.text).toBe('A');
    k.backspace();
    expect(k.backspace()).toBe(false);
  });

  it('the PAGE button cycles UPPER → lower → OTHERS, keeping the cursor on the buttons', () => {
    const k = kb();
    k.x = 8; k.y = 0;
    expect(k.press()).toBe('page');
    expect(k.page).toBe('lower');
    k.press();
    expect(k.page).toBe('others');
    expect([k.x, k.y]).toEqual([6, 0]);
    k.press();
    expect(k.page).toBe('upper');
    expect(k.x).toBe(8);
  });

  it('swapping to a narrower page clamps the cursor column', () => {
    const k = kb();
    k.x = 7; k.y = 1;
    k.swapPage(); k.swapPage();
    expect(k.page).toBe('others');
    expect([k.x, k.y]).toEqual([5, 1]);
  });

  it('START puts the cursor on OK, and A there finishes', () => {
    const k = kb();
    k.toOk();
    expect(k.press()).toBe('ok');
  });

  it('keeps at most maxChars of the initial text', () => {
    expect(kb({ maxChars: 4, initial: 'Bulbasaur' }).text).toBe('Bulb');
  });
});

describe('NamingKeyboard typing (a real keyboard)', () => {
  it('types characters any page has, and moves to OK', () => {
    const k = kb();
    expect(k.type('S')).toBe(true);
    expect(k.type('z')).toBe(true);
    expect(k.type('9')).toBe(true);
    expect(k.type('♀')).toBe(true);
    expect(k.text).toBe('Sz9♀');
    expect(k.focus).toEqual({ kind: 'ok' });
    expect(k.page).toBe('upper');
  });

  it('ignores keys no page has, and key names', () => {
    const k = kb();
    expect(k.type('{')).toBe(false);
    expect(k.type('Shift')).toBe(false);
    expect(k.type('é')).toBe(false);
    expect(k.text).toBe('');
  });

  it('maps near matches', () => {
    const k = kb();
    k.type('’'); k.type('/');
    expect(k.text).toBe("'-");
  });
});

describe('NamingKeyboard result (FR SaveInputText)', () => {
  it('is the name, or null when it is blank', () => {
    expect(kb({ initial: 'Sparky' }).result()).toBe('Sparky');
    expect(kb().result()).toBeNull();
    expect(kb({ initial: '   ' }).result()).toBeNull();
  });
});
