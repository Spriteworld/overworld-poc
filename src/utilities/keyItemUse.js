import store from '../store/index.js';
import { gameState } from '../data/gameState.js';
import { getItemDef, resolveItemId, NOT_THE_TIME } from '../data/itemDefs.js';
import { openTownMap } from './townMapScreen.js';

/**
 * The overworld a key item's `onUse(field)` acts on (@spriteworld/data `FieldContext`, its docs/items.md "Using a
 * key item"): what the player is doing on the current map, and the moves an item can make there. Null with no player.
 * @param {Phaser.Scene} ui - OverworldUI
 * @returns {object|null} a FieldContext (@spriteworld/data src/items/BaseItem.js)
 */
export function fieldFor(ui) {
  const mapName = ui.registry.get('map');
  const map = mapName ? ui.scene.get(mapName) : null;
  const player = map?.mapPlugins?.player?.player;
  if (!player) return null;
  const { stateMachine, stateDef } = player;
  const state = () => stateMachine.currentState?.name;

  return {
    get inside() { return !!map.config?.inside; },
    get canBike() { return map.getMapFlag?.('can_bike') ?? true; },
    get onBike() { return state() === stateDef.BIKE; },
    // The BIKE state keeps the store's onBike and player-bike-change in step (Player._setOnBike).
    setBike(on) { stateMachine.setState(on ? stateDef.BIKE : stateDef.IDLE); },
    get onSurf() { return state() === stateDef.SURF; },
    get canSurfAhead() {
      const facing = player.getPosInFacingDirection();
      return !player._isHopping && player.canSurfOnto(facing.x, facing.y);
    },
    // Hops onto the water ahead (Character.surfOnEnter); getting off is walking onto the shore.
    surf() {
      stateMachine.setState(stateDef.SURF);
      store.commit('game/SET_ON_SURF', true);
    },
    hasFlag: (name) => !!store.state.game.gameFlags[name],
    openTownMap() {
      // Next tick: the bag's "Use" closes the pause menu (re-enabling input) after it emits use-key-item.
      const tile = gameState.playerTile ?? { x: 0, y: 0 };
      ui.time.delayedCall(0, () => {
        openTownMap(ui, { map: mapName, x: tile.x, y: tile.y }, store.state.game.lastOutdoorLocation)
          .then((shown) => { if (!shown) ui.toast.showMessage("There's no map of this place."); });
      });
    },
    /** A key item with no `onUse` does what the map says: its `trigger: "item"` script under the player, if any. */
    runItemScript: (id) => !!map.mapPlugins?.script?.useItem?.(id),
  };
}

/**
 * The player used a key item (the bag's USE, or the registered-item key): the item's own `onUse` if it has one, else
 * the map's script for it (the Poké Flute by a sleeping Snorlax). If that did nothing, Oak says it isn't the time
 * (`NOT_THE_TIME`), next tick, as the bag closes the pause menu after asking.
 * @param {Phaser.Scene} ui - OverworldUI
 * @param {string} idOrName
 */
export function useKeyItem(ui, idOrName) {
  const field = fieldFor(ui);
  if (!field) return;
  const id = resolveItemId(idOrName);
  const item = getItemDef(id)?.instance;
  const used = item?.hasUse?.() ? item.use(field) : field.runItemScript(id);
  if (!used) ui.time.delayedCall(0, () => ui.game.events.emit('textbox-changedata', NOT_THE_TIME));
}
