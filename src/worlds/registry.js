import * as Tile from '@Objects/Tile.js';
import Tileset from '@Tileset';
import { SpriteworldMap } from '@Maps';
import baseSounds from '@Worlds/_base/sounds.json';
import { registerItemDefs } from '@Data/itemDefs.js';
import { registerWorldFlags } from '@Data/gameFlags.js';
import { registerQuests } from '@/quests/registry.js';

export const MAP_REGISTRY = {
  'Spriteworld': SpriteworldMap,
};
export const TILESET_REGISTRY = {};
export const TILESET_JSON_REGISTRY = {};
// Interactables tileset name → { gen3 GID: interactables GID } for the item
// tiles (cut tree, bush, boulder, poké ball). Each world registers its own
// tileset (`<world>_interactables`); BaseItem draws from the one the
// current map uses (see GameMap.preloadMap / interactablesKeyFor).
export const INTERACTABLES_REGISTRY = {};
export const WORLD_MAP_KEYS = {};
export const WORLD_FILES = [];
export const INSIDE_MAP_SCENE_KEYS = [];
export const WORLD_SCENES = {};
export const WORLD_GAME_DEFS = {};
/** Each world's Town Map: `{ data, image }`, the JSON and PNG townmap.py writes to worlds/<world>/townmap/. */
export const TOWN_MAPS = [];
export const SOUND_REGISTRY = {
  bgm: { ...baseSounds.bgm },
  se:  { ...baseSounds.se  },
};

export function registerWorld(config) {
  Object.assign(MAP_REGISTRY, config.maps);

  for (const [name, ts] of Object.entries(config.tilesets ?? {})) {
    TILESET_REGISTRY[name] = { url: ts.url, frameWidth: Tile.WIDTH, frameHeight: Tile.HEIGHT };
    TILESET_JSON_REGISTRY[name] = ts.json;
  }

  if (config.interactables) {
    const { name, url, json, gen3Map } = config.interactables;
    TILESET_REGISTRY[name] = { url, frameWidth: Tile.WIDTH, frameHeight: Tile.HEIGHT };
    TILESET_JSON_REGISTRY[name] = json;
    INTERACTABLES_REGISTRY[name] = gen3Map ?? {};
  }

  Object.assign(WORLD_MAP_KEYS, config.worldMapKeys ?? {});

  if (config.worldFile) WORLD_FILES.push(config.worldFile);

  INSIDE_MAP_SCENE_KEYS.push(...(config.insideMapSceneKeys ?? []));

  Object.assign(WORLD_SCENES, config.scenes ?? {});

  if (config.gameDef) WORLD_GAME_DEFS[config.gameDef.id] = config.gameDef;

  if (config.townMap) TOWN_MAPS.push(config.townMap);

  if (config.sprites) Object.assign(Tileset.sprites, config.sprites);
  if (config.trainerSprites) Object.assign(Tileset.trainer, config.trainerSprites);

  if (config.sounds?.bgm) Object.assign(SOUND_REGISTRY.bgm, config.sounds.bgm);
  if (config.sounds?.se)  Object.assign(SOUND_REGISTRY.se,  config.sounds.se);

  if (config.items) registerItemDefs(config.items);
  if (config.flags) registerWorldFlags(config.flags);
  if (config.quests) registerQuests(config.quests);
}

const SHARED = {
  'gen3_inside':       { url: Tileset.gen3inside,       json: Tileset.gen3inside_json },
  'gen3_outside':      { url: Tileset.gen3outside,      json: Tileset.gen3outside_json },
  'rse_inside':        { url: Tileset.rse_inside,       json: Tileset.rse_inside_json },
  'rse_outside':       { url: Tileset.rse_outside,      json: Tileset.rse_outside_json },
  'animated_grass':    { url: Tileset.animated_grass,    json: Tileset.animated_grass_json },
  'caves':             { url: Tileset.caves,             json: Tileset.caves_json },
  'gen3_gyms_inside':  { url: Tileset.gen3_gyms_inside,  json: Tileset.gen3_gyms_inside_json },
};

for (const [name, ts] of Object.entries(SHARED)) {
  TILESET_REGISTRY[name] = { url: ts.url, frameWidth: Tile.WIDTH, frameHeight: Tile.HEIGHT };
  TILESET_JSON_REGISTRY[name] = ts.json;
}

/**
 * The interactables tileset a map should use for its item sprites: the one
 * in the map's own tileset list (`<world>_interactables`, always firstgid 1
 * in pipeline-built maps), else the first one any loaded world registered.
 * @param {string[]} tilesetNames names of the map's tilesets
 * @returns {string|null}
 */
export function interactablesKeyFor(tilesetNames = []) {
  const own = tilesetNames.find(n => n in INTERACTABLES_REGISTRY);
  return own ?? Object.keys(INTERACTABLES_REGISTRY)[0] ?? null;
}
