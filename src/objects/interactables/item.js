import { Items, Tile } from '@Objects';
import { getPropertyValue, checkOnlyIf } from '@Utilities';
import store from '../../store/index.js';
import { resolveItemId, getItemLabel } from '@Data/itemDefs.js';
import { itemGet } from '@Utilities/itemGet.js';

export default class {
  constructor(scene) {
    this.scene = scene;
  }

  init() {
    if (this.scene.game.config.debug.console.interactableShout) {
      console.log('Interactables::item');
    }
    const collected = store.state.overworld.collectedItems;
    const itemObjs = this.scene.findInteractions('item');
    itemObjs.forEach(obj => {
      if (collected.includes(obj.name)){
        return;
      }

      if (!checkOnlyIf(getPropertyValue(obj.properties, 'only_if'), store.state.game.gameFlags, this.scene.config.variant ?? null, this.scene.mapVars ?? {})) return;

      const itemName = getPropertyValue(obj.properties, 'item');
      if (!itemName){
        return;
      }

      let item = new Items.Pokeball({
        scene: this.scene,
        x: Math.floor(obj.x / Tile.WIDTH),
        y: Math.floor((obj.gid ? obj.y - obj.height : obj.y) / Tile.HEIGHT),
        item: itemName,
        overworldKey: obj.name,
        properties: obj.properties,
      });
    });
  }

  event() {
    if (this.scene.game.config.debug.console.interactableShout) {
      console.log(['Interactables::item::event', this.scene]);
    }

    this._onInteract = (tile) => {
      if (tile.obj.type !== 'item') { return; }

      let item = this.scene.getPropertyFromTile(tile.obj, 'item');
      if (!item) { return; }
      const qty = this.scene.getPropertyFromTile(tile.obj, 'quantity') ?? 1;

      // Remove immediately so a second Z-press (to dismiss the textbox)
      // doesn't re-trigger interact-with-obj for the same tile.
      this.scene.removeInteraction(tile.obj.id);

      // Mark collected so it won't reappear after reload.
      if (tile.obj.overworldKey) {
        store.commit('overworld/COLLECT_ITEM', tile.obj.overworldKey);
      }

      // Maps name items by id ('super_potion'): show the registered label when there is one.
      const id = resolveItemId(item);
      const label = id ? getItemLabel(id).toUpperCase() : item;
      this.scene.game.events.emit('textbox-changedata', `You found a ${label}!`, tile.obj);
      itemGet(this.scene.game, id, { qty }); // the fanfare and the item's box, over the message
      this.scene.game.events.once('textbox-disable', () => {
        this.scene.game.events.emit('item-pickup', { name: item, qty });
        let char = this.scene.characters.get(tile.obj.id);
        if (typeof char === 'undefined') { return; }
        char.remove();
      });
    };
    this.scene.game.events.on('interact-with-obj', this._onInteract);
  }

  destroy() {
    this.scene.game.events.off('interact-with-obj', this._onInteract);
  }
}