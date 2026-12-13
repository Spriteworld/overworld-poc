/**
 * Town Map lookups: which world's map a scene belongs to, where the player is on it, and what each square is
 * called. The maps come from worlds/_mapbuild/townmap.py (worlds/<world>/townmap/<name>.json), registered with
 * `registerWorld({ townMap })`. No Phaser here: the scene (src/scenes/misc/TownMap.js) draws what these return.
 *
 * Map geometry (the JSON):
 * - `grid`: [width, height] in squares; `squareSize` image px per square.
 * - `origin`, `tilesPerSquare`: master cell (x, y) lies in square floor((x - origin) / tilesPerSquare).
 * - `zones[]`: `{name, label, kind, scene, cell: [x, y, w, h], squares}`. `cell` is the zone's box in master cells;
 *   `squares` are where the map draws it (towns are moved to line up, so a zone's own squares win over the maths).
 * - `landmarks[]`: `{name, label, x, y, scene}`, one per entrance of a cave, forest or building worth a marker.
 * - `points[]`: `{x, y, name, poi?}`, the name of every square the map draws.
 * - `scenePrefix`: what the world puts before a zone name to make its scene key ('Kanto').
 */

/**
 * The Town Map a scene belongs to: the one whose scene prefix starts the key (the longest, if several do).
 * @param {{data: object}[]} townMaps
 * @param {string} sceneKey
 * @returns {{data: object, image: string}|null}
 */
export function townMapFor(townMaps, sceneKey) {
  if (!sceneKey) return null;
  let best = null;
  for (const tm of townMaps ?? []) {
    const prefix = tm?.data?.scenePrefix ?? '';
    const owns = tm.data.zones?.some(z => z.scene === sceneKey) || (prefix && sceneKey.startsWith(prefix));
    if (owns && (!best || prefix.length > (best.data.scenePrefix ?? '').length)) best = tm;
  }
  return best;
}

/** The square a master cell lies in (not clamped to the grid). */
export function squareOfCell(data, x, y) {
  const tps = data.tilesPerSquare;
  return { x: Math.floor((x - data.origin[0]) / tps), y: Math.floor((y - data.origin[1]) / tps) };
}

function containsCell(zone, x, y) {
  const c = zone.cell;
  return !!c && x >= c[0] && y >= c[1] && x < c[0] + c[2] && y < c[1] + c[3];
}

/** The zone whose box holds a master cell; the smallest when boxes overlap. */
export function zoneAtCell(data, x, y) {
  let best = null;
  for (const z of data.zones ?? []) {
    if (!containsCell(z, x, y)) continue;
    if (!best || z.cell[2] * z.cell[3] < best.cell[2] * best.cell[3]) best = z;
  }
  return best;
}

function nearest(list, at) {
  let best = null;
  let bestD = Infinity;
  for (const s of list) {
    const sx = Array.isArray(s) ? s[0] : s.x;
    const sy = Array.isArray(s) ? s[1] : s.y;
    const d = (sx - at.x) ** 2 + (sy - at.y) ** 2;
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

function clampSquare(data, sq) {
  return {
    x: Math.max(0, Math.min(data.grid[0] - 1, sq.x)),
    y: Math.max(0, Math.min(data.grid[1] - 1, sq.y)),
  };
}

/**
 * Where a tile of an outdoor map is on the Town Map.
 * @param {object} data the Town Map JSON
 * @param {{map: string, x: number, y: number}} at a scene key and a tile on it
 * @param {(map: string, x: number, y: number) => ({x: number, y: number}|null)} [masterTileOf] the master cell
 *   under a tile of a scene that is not one zone (Kanto's merged KantoWorld)
 * @returns {{x: number, y: number, label: string, zone: object|null}|null} null when the map isn't on it
 */
export function locateOutdoor(data, at, masterTileOf) {
  if (!at?.map) return null;
  let zone = data.zones.find(z => z.scene === at.map) ?? null;
  let cell = null;
  if (zone?.cell) cell = { x: zone.cell[0] + at.x, y: zone.cell[1] + at.y };
  else if (!zone) {
    cell = masterTileOf?.(at.map, at.x, at.y) ?? null;
    if (cell) zone = zoneAtCell(data, cell.x, cell.y);
  }
  if (!cell && !zone) return null;

  const raw = cell ? squareOfCell(data, cell.x, cell.y) : null;
  let sq;
  if (zone?.squares?.length) {
    const s = raw ? nearest(zone.squares, raw) : zone.squares[Math.floor(zone.squares.length / 2)];
    sq = { x: s[0], y: s[1] };
  } else {
    sq = clampSquare(data, raw);
  }
  return { ...sq, label: zone?.label ?? labelAt(data, sq.x, sq.y).name, zone };
}

/**
 * The landmark a scene is part of: a cave's floors, the S.S. Anne's rooms. Matched by the entrance scene, then by
 * the landmark's name after the world's scene prefix. Of a landmark with several entrances (Diglett's Cave), the
 * one nearest `near`.
 * @param {object} data the Town Map JSON
 * @param {string} sceneKey
 * @param {{x: number, y: number}} [near] a square
 * @returns {object|null} the landmark
 */
export function landmarkFor(data, sceneKey, near) {
  if (!sceneKey) return null;
  const prefix = data.scenePrefix ?? '';
  let hits = (data.landmarks ?? []).filter(lm => lm.scene === sceneKey);
  if (!hits.length) {
    let longest = 0;
    for (const lm of data.landmarks ?? []) {
      const key = prefix + lm.name;
      if (!sceneKey.startsWith(key)) continue;
      if (key.length > longest) { longest = key.length; hits = []; }
      if (key.length === longest) hits.push(lm);
    }
  }
  if (hits.length <= 1 || !near) return hits[0] ?? null;
  const names = new Set(hits.map(lm => lm.name));
  const all = data.landmarks.filter(lm => names.has(lm.name));
  return nearest(all, near);
}

/**
 * Where the player is on the Town Map.
 * - On an outdoor map: their own tile.
 * - In a cave or another landmark: its marker (the entrance nearest where they were last outdoors).
 * - In a building: where they were last outdoors.
 * @param {object} data the Town Map JSON
 * @param {{map: string, x: number, y: number}} current the scene and tile the player is on
 * @param {{map: string, x: number, y: number}|null} lastOutdoor the store's lastOutdoorLocation
 * @param {(map: string, x: number, y: number) => ({x: number, y: number}|null)} [masterTileOf]
 * @returns {{x: number, y: number, label: string, zone: object|null, landmark?: object}|null}
 */
export function locatePlayer(data, current, lastOutdoor, masterTileOf) {
  const here = locateOutdoor(data, current, masterTileOf);
  if (here) return here;
  const outside = lastOutdoor ? locateOutdoor(data, lastOutdoor, masterTileOf) : null;
  const landmark = landmarkFor(data, current?.map, outside);
  if (landmark) return { x: landmark.x, y: landmark.y, label: landmark.label, zone: null, landmark };
  return outside;
}

/**
 * The name of a square: `{name, poi}` from the map's points ('' where the map draws nothing).
 * @param {object} data the Town Map JSON
 * @param {number} x
 * @param {number} y
 * @returns {{name: string, poi: string}}
 */
export function labelAt(data, x, y) {
  const p = (data.points ?? []).find(pt => pt.x === x && pt.y === y);
  return { name: p?.name ?? '', poi: p?.poi ?? '' };
}
