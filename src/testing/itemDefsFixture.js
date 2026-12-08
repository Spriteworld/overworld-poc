// Item table for tests: every item class in @spriteworld/pokemon-data plus one key item, in the
// shape a world's items.js exports ({ items, defaultMartItems }), for registerItemDefs.
// Character's own tests use it instead of a world's items, so they pass without any world checked out.
// Each world tests its own items.js (worlds/<world>/items.test.js).
import { BaseItem, Items, ITEM_IDS } from '@spriteworld/pokemon-data';

/** A key item no world defines: data has none, they are all world-specific (Oak's Parcel, S.S. Ticket …). */
export class TestParcel extends BaseItem {
  constructor() {
    super({
      id: 'test_parcel',
      name: 'Test Parcel',
      category: 'key',
      description: 'A key item that exists only in tests.',
      aliases: ['Parcel'],
    });
  }
}

export default {
  items: [...Object.values(Items), TestParcel].map(cls => ({ instance: new cls() })),
  defaultMartItems: [ITEM_IDS.POTION, ITEM_IDS.POKE_BALL, ITEM_IDS.ANTIDOTE, ITEM_IDS.REPEL],
};
