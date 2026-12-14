/**
 * The pause screen's "WILD POKéMON" window, without drawing it: every species the wild encounter tables of where the
 * player stands can give, grouped by how it is met (GRASS, WATER, FISHING …), with whether the Pokédex has seen and
 * caught it.
 *
 * The tables are the `location` object's under the player, when the map has one with its own tables (a merged
 * outdoor map), else every table the map declares in its own `map-settings`: the tables the encounter plugin
 * (interactables/encounter.js) rolls on there.
 */
import { parseEncounterTables } from '@Utilities/encounterTables.js';
import { encounterMethod, byEncounterMethod } from '@Utilities/encounterMethods.js';

function prop(props, name) {
  return Array.isArray(props) ? props.find(p => p?.name === name)?.value : undefined;
}

/** The encounter-table fragments that apply at a tile: its location object's, else the map's own. */
function tablesAt(mapJson, tile) {
  if (tile) {
    const tw = mapJson?.tilewidth ?? 32;
    const th = mapJson?.tileheight ?? 32;
    const px = tile.x * tw + tw / 2;
    const py = tile.y * th + th / 2;
    for (const layer of mapJson?.layers ?? []) {
      if (layer?.name !== 'maps' || !Array.isArray(layer.objects)) continue;
      for (const o of layer.objects) {
        if ((o?.type ?? o?.class) !== 'location') continue;
        if (px < o.x || py < o.y || px >= o.x + o.width || py >= o.y + o.height) continue;
        const table = prop(o.properties, 'map-settings')?.['encounter-table'];
        if (table) return parseEncounterTables([table]);
      }
    }
  }
  const own = prop(mapJson?.properties, 'map-settings')?.['encounter-table'];
  return own ? parseEncounterTables([own]) : null;
}

/**
 * @param {object|null} mapJson - the current map's Tiled JSON (MAP_REGISTRY[sceneKey])
 * @param {{x: number, y: number}|null} tile - the player's tile, for a `location` object's tables
 * @param {Record<number, {seen?: boolean, caught?: boolean}>} pokedex - the store's Pokédex records by national id
 * @param {(species: string) => number|null} speciesId - a table's species name → national id (null: not in the world)
 * @returns {{key: string, label: string, cells: {species: string, id: number|null, seen: boolean, caught: boolean}[]}[]}
 *   the groups with any species, in ENCOUNTER_METHODS order (src/utilities/encounterMethods.js; others after); a group's species in the order the tables
 *   first name them. A species met more than one way is in each of its groups.
 */
export function routeEncounters(mapJson, tile, pokedex, speciesId) {
  const tables = tablesAt(mapJson, tile);
  const groups = new Map(); // group key → { key, label, species: Set }
  for (const table of Object.values(tables ?? {})) {
    for (const [slot, entries] of Object.entries(table.slots)) {
      if (!entries?.length) continue;
      const { key, label } = encounterMethod(slot);
      const group = groups.get(key) ?? groups.set(key, { key, label, species: new Set() }).get(key);
      for (const e of entries) group.species.add(String(e.species).toLowerCase());
    }
  }
  return [...groups.values()]
    .sort(byEncounterMethod)
    .map(({ key, label, species }) => ({
      key, label,
      cells: [...species].map((name) => {
        const id = speciesId(name) ?? null;
        const record = id != null ? pokedex?.[id] : null;
        return { species: name, id, seen: !!record?.seen, caught: !!record?.caught };
      }),
    }));
}
