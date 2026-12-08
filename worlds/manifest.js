const WORLD_MANIFEST = {
  kanto:     () => import('@Worlds/kanto/index.js'),
};

// Scenes outside every world whose maps still need a world loaded: the
// test maps in src/maps/random/ are compiled against kanto's tilesets by
// kanto's `extras` map-build stage (see docs/map_building.md).
const SCENE_WORLDS = {
  Test: 'kanto', Skyland: 'kanto', Base: 'kanto', Forest: 'kanto',
  DarknessTest: 'kanto', TurffieldGym: 'kanto', SpriteViewer: 'kanto',
  WaterFxCompare: 'kanto', WeatherMap: 'kanto', VermillionGym: 'kanto',
};

export function worldFromSceneKey(sceneKey) {
  if (!sceneKey) return null;
  if (sceneKey in SCENE_WORLDS) return SCENE_WORLDS[sceneKey];
  const lower = sceneKey.toLowerCase();
  for (const id of Object.keys(WORLD_MANIFEST)) {
    if (lower.startsWith(id)) return id;
  }
  return null;
}

const _loaded = new Set();

export async function loadWorld(worldId) {
  if (_loaded.has(worldId)) return;
  const loader = WORLD_MANIFEST[worldId];
  if (!loader) throw new Error(`Unknown world: ${worldId}`);
  await loader();
  _loaded.add(worldId);
}

export function resolveWorldAtBoot() {
  const loadMap = import.meta.env.VITE_LOAD_MAP || '';
  if (loadMap) {
    const world = worldFromSceneKey(loadMap);
    if (world) return world;
  }

  const loadSlotRaw = import.meta.env.VITE_LOAD_SLOT;
  if (loadSlotRaw) {
    const slot = parseInt(loadSlotRaw, 10);
    if (Number.isFinite(slot) && slot >= 1 && slot <= 3) {
      const raw = localStorage.getItem(`sw_game_slot${slot}`);
      if (raw) {
        try {
          const saved = JSON.parse(raw);
          const world = worldFromSceneKey(saved.currentMap)
                     ?? worldFromSceneKey(saved.gameDef?.startScene);
          if (world) return world;
        } catch { /* fall through */ }
      }
    }
  }

  return null;
}
