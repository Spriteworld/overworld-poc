import {
  resolveItemId, getItemLabel, getItemCategory, isKeyItem, getBagListKey,
} from '../../data/itemDefs.js';

/** FRLG PC item storage (`PC_ITEMS_COUNT`): distinct item slots, and the most of one item a slot (or a bag stack) holds. */
export const PC_ITEM_SLOTS  = 30;
export const MAX_ITEM_STACK = 999;

const POCKETS = ['items', 'medicine', 'pokeballs', 'tms', 'keyItems'];

/**
 * How many of item `id` the PC can still take: 0 when every slot is used by other items.
 * @param {{id: string, quantity: number}[]} pcItems
 * @param {string} id
 * @returns {number}
 */
export function pcItemRoom(pcItems, id) {
  const entry = pcItems.find(e => e.id === id);
  if (entry) return MAX_ITEM_STACK - entry.quantity;
  return pcItems.length < PC_ITEM_SLOTS ? MAX_ITEM_STACK : 0;
}

/** How many of item `id` the bag holds (1 for an owned key item). */
export function bagItemCount(bagState, id) {
  for (const key of POCKETS) {
    const entry = bagState[key].find(e => e.id === id);
    if (entry) return key === 'keyItems' ? 1 : entry.quantity;
  }
  return 0;
}

const bag = {
  namespaced: true,

  state: () => ({
    items:          [],
    medicine:       [],
    pokeballs:      [],
    tms:            [],
    keyItems:       [],
    registeredItem: null,
    /** PC item storage (the bedroom PC / {PLAYER}'s PC): `{id, label, quantity}`, key items included (quantity 1). */
    pcItems:        [],
  }),

  mutations: {
    PICKUP(state, payload) {
      const raw  = typeof payload === 'string' ? payload : (payload.name ?? payload.id);
      const qty  = typeof payload === 'string' ? 1 : (payload.qty ?? 1);
      const id   = resolveItemId(raw);

      if (id == null) {
        console.warn(`[bag/PICKUP] unknown item "${raw}"`);
        return;
      }

      const label   = getItemLabel(id);
      const listKey = getBagListKey(id);

      if (listKey === 'keyItems') {
        if (!state.keyItems.some(e => e.id === id)) {
          state.keyItems.push({ id, label });
        }
        return;
      }

      const list  = state[listKey];
      const entry = list.find(e => e.id === id);
      if (entry) {
        entry.quantity += qty;
      } else {
        list.push({ id, label, quantity: qty });
      }
    },

    REGISTER_ITEM(state, idOrName) {
      const id = resolveItemId(idOrName);
      state.registeredItem = (state.registeredItem === id) ? null : id;
    },

    LOAD(state, saved) {
      if (!saved.bag) return;
      for (const key of ['items', 'medicine', 'pokeballs', 'tms', 'keyItems']) {
        if (!Array.isArray(saved.bag[key])) continue;
        state[key] = saved.bag[key].map(e => {
          if (typeof e.id === 'string' && resolveItemId(e.id) === e.id) return e;
          // Legacy saves: numeric world-local ids (pre string-id) or name-only
          // entries. Both carry a display name we can resolve to the string id.
          const id = resolveItemId(e.label ?? e.name ?? '');
          if (id == null) {
            console.warn(`[bag/LOAD] dropping unknown saved item`, e);
            return null;
          }
          const label = getItemLabel(id);
          return e.quantity != null ? { id, label, quantity: e.quantity } : { id, label };
        }).filter(Boolean);
      }
      if (Array.isArray(saved.bag.pcItems)) {
        state.pcItems = saved.bag.pcItems.filter(e => typeof e?.id === 'string' && resolveItemId(e.id) === e.id);
      }
      if (saved.bag.registeredItem !== undefined) {
        // Legacy numeric ids carry no name to migrate from; resolveItemId()
        // returns null for them, which just unregisters the item.
        state.registeredItem = resolveItemId(saved.bag.registeredItem);
      }
    },

    USE_ITEM(state, idOrName) {
      const id = resolveItemId(idOrName);
      if (id == null || isKeyItem(id)) return;
      for (const key of ['items', 'medicine', 'pokeballs', 'tms']) {
        const idx = state[key].findIndex(e => e.id === id);
        if (idx === -1) continue;
        state[key][idx].quantity--;
        if (state[key][idx].quantity <= 0) state[key].splice(idx, 1);
        return;
      }
    },

    /**
     * Take `qty` of item `id` out of the bag, whatever its pocket: a key item goes (and is unregistered), others lose
     * `qty`, clamped to what the bag holds. The script command `remove_item` (Oak's Parcel). Nothing when it isn't there.
     */
    REMOVE_ITEM(state, { id: raw, qty = 1 }) {
      const id = resolveItemId(raw);
      if (id == null || qty <= 0) return;
      if (isKeyItem(id)) {
        state.keyItems = state.keyItems.filter(e => e.id !== id);
        if (state.registeredItem === id) state.registeredItem = null;
        return;
      }
      const list = state[getBagListKey(id)];
      const idx  = list.findIndex(e => e.id === id);
      if (idx === -1) return;
      list[idx].quantity -= qty;
      if (list[idx].quantity <= 0) list.splice(idx, 1);
    },

    /** Put items straight into PC storage (the new-game PC items). Whatever doesn't fit is dropped. */
    ADD_PC_ITEM(state, { id: raw, qty = 1 }) {
      const id = resolveItemId(raw);
      if (id == null) { console.warn(`[bag/ADD_PC_ITEM] unknown item "${raw}"`); return; }
      const n = Math.min(isKeyItem(id) ? 1 : qty, pcItemRoom(state.pcItems, id));
      if (n <= 0) return;
      const entry = state.pcItems.find(e => e.id === id);
      if (entry) {
        if (!isKeyItem(id)) entry.quantity += n;
      } else {
        state.pcItems.push({ id, label: getItemLabel(id), quantity: n });
      }
    },

    /**
     * Move `qty` of item `id` from the bag to PC storage (PC DEPOSIT ITEM). Clamped to what the bag holds and the PC
     * has room for. Depositing the registered key item unregisters it.
     */
    DEPOSIT_TO_PC(state, { id: raw, qty = 1 }) {
      const id = resolveItemId(raw);
      if (id == null) return;
      const n = Math.min(qty, bagItemCount(state, id), pcItemRoom(state.pcItems, id));
      if (n <= 0) return;
      bag.mutations.REMOVE_ITEM(state, { id, qty: n });
      bag.mutations.ADD_PC_ITEM(state, { id, qty: n });
    },

    /** Move `qty` of item `id` from PC storage to the bag (PC WITHDRAW ITEM). Clamped to what the PC holds. */
    WITHDRAW_FROM_PC(state, { id: raw, qty = 1 }) {
      const id  = resolveItemId(raw);
      const idx = state.pcItems.findIndex(e => e.id === id);
      if (idx === -1) return;
      const n = Math.min(qty, state.pcItems[idx].quantity);
      if (n <= 0) return;
      state.pcItems[idx].quantity -= n;
      if (state.pcItems[idx].quantity <= 0) state.pcItems.splice(idx, 1);
      bag.mutations.PICKUP(state, { id, qty: n });
    },

    RESET(state) {
      state.items          = [];
      state.medicine       = [];
      state.pokeballs      = [];
      state.tms            = [];
      state.keyItems       = [];
      state.registeredItem = null;
      state.pcItems        = [];
    },
  },
};

export default bag;
