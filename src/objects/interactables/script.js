import store from '../../store/index.js';
import ScriptRunner from '../../utilities/ScriptRunner.js';
import { checkOnlyIf } from '@Utilities';
import { resolveItemId } from '../../data/itemDefs.js';

/**
 * Script interactable plugin.
 *
 * Scans the `interactions` object layer for objects of type `scriptable`.
 * Each scriptable object must have a `script` custom property containing a
 * JSON array of command objects (see docs/scriptables.md for the full reference).
 *
 * Additional object-level properties:
 *   once    (boolean) — if true, the script runs only once per save.
 *                       Completion is recorded as `script_done_<name>` in gameFlags.
 *   trigger (string)  — "interact" (default) fires on player press-Z;
 *                       "enter" fires when the player steps onto the object's tile;
 *                       "item" fires when the player uses the key item named by
 *                       the object's `item` property (e.g. "poke_flute") while
 *                       standing inside the object's rectangle.
 *   item    (string)  — item id for trigger "item" (see useItem()).
 */
export default class Script {
  constructor(scene) {
    this.scene      = scene;
    this._entries   = []; // { obj, commands, once, trigger }
    this._onInteract = null;
    this._enterSub  = null;
  }

  init() {
    if (this.scene.game.config.debug.console.interactableShout) {
      console.log('Interactables::script');
    }

    const objs = [
      ...this.scene.findInteractions('trigger'),
      ...this.scene.findInteractions('on-interact').map(o => ({ ...o, _forceInteract: true })),
    ];

    for (const obj of objs) {
      const script = this.scene.getPropertyFromTile(obj, 'script');
      if (!script) continue;

      // script is a Tiled list property (array), but accept a JSON string too.
      let commands;
      if (Array.isArray(script)) {
        commands = script;
      } else {
        try {
          commands = JSON.parse(script);
        } catch (e) {
          console.warn(`[Script] Invalid JSON for object "${obj.name}":`, e.message);
          continue;
        }
      }
      if (!Array.isArray(commands)) {
        console.warn(`[Script] Script for object "${obj.name}" must be a JSON array.`);
        continue;
      }

      const once    = !!this.scene.getPropertyFromTile(obj, 'once');
      const trigger = obj._forceInteract ? 'interact' : (this.scene.getPropertyFromTile(obj, 'trigger') ?? 'interact');
      const onlyIf  = this.scene.getPropertyFromTile(obj, 'only_if') ?? null;
      const rawItem = this.scene.getPropertyFromTile(obj, 'item') || null;
      const item    = rawItem ? (resolveItemId(rawItem) ?? rawItem) : null;

      // Register as interactive tile (visible debug outline uses purple).
      // Item triggers aren't pressed, so they stay out of the Z-press registry
      // (it matches an object's top-left tile, which a wide rect may share
      // with something the player does want to talk to).
      if (trigger !== 'item') {
        this.scene.interactTile(this.scene.game.config.tilemap, obj, 0x9040d0);
      }

      this._entries.push({ obj, commands, once, trigger, onlyIf, item });
    }

    // ── map-settings script ──────────────────────────────────────────────────
    const mapProps     = this.scene.config?.map?.properties ?? [];
    const mapSettings  = mapProps.find(p => p.name === 'map-settings')?.value;
    const mapScript    = mapSettings?.script;
    if (mapScript?.trigger && Array.isArray(mapScript.script) && mapScript.script.length) {
      this._entries.push({
        obj:      { name: 'map_settings_script' },
        commands: mapScript.script,
        once:     false,
        trigger:  mapScript.trigger,
        onlyIf:   null,
      });
    }
  }

  event() {
    // ── Interact trigger ────────────────────────────────────────────────────
    this._onInteract = (tile) => {
      if (tile.obj.type !== 'trigger' && tile.obj.type !== 'on-interact') return;
      const entry = this._entries.find(e => e.obj === tile.obj && e.trigger === 'interact');
      if (!entry) return;
      this._run(entry);
    };
    this.scene.game.events.on('interact-with-obj', this._onInteract);

    // ── Enter trigger ───────────────────────────────────────────────────────
    const enterEntries = this._entries.filter(e => e.trigger === 'enter');
    if (enterEntries.length && this.scene.gridEngine) {
      this._enterSub = this.scene.gridEngine
        .positionChangeStarted()
        .subscribe(({ charId, enterTile }) => {
          if (charId !== 'player') return;
          for (const entry of enterEntries) {
            const tx = Math.floor(entry.obj.x / 32);
            const ty = Math.floor(entry.obj.y / 32);
            const tw = Math.max(1, Math.floor((entry.obj.width  ?? 32) / 32));
            const th = Math.max(1, Math.floor((entry.obj.height ?? 32) / 32));
            if (enterTile.x >= tx && enterTile.x < tx + tw &&
                enterTile.y >= ty && enterTile.y < ty + th) {
              this._run(entry);
            }
          }
        });
    }

    // ── Map-enter trigger ─────────────────────────────────────────────────
    // Run immediately — event() is only called after GridEngine is fully
    // initialised (ge_init = true), so no extra deferral is needed.
    // Running now (before the first render) ensures scripts execute while
    // the camera fade-in overlay is still opaque.
    const mapEnterEntries = this._entries.filter(e => e.trigger === 'map_enter');
    for (const entry of mapEnterEntries) {
      this._run(entry);
    }
  }

  update() {}

  destroy() {
    if (this._onInteract) {
      this.scene.game.events.off('interact-with-obj', this._onInteract);
    }
    this._enterSub?.unsubscribe();
  }

  /**
   * Run the first `trigger: "item"` script for `itemId` whose rectangle holds
   * the player. Called by OverworldUI when a key item is used from the bag or
   * the registered-item button. The script starts on the next tick so the
   * pause menu's close() (which re-enables input) runs before the script
   * locks input.
   * @param {string} itemId - resolved item id, e.g. 'poke_flute'
   * @returns {boolean} true when a script was started
   */
  useItem(itemId) {
    const ge = this.scene.gridEngine;
    if (!itemId || !ge?.hasCharacter?.('player')) return false;
    const pos = ge.getPosition('player');
    const flags = store.state.game.gameFlags;
    const entry = this._entries.find(e => {
      if (e.trigger !== 'item' || e.item !== itemId) return false;
      if (!checkOnlyIf(e.onlyIf, flags, this.scene.config.variant ?? null, this.scene.mapVars ?? {})) return false;
      const tx = Math.floor(e.obj.x / 32);
      const ty = Math.floor(e.obj.y / 32);
      const tw = Math.max(1, Math.floor((e.obj.width  ?? 32) / 32));
      const th = Math.max(1, Math.floor((e.obj.height ?? 32) / 32));
      return pos.x >= tx && pos.x < tx + tw && pos.y >= ty && pos.y < ty + th;
    });
    if (!entry) return false;
    this.scene.time.delayedCall(0, () => this._run(entry));
    return true;
  }

  // ─── Private ──────────────────────────────────────────────────────────────

  _run(entry) {
    if (!checkOnlyIf(entry.onlyIf, store.state.game.gameFlags, this.scene.config.variant ?? null, this.scene.mapVars ?? {})) return;
    if (entry.once) {
      const flag = `script_done_${entry.obj.name}`;
      if (store.state.game.gameFlags[flag]) return;
      store.commit('game/PATCH_FLAGS', { [flag]: true });
    }
    new ScriptRunner(this.scene, [...entry.commands]).run();
  }
}
