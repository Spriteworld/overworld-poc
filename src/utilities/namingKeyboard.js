/**
 * The naming screen's keyboard, without any drawing: pages of keys, the cursor and the name typed so far.
 * Rules from pokefirered's src/naming_screen.c (HandleDpadMovement, KeyboardKeyHandler_*, SwapKeyboardPage,
 * SaveInputText). NamingScreen (src/scenes/misc/NamingScreen.js) draws it and feeds it input.
 *
 * The cursor is `{x, y}`. While `x` is less than the page's column count it is on a key (`y` 0–3). At `x` ===
 * column count it is on the button column on the right, where `y` 0–2 is PAGE, BACK, OK.
 *
 * Differences from FR:
 * - The OTHERS page only holds characters a name can keep (src/utilities/sanitizeName.js). FR's / … “ ” ‘ become
 *   & . , ' here.
 * - A blank key on a letter page types a space, as in Emerald, where the rows are padded with spaces.
 * - `type(char)` takes a character from a real keyboard.
 */

/** The pages in the order the PAGE button (and SELECT) cycles them. FR starts on UPPER. */
export const PAGES = Object.freeze(['upper', 'lower', 'others']);

/** Each page's rows. A row is padded with spaces to the page's column count. */
export const PAGE_ROWS = Object.freeze({
  upper:  ['ABCDEF .', 'GHIJKL ,', 'MNOPQRS ', 'TUVWXYZ '],
  lower:  ['abcdef .', 'ghijkl ,', 'mnopqrs ', 'tuvwxyz '],
  others: ['01234 ', '56789 ', "!?♂♀&-", ".,'   "],
});

/** Labels on the PAGE button, keyed by the page it switches *to* (FR's sPageToNextGfxId). */
export const PAGE_LABELS = Object.freeze({ upper: 'UPPER', lower: 'lower', others: 'OTHERS' });

/** The button column, top to bottom (FR's sButtonKeyRoles). */
export const BUTTONS = Object.freeze(['page', 'back', 'ok']);

export const ROW_COUNT = 4;

/** Every character on any page (spaces included): what `type()` accepts. */
const TYPEABLE = new Set(Object.values(PAGE_ROWS).flatMap(rows => rows.flatMap(r => Array.from(r))));

/** A real keyboard's characters that have a near match on the pages. */
const TYPE_ALIASES = { '‘': "'", '’': "'", '`': "'", '/': '-', '…': '.' };

/** FR's sKeyRowToButtonRow: moving from key row r onto the button column lands on this button. */
const KEY_ROW_TO_BUTTON = [0, 1, 1, 2];
/** FR's sButtonRowToKeyRow: moving off the top or bottom button lands on this key row. */
const BUTTON_TO_KEY_ROW = [0, 0, 3];

/** How many key columns a page has. */
export function columnCount(page) {
  return Array.from(PAGE_ROWS[page][0]).length;
}

/** The character on a page at a key position. */
export function charAt(page, x, y) {
  return Array.from(PAGE_ROWS[page][y] ?? '')[x] ?? ' ';
}

export default class NamingKeyboard {
  /**
   * @param {{maxChars?: number, initial?: string, page?: string}} [opts]
   *   maxChars: the name's longest length (FR: 7 player/rival, 8 box, 10 Pokémon).
   *   initial: text to start with (FR always starts blank: copyExistingString is FALSE in every template).
   *   page: the first page (FR: upper).
   */
  constructor({ maxChars = 10, initial = '', page = 'upper' } = {}) {
    this.maxChars = Math.max(1, maxChars | 0);
    this.page = PAGES.includes(page) ? page : 'upper';
    /** @type {string[]} */
    this.chars = Array.from(String(initial ?? '')).slice(0, this.maxChars);
    this.x = 0;
    this.y = 0;
    /** The key row the cursor left from when it moved onto the button column (FR's tButtonId). */
    this._savedRow = 0;
  }

  /** The name typed so far. */
  get text() { return this.chars.join(''); }

  get columns() { return columnCount(this.page); }

  get full() { return this.chars.length >= this.maxChars; }

  get onButtons() { return this.x === this.columns; }

  /** What the cursor is on: `{kind: 'char', char}` or `{kind: 'page'|'back'|'ok'}`. */
  get focus() {
    if (this.onButtons) return { kind: BUTTONS[this.y] };
    return { kind: 'char', char: charAt(this.page, this.x, this.y) };
  }

