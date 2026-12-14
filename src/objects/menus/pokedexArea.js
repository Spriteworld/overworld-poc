/**
 * The Pokédex's AREA page without drawing it: where a species is found in the wild, from every registered map's
 * encounter tables (src/utilities/encounterTables.js), placed on the world's Town Map (src/utilities/townMap.js).
 *
 * A place is a Town Map zone (a town or route) when the encounter map is one, else the landmark its scene belongs to
 * (a cave's floors are Mt. Moon's), else only a name (from its table: 'POKEMON_TOWER_3F' is POKéMON TOWER). A place
 * with wild Pokémon on more than one floor is listed a floor at a time (MT. MOON 1F, MT. MOON B2F). Each lists how
 * the species is met there, named as the pause screen's WILD POKéMON window names them: GRASS, CAVE, WATER,
 * FISHING (any rod), ROCK SMASH, HEADBUTT (src/utilities/encounterMethods.js).
 */
import { mapEncounterTables } from '@Utilities/encounterTables.js';
import { encounterMethod, byEncounterMethod } from '@Utilities/encounterMethods.js';
import { townMapFor, landmarkFor } from '@Utilities/townMap.js';

const KIND_ORDER = ['zone', 'landmark', 'name'];

/**
 * Which maps each species is met on, and how.
 * @param {Record<string, object>} maps - scene key → Tiled map JSON (MAP_REGISTRY)
 * @returns {Map<string, Map<string, {tables: Set<string>, methods: Map<string, {key: string, label: string}>}>>}
 *   lowercase species → scene key → the tables naming it and how it is met there, by method key
 */
export function encounterIndex(maps) {
  const index = new Map();
  for (const [scene, json] of Object.entries(maps ?? {})) {
    const tables = mapEncounterTables(json);
    if (!tables) continue;
    for (const table of Object.values(tables)) {
      for (const [slot, entries] of Object.entries(table.slots)) {
        const method = encounterMethod(slot);
        for (const e of entries) {
          const species = String(e.species).toLowerCase();
          const scenes = index.get(species) ?? index.set(species, new Map()).get(species);
          const at = scenes.get(scene) ?? scenes.set(scene, { tables: new Set(), methods: new Map() }).get(scene);
          at.tables.add(table.name);
          at.methods.set(method.key, method);
        }
      }
    }
  }
  return index;
}

/** A place's name as the Pokédex prints it: 'Pokemon Mansion' → 'POKéMON MANSION'. */
export function placeLabel(name) {
  return String(name).replace(/_/g, ' ').toUpperCase().replace(/POKEMON/g, 'POKéMON');
}

/** A place's name from an encounter table's ('POKEMON_TOWER_3F' → 'POKEMON TOWER'): the floor dropped. */
function tableLabel(name) {
  return String(name).replace(/_(?:B?\d+F|ROOM\d*)$/i, '');
}

/**
 * A map's floor, from its scene key ('KantoMtMoonBF2' → 'B2F', 'KantoPokemonTowerF3' → '3F') or else its table's
 * name ('CERULEAN_CAVE_B1F'); null for a map that isn't one floor of several.
 */
function floorOf(scene, tables) {
  const byScene = /(B?)F(\d+)$/.exec(scene);
  if (byScene) return `${byScene[1]}${byScene[2]}F`;
  for (const name of tables) {
    const byTable = /_(B?\d+F)$/i.exec(name);
    if (byTable) return byTable[1].toUpperCase();
  }
  return null;
}

/**
 * The place a map belongs to: its Town Map zone, else its landmark, else a name from its table.
 * @returns {{key: string, label: string, kind: string, squares: number[][], line: number[][], townMap: object|null}}
 *   `line` is a route's part of the lines the Town Map draws (none for a town, whose squares are its block)
 */
function placeOf(scene, tables, townMaps) {
  const tm = townMapFor(townMaps, scene);
  const data = tm?.data;
  const zone = data?.zones?.find(z => z.scene === scene) ?? null;
  if (zone) {
    const line = zone.kind === 'town' ? [] : zone.line ?? [];
    return { key: `zone:${zone.name}`, label: zone.label, kind: 'zone', squares: zone.squares ?? [], line, townMap: tm };
  }
  const landmark = data ? landmarkFor(data, scene) : null;
  if (landmark) {
    const all = data.landmarks.filter(lm => lm.name === landmark.name);
    return {
      key: `landmark:${landmark.name}`, label: landmark.label, kind: 'landmark',
      squares: all.map(lm => [lm.x, lm.y]), line: [], townMap: tm,
    };
  }
  const label = tableLabel([...tables][0] ?? scene);
  return { key: `name:${placeLabel(label)}`, label, kind: 'name', squares: [], line: [], townMap: null };
}

/**
 * Where a scene is on the Town Map, for what isn't a species' area (the quest log's giver and receiver): its zone,
 * else its landmark, else only its name, made from the scene key ('KantoSafariWarden' → 'KANTO SAFARI WARDEN').
 * @param {string} scene
 * @param {{data: object}[]} townMaps - registered Town Maps (TOWN_MAPS)
 * @returns {{key: string, label: string, kind: 'zone'|'landmark'|'name', squares: number[][], line: number[][],
 *   townMap: object|null}} label as the Pokédex prints it
 */
export function placeOfScene(scene, townMaps) {
  const words = String(scene ?? '').replace(/([a-z])([A-Z0-9])/g, '$1 $2');
  const { label, ...place } = placeOf(scene, [words], townMaps);
  return { ...place, label: placeLabel(label) };
}

/** Per index: the places with wild Pokémon on more than one floor (keys as placeOf gives them). */
const _manyFloors = new WeakMap();

function placesWithFloors(index, townMaps) {
  let many = _manyFloors.get(index);
  if (many) return many;
  const floors = new Map();
  const done = new Set();
  for (const scenes of index.values()) {
    for (const [scene, { tables }] of scenes) {
      if (done.has(scene)) continue;
      done.add(scene);
      const floor = floorOf(scene, tables);
      if (!floor) continue;
      const { key } = placeOf(scene, tables, townMaps);
      (floors.get(key) ?? floors.set(key, new Set()).get(key)).add(floor);
    }
  }
  many = new Set([...floors].filter(([, f]) => f.size > 1).map(([key]) => key));
  _manyFloors.set(index, many);
  return many;
}

/**
 * Where a species is met in the wild, one row per place (per floor, where the place has wild Pokémon on more than
 * one).
 * @param {Map} index - `encounterIndex(maps)`
 * @param {string} species - species key ('pidgey'; case is ignored)
 * @param {{data: object}[]} townMaps - registered Town Maps (TOWN_MAPS)
 * @returns {{label: string, floor: string|null, name: string, methods: string[], kind: string, squares: number[][],
 *   line: number[][], townMap: object|null}[]} towns and routes (kind 'zone'), then landmarks ('landmark'), then places the Town Map
 *   doesn't draw ('name'), each by name (ROUTE 2 before ROUTE 10) then floor (1F, 2F, B1F); `name` is 'ROUTE 21' or
 *   'MT. MOON B2F', `methods` how the species is met there (['WATER', 'FISHING']), `squares` are [x, y] on `townMap`
 *   (a floor's are its place's) and `line` a route's drawn line, segments [x0, y0, x1, y1] between square centres
 */
export function speciesAreas(index, species, townMaps) {
  const scenes = index?.get(String(species ?? '').toLowerCase());
  if (!scenes) return [];
  const many = placesWithFloors(index, townMaps);
  const places = new Map();
  for (const [scene, { tables, methods }] of scenes) {
    const { key, ...place } = placeOf(scene, tables, townMaps);
    const floor = many.has(key) ? floorOf(scene, tables) : null;
    const at = floor ? `${key}:${floor}` : key;
    const have = places.get(at);
    if (have) methods.forEach((m, k) => have.methods.set(k, m));
    else places.set(at, { ...place, floor, methods: new Map(methods) });
  }
  return [...places.values()]
    .map(p => ({ ...p, label: placeLabel(p.label), name: placeLabel(p.label) + (p.floor ? ` ${p.floor}` : '') }))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
      || a.name.localeCompare(b.name, 'en', { numeric: true }))
    .map(({ label, floor, name, methods, kind, squares, line, townMap }) => ({
      label, floor, name, methods: [...methods.values()].sort(byEncounterMethod).map(m => m.label), kind, squares, line, townMap,
    }));
}

/**
 * Cells a square is cut into for the marks. A route's line is marked 3/4 of a square wide, the road (half a square)
 * and half its outline; a landmark a square and a half.
 */
const MARK_RES = 8;
const LINE_HALF = 3;
const LANDMARK_PAD = 2;

/**
 * What the AREA page marks for some places, as rectangles that never overlap (so a see-through fill is one even
 * shade): a route's drawn line, a town's block, a landmark's square and a quarter more each side, kept inside
 * `bounds`. A route without a line marks its squares.
 * @param {{kind: string, squares: number[][], line?: number[][]}[]} places - from speciesAreas, on one Town Map
 * @param {{x: number, y: number, width: number, height: number}} bounds - in squares (townMapBounds)
 * @returns {{x: number, y: number, w: number, h: number}[]} in squares
 */
export function areaMarks(places, bounds) {
  const r = MARK_RES;
  const cols = bounds.width * r;
  const rows = bounds.height * r;
  const on = new Uint8Array(cols * rows);
  const fill = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y < Math.min(rows, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(cols, x1); x++) on[y * cols + x] = 1;
    }
  };
  // A square's left (top) edge, in cells from the bounds' corner.
  const cx = x => (x - bounds.x) * r;
  const cy = y => (y - bounds.y) * r;
  const half = LINE_HALF;
  for (const p of places) {
    if (p.kind === 'landmark') {
      for (const [x, y] of p.squares) {
        fill(cx(x) - LANDMARK_PAD, cy(y) - LANDMARK_PAD, cx(x) + r + LANDMARK_PAD, cy(y) + r + LANDMARK_PAD);
      }
    } else if (p.line?.length) {
      for (const [x0, y0, x1, y1] of p.line) {
        // A segment's end at a square's centre runs on by half the mark's width, so lines meet in a full corner;
        // an end on a border (where the line runs on into the next zone) stops there.
        const run = (a, b, at) => {
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          return [at(lo) + r / 2 - (Number.isInteger(lo) ? half : 0), at(hi) + r / 2 + (Number.isInteger(hi) ? half : 0)];
        };
        const across = (v, at) => [at(v) + r / 2 - half, at(v) + r / 2 + half];
        const [ax, bx] = x0 === x1 ? across(x0, cx) : run(x0, x1, cx);
        const [ay, by] = y0 === y1 ? across(y0, cy) : run(y0, y1, cy);
        fill(ax, ay, bx, by);
      }
    } else {
      for (const [x, y] of p.squares) fill(cx(x), cy(y), cx(x) + r, cy(y) + r);
    }
  }
  // Each row's runs, a run joining the one above when it spans the same cells.
  const rects = [];
  let open = new Map();
  for (let y = 0; y <= rows; y++) {
    const next = new Map();
    for (let x = 0; y < rows && x < cols;) {
      if (!on[y * cols + x]) { x++; continue; }
      const x0 = x;
      while (x < cols && on[y * cols + x]) x++;
      const key = `${x0},${x}`;
      const above = open.get(key);
      if (above) { above.h++; next.set(key, above); open.delete(key); } else next.set(key, { x: x0, y, w: x - x0, h: 1 });
    }
    rects.push(...open.values());
    open = next;
  }
  return rects
    .map(({ x, y, w, h }) => ({ x: bounds.x + x / r, y: bounds.y + y / r, w: w / r, h: h / r }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * The part of a Town Map worth drawing: the squares its zones and landmarks cover, plus `pad` squares around.
 * @param {object} data - the Town Map JSON
 * @param {number} [pad=1]
 * @returns {{x: number, y: number, width: number, height: number}} in squares
 */
export function townMapBounds(data, pad = 1) {
  const xs = [];
  const ys = [];
  for (const z of data?.zones ?? []) for (const [x, y] of z.squares ?? []) { xs.push(x); ys.push(y); }
  for (const lm of data?.landmarks ?? []) { xs.push(lm.x); ys.push(lm.y); }
  const [gw, gh] = data?.grid ?? [0, 0];
  if (!xs.length) return { x: 0, y: 0, width: gw, height: gh };
  const x0 = Math.max(0, Math.min(...xs) - pad);
  const y0 = Math.max(0, Math.min(...ys) - pad);
  const x1 = Math.min(gw, Math.max(...xs) + 1 + pad);
  const y1 = Math.min(gh, Math.max(...ys) + 1 + pad);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
