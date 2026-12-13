import store from '../../store/index.js';
import { resolveItemId, getItemLabel } from '../../data/itemDefs.js';
import { itemGet } from '../../utilities/itemGet.js';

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

  if_has_item(runner, cmd) {
    const raw = resolveItemField(cmd.item);
    const id  = resolveItemId(raw);
    const bag = store.state.bag;
    const found = id != null && (
      bag.items.some(e => e.id === id) ||
      bag.medicine.some(e => e.id === id) ||
      bag.pokeballs.some(e => e.id === id) ||
      bag.tms.some(e => e.id === id) ||
      bag.keyItems.some(e => e.id === id)
    );
    if (runner._debug()) console.log(`[ScriptRunner] if_has_item — item: "${raw}" (id=${id}) → ${found ? 'pass' : 'fail'}`);
    runner._branch(found ? (cmd.then ?? []) : (cmd.else ?? []));
  },
};