  /** The page the PAGE button switches to. */
  get nextPage() { return PAGES[(PAGES.indexOf(this.page) + 1) % PAGES.length]; }

  /**
   * Move the cursor one step (FR's HandleDpadMovement). Left and right wrap through the button column. Moving
   * onto the button column picks the button level with the row. Moving off it returns to the row the cursor
   * came from (middle button) or the top/bottom row.
   * @param {'up'|'down'|'left'|'right'} dir
   */
  move(dir) {
    const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
    const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
    const cols = this.columns;
    // FR runs this every frame, so resting on PAGE or OK already counts.
    if (this.x === cols) this._noteButtonRow(this.y);
    const prevX = this.x;
    let x = this.x + dx;
    let y = this.y + dy;

    if (x < 0) x = cols;
    if (x > cols) x = 0;

    if (dx !== 0) {
      if (x === cols) {
        this._savedRow = y;
        y = KEY_ROW_TO_BUTTON[y];
      } else if (prevX === cols) {
        y = y === 1 ? this._savedRow : BUTTON_TO_KEY_ROW[y];
      }
    }

    if (x === cols) {
      if (y < 0) y = BUTTONS.length - 1;
      if (y >= BUTTONS.length) y = 0;
      this._noteButtonRow(y);
    } else {
      if (y < 0) y = ROW_COUNT - 1;
      if (y >= ROW_COUNT) y = 0;
    }
    this.x = x;
    this.y = y;
  }

  /**
   * FR stores BUTTON_BACK / BUTTON_OK (1 / 2) in tButtonId while the cursor is on PAGE / OK, and reads it as a key
   * row when the cursor leaves the middle button: down from PAGE to BACK and off goes to row 1, up from OK to row 2.
   */
  _noteButtonRow(y) {
    if (y === 0) this._savedRow = 1;
    else if (y === BUTTONS.length - 1) this._savedRow = 2;
  }

  /**
   * The A button on whatever the cursor is on.
   * @returns {'char'|'full'|'page'|'back'|'ok'} what happened ('full': a character was added and the name is now
   *   full, so the cursor moved to OK)
   */
  press() {
    const focus = this.focus;
    if (focus.kind === 'char') return this.add(focus.char) ? 'full' : 'char';
    if (focus.kind === 'page') { this.swapPage(); return 'page'; }
    if (focus.kind === 'back') { this.backspace(); return 'back'; }
    return 'ok';
  }

  /**
   * Add a character at the end. When the name is already full the last character is replaced, as FR's
   * GetTextEntryPosition does. When this fills the name, the cursor jumps to OK (FR's STATE_MOVE_TO_OK_BUTTON).
   * @returns {boolean} whether the name is now full
   */
  add(char) {
    if (this.full) this.chars[this.maxChars - 1] = char;
    else this.chars.push(char);
    if (this.full) { this.toOk(); return true; }
    return false;
  }

  /** B, or the BACK button: remove the last character. @returns {boolean} whether there was one */
  backspace() {
    return this.chars.pop() !== undefined;
  }

  /** START: put the cursor on OK. */
  toOk() {
    this.x = this.columns;
    this.y = BUTTONS.indexOf('ok');
    this._savedRow = 2;
  }

  /**
   * SELECT, or the PAGE button: the next page (FR's MainState_WaitPageSwap). The cursor stays on the button
   * column if it was there, otherwise it stays in its column, clamped to the new page's width.
   */
  swapPage() {
    const wasOnButtons = this.onButtons;
    this.page = this.nextPage;
    if (wasOnButtons) this.x = this.columns;
    else if (this.x >= this.columns) this.x = this.columns - 1;
  }

  /**
   * A character from a real keyboard: added if a page has it (or a near match), then the cursor goes to OK, so
   * Enter finishes the name. Typing never moves to another page.
   * @param {string} key - KeyboardEvent.key
   * @returns {boolean} whether it was typed
   */
  type(key) {
    if (typeof key !== 'string' || Array.from(key).length !== 1) return false;
    const char = TYPE_ALIASES[key] ?? key;
    if (!TYPEABLE.has(char)) return false;
    this.add(char);
    this.toOk();
    return true;
  }

  /**
   * The name to keep, as FR's SaveInputText: nothing (null) when it is blank, so the caller keeps what it had.
   * @returns {string|null}
   */
  result() {
    return this.text.trim() ? this.text : null;
  }
}
