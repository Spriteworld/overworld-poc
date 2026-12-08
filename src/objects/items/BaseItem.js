import MovableSprite from '@Objects/characters/MovableSprite';
import { Tile } from '@Objects';
import { INTERACTABLES_REGISTRY, interactablesKeyFor } from '@/worlds/registry.js';

export default class BaseItem extends MovableSprite {
  constructor(config) {
    // The scene's world interactables tileset (set by GameMap.preloadMap).
    const key       = config.scene?.interactablesKey ?? interactablesKeyFor();
    if (!key) console.warn('[BaseItem] no interactables tileset registered — load a world first');
    const gidMap    = INTERACTABLES_REGISTRY[key] ?? {};
    const gen3Gid   = config.tileId + 1;
    const commonGid = gidMap[gen3Gid];
    config.texture = key;
    config.frame   = commonGid != null ? commonGid - 1 : config.tileId;
    super(config);
    
    this.setOrigin(0);
    this.x = config.x * Tile.WIDTH;
    this.y = config.y * Tile.HEIGHT;
    this.setDepth(1);

    config.id = this.constructor.name + (Math.random() + 1).toString(36).substring(7);
    this.setName(config.id);
    
    config.scene.add.existing(this);
    config.scene.addCharacter(this);
    config.scene.interactTile(undefined, config, 0xff0000);

    if (config.scene.game.config.debug.objects === true) {
      // config.scene.mapPlugins?.debug.debugObject(this, this.constructor.name.toLowerCase());
    }
  }

}
