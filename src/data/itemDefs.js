const _defs = new Map();
const _nameIndex = new Map();
let _defaultMartItems = [];

function _normalize(name) {
  return name.toLowerCase().replace(/[-_\s]/g, '').replace(/[éèê]/g, 'e');
}

/**
 * Register a world's item definitions.
 *
 * @param {object}   config
 * @param {Array<{instance: BaseItem, label?, category?, price?, description?}>} config.items
 *        Item entries. Each is keyed by `instance.getId()` (e.g. 'potion' — see
 *        ITEM_IDS in @spriteworld/data); overrides replace the instance's values.
 * @param {string[]} [config.defaultMartItems] - Item ids stocked by marts with no explicit list.
 */
export function registerItemDefs({ items, defaultMartItems }) {
  for (const entry of items) {
    const inst = entry.instance;
    const id   = inst.getId();
    if (_defs.has(id) && _defs.get(id).cls !== inst.constructor) {
      console.warn(`[itemDefs] item id "${id}" registered twice (${_defs.get(id).cls.name} → ${inst.constructor.name})`);
    }
    const def = {
      id,
      label:       entry.label ?? inst.getName(),
      category:    entry.category ?? inst.getCategory(),
      price:       entry.price ?? inst.price,
      description: entry.description ?? inst.description,
      cls:         inst.constructor,
      instance:    inst,
    };
    _defs.set(id, def);
    _nameIndex.set(_normalize(id), id);
    for (const alias of inst.getAliases()) {
      _nameIndex.set(alias, id);
    }
    _nameIndex.set(_normalize(def.label), id);
  }
  if (defaultMartItems) _defaultMartItems = defaultMartItems;
}

/**
 * Resolve an item id, display name or alias to its string id ('potion').
 * Returns null when the item is not registered by the loaded world.
 * @param {string} idOrName
 * @returns {string|null}
 */
export function resolveItemId(idOrName) {
  if (typeof idOrName !== 'string' || idOrName === '') return null;
  if (_defs.has(idOrName)) return idOrName;
  return _nameIndex.get(_normalize(idOrName)) ?? null;
}

export function getItemDef(id) {
  return _defs.get(id) ?? null;
}

export function getItemLabel(id) {
  return _defs.get(id)?.label ?? `Item #${id}`;
}

export function getItemPrice(id) {
  return _defs.get(id)?.price ?? 0;
}

export function getItemDescription(id) {
  return _defs.get(id)?.description ?? '';
}

export function getItemCategory(id) {
  return _defs.get(id)?.category ?? 'other';
}

export function isKeyItem(id) {
  return getItemCategory(id) === 'key';
}

/** What a key item used where it does nothing says (OverworldUI's `use-key-item`). */
export const NOT_THE_TIME = "Oak: Now isn't the time to use that.";

const CATEGORY_TO_BAG_LIST = {
  medicine: 'medicine',
  balls:    'pokeballs',
  ball:     'pokeballs',
  tm:       'tms',
  hm:       'tms',
  key:      'keyItems',
};

export function getBagListKey(id) {
  return CATEGORY_TO_BAG_LIST[getItemCategory(id)] ?? 'items';
}

export function getDefaultMartItems() {
  return _defaultMartItems;
}

export function getSellPrice(id) {
  return Math.floor(getItemPrice(id) / 2);
}
