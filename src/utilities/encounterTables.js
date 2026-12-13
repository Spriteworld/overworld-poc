/**
 * Wild encounter tables as maps declare them, without Phaser: the encounter plugins
 * (src/objects/interactables/encounter.js, overworld_encounter.js) read them from a loaded tilemap, and the
 * Pokédex's AREA page from every registered map's JSON.
 *
 * A map declares its tables in the `map-settings` map property, and an outdoor map that merges several (KantoWorld)
 * on each `location` object of its `maps` layer: `encounter-table` is a list of `encounterTable` classes, each a
 * `name` and slots (`grass`, `cave`, `surf`, `old-rod`, `good-rod`, `super-rod`, `rock-smash`, `headbutt`) listing
 * `encounter-pokemon` entries `{ species, rarity, level-range-min, level-range-max }`.
 */

/** A Tiled property's value from a `[{ name, value }]` list (a map's or an object's `properties`). */
function propertyValue(props, name) {
  return Array.isArray(props) ? props.find(p => p?.name === name)?.value : undefined;
}

/**
 * Normalises raw `encounter-table` values into a `{ [tableName]: { name, slots: { grass, surf, … } } }` map.
 * Tables of the same name merge; entries without a species and empty slots are dropped.
 *
 * @param {Array|null} raw - fragments, each a list of `encounterTable` class wrappers
 *   `[{ propertytype, type, value: { name, grass[], surf[], … } }]` (or the bare `value`s), one per `map-settings`
 *   that declared `encounter-table`
 * @returns {Record<string, { name: string, slots: Record<string, object[]> }>|null} null when there is no table
 */
export function parseEncounterTables(raw) {
  if (raw == null) return null;
  const fragments = Array.isArray(raw) ? raw : [raw];
  const result = {};

  const unwrapEntries = (list) =>
    list.map(e => e?.value ?? e).filter(e => e?.species);

  for (const fragment of fragments) {
    if (!Array.isArray(fragment)) continue;
    for (const item of fragment) {
      const entry = item?.value ?? item;
      if (!entry || typeof entry !== 'object') continue;
      const name = entry.name;
      if (!name) continue;
      const table = result[name] ?? (result[name] = { name, slots: {} });
      for (const [slot, list] of Object.entries(entry)) {
        if (slot === 'name' || !Array.isArray(list) || list.length === 0) continue;
        const entries = unwrapEntries(list);
        if (entries.length > 0) table.slots[slot] = entries;
      }
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * Every encounter table a Tiled map JSON declares: its own `map-settings`, then its `location` objects'.
 * @param {object} mapJson - a map as Tiled saves it (`properties`, `layers`)
 * @returns {Record<string, { name: string, slots: Record<string, object[]> }>|null}
 */
export function mapEncounterTables(mapJson) {
  const fragments = [];
  const own = propertyValue(mapJson?.properties, 'map-settings')?.['encounter-table'];
  if (own) fragments.push(own);
  for (const layer of mapJson?.layers ?? []) {
    if (layer?.name !== 'maps' || !Array.isArray(layer.objects)) continue;
    for (const obj of layer.objects) {
      if ((obj?.type ?? obj?.class) !== 'location') continue;
      const table = propertyValue(obj.properties, 'map-settings')?.['encounter-table'];
      if (table) fragments.push(table);
    }
  }
  return parseEncounterTables(fragments);
}
