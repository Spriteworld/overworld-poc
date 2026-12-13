/** `TabCursor.cursor` on the tab strip instead of a row of the open tab. */
export const ON_TABS = -1;

/**
 * The cursor of a tabbed screen: which tab is open, and which row of the open tab's list the cursor is on.
 *
 * With a `strip` (OPTION, DEBUG; drawn with `KitPanel.tabs`) the tab strip is a stop of its own:
 * - On the strip, ◄► (`tabNav`) change the tab, wrapping, and ▼ or A (`nav`, `enter`) go into it.
 * - In the list, ▲▼ (`nav`) move through the rows, the strip coming between the last row and the first. ◄► are
 *   the row's (OPTION changes the value), unless `sidesInList`: then they change the tab there too, the cursor on
 *   the new tab's first row.
 *
 * Without one (the bag's pockets, drawn with `KitPanel.pager`) the cursor is always in the list: ▲▼ stop at its
 * ends, and ◄► change the tab, the cursor on the new tab's first row.
 *
 * It holds no rows itself: `size(tab)` says how many the tab has now, so rows that come and go (an option that
 * shows once a flag is set, an item used up) are always counted right.
 */
export default class TabCursor {
  /**
   * @param {number} count - how many tabs
   * @param {(tab: number) => number} size - how many rows a tab has now
   * @param {{strip?: boolean, sidesInList?: boolean}} [opts]
   */
  constructor(count, size, { strip = true, sidesInList = false } = {}) {
    this.count = count;
    this.size = size;
    this.strip = strip;
    this.sidesInList = sidesInList || !strip;
    this.reset();
  }

  /** The first tab, the cursor on the strip (without one, on the first row). */
  reset() {
    /** The open tab. */
    this.tab = 0;
    /** The cursor row in the open tab, or ON_TABS. */
    this.cursor = this.strip ? ON_TABS : 0;
  }

  /** Whether the cursor is on the tab strip. */
  get onTabs() {
    return this.cursor === ON_TABS;
  }

  /**
   * ▲▼: the next row, the strip counting as a stop between the last row and the first; without a strip, the next
   * row as far as the list's ends.
   * @returns {boolean} whether the cursor moved
   */
  nav(delta) {
    const was = this.cursor;
    const n = this.size(this.tab);
    if (this.strip) {
      const stops = n + 1;
      this.cursor = (((this.cursor + 1 + delta) % stops) + stops) % stops - 1;
    } else {
      this.cursor = Math.max(0, Math.min(n - 1, this.cursor + delta));
    }
    return this.cursor !== was;
  }

  /**
   * ◄►: the next tab, wrapping. From the list (`sidesInList`) the cursor goes to the new tab's first row, or onto
   * the strip when it has none.
   * @returns {boolean} false when ◄► are the row's to use (the cursor in the list, without `sidesInList`)
   */
  tabNav(delta) {
    if (!this.onTabs && !this.sidesInList) return false;
    this.tab = (this.tab + delta + this.count) % this.count;
    if (!this.onTabs) this.cursor = this.strip && this.size(this.tab) === 0 ? ON_TABS : 0;
    return true;
  }

  /**
   * A on the strip: into the open tab, on its first row.
   * @returns {boolean} false when the cursor is in the list already or the tab has no rows
   */
  enter() {
    if (!this.onTabs || this.size(this.tab) === 0) return false;
    this.cursor = 0;
    return true;
  }

  /**
   * Keep the cursor on a row that is there (the open tab may have lost some): on the last row, or with none left
   * on the strip (without one, row 0).
   */
  clamp() {
    if (this.onTabs) return;
    const n = this.size(this.tab);
    this.cursor = n ? Math.min(this.cursor, n - 1) : this.strip ? ON_TABS : 0;
  }
}
