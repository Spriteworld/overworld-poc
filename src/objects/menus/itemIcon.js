// Icons that failed to load: drawn as the question mark from then on, without asking the server again.
const _missingIcons = new Set();

/**
 * An item's icon (`worlds/_base/items/icons`, scripts/extract_item_icons.py): by its id, a TM or HM by its number
 * (`hm01_cut` → hm01.png), the question mark for an item without one. The bag (BagScreen.js) and the item-get box
 * (src/utilities/itemGet.js) draw it.
 * @param {string} id
 * @returns {{key: string, path: string, name: string}}
 */
export function itemIcon(id) {
  const tm = /^(tm|hm)(\d+)/.exec(id ?? '');
  let name = tm ? tm[1] + tm[2] : (id || 'question_mark');
  if (_missingIcons.has(name)) name = 'question_mark';
  return { key: `item-icon-${name}`, path: `items/icons/${name}.png`, name };
}

/** Remember that an item's icon couldn't be loaded: `itemIcon` gives the question mark for it from then on. */
export function markIconMissing(id) {
  _missingIcons.add(itemIcon(id).name);
}
