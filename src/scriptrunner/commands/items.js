import store from '../../store/index.js';
import { resolveItemId, getItemLabel } from '../../data/itemDefs.js';
import { itemGet } from '../../utilities/itemGet.js';
import { bagItemCount } from '../../store/modules/bag.js';

function resolveItemField(field) {
  if (typeof field === 'string') return field;
  if (field && typeof field === 'object') return field.item ?? field.name ?? '';
  return '';
}

export default {
  give_item(runner, cmd) {
    const raw = resolveItemField(cmd.item);
    const qty = cmd.qty ?? 1;
    store.commit('bag/PICKUP', { name: raw, qty });
    // The fanfare and the item's box; the script goes on once it has gone.
    itemGet(runner._scene?.game, resolveItemId(raw), { qty, done: () => runner._step() });
  },

  remove_item(runner, cmd) {
    // REMOVE_ITEM, not USE_ITEM: using a key item never uses it up, but a script taking one (Oak's Parcel) does.
    const qty = cmd.qty ?? 1;
    if (qty > 0) store.commit('bag/REMOVE_ITEM', { id: resolveItemField(cmd.item), qty });
    runner._step();
  },

  /** `then` when the bag holds at least `qty` (default 1) of the item, in any pocket. */
  if_has_item(runner, cmd) {
    const raw   = resolveItemField(cmd.item);
    const id    = resolveItemId(raw);
    const qty   = Math.max(1, Number(cmd.qty) || 1);
    const count = id != null ? bagItemCount(store.state.bag, id) : 0;
    const found = count >= qty;
    if (runner._debug()) console.log(`[ScriptRunner] if_has_item — item: "${raw}" (id=${id}) ${count}/${qty} → ${found ? 'pass' : 'fail'}`);
    runner._branch(found ? (cmd.then ?? []) : (cmd.else ?? []));
  },

  /**
   * Swap items with an NPC: with `give_qty` (default 1) of `give` in the bag, take them, give `get_qty` of `get`
   * with the fanfare, then run `yes`; without enough, run `no` and change nothing.
   */
  trade_item(runner, cmd) {
    const giveRaw = resolveItemField(cmd.give);
    const getRaw  = resolveItemField(cmd.get);
    const giveId  = resolveItemId(giveRaw);
    const giveQty = Math.max(1, Number(cmd.give_qty) || 1);
    const getQty  = Math.max(1, Number(cmd.get_qty) || 1);
    const enough  = giveId != null && bagItemCount(store.state.bag, giveId) >= giveQty;
    if (runner._debug()) console.log(`[ScriptRunner] trade_item — ${giveQty}× "${giveRaw}" for ${getQty}× "${getRaw}" → ${enough ? 'yes' : 'no'}`);
    if (!enough) { runner._branch(cmd.no ?? []); return; }
    store.commit('bag/REMOVE_ITEM', { id: giveId, qty: giveQty });
    store.commit('bag/PICKUP', { name: getRaw, qty: getQty });
    itemGet(runner._scene?.game, resolveItemId(getRaw), { qty: getQty, done: () => runner._branch(cmd.yes ?? []) });
  },
};
