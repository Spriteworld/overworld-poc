'use strict';

// ------------------------------------------------------------
// extract_kanto_tiles.js
// Extracts only the tiles used by kanto.json into a compact
// spritesheet plus updated tileset JSON and map JSON.
// ------------------------------------------------------------

const fs   = require('fs');
const path = require('path');

// sharp loaded from global install
const SHARP_PATH = 'C:/Users/xlink/AppData/Roaming/npm/node_modules/sharp';
const sharp = require(SHARP_PATH);

// ---- paths --------------------------------------------------
const ROOT          = 'Y:/linky/spriteworld-claude/character/src';
const MAP_JSON_PATH = path.join(ROOT, 'maps/kanto/kanto.json');
const SRC_IMG_PATH  = path.join(ROOT, 'tileset/gen3_outside.png');
const SRC_TSJ_PATH  = path.join(ROOT, 'tileset/gen3_outside.json');
const OUT_DIR       = path.join(ROOT, 'tileset/maps');
const OUT_IMG_PATH  = path.join(OUT_DIR, 'kanto.png');
const OUT_TSJ_PATH  = path.join(OUT_DIR, 'kanto.json');
const OUT_MAP_PATH  = path.join(OUT_DIR, 'kanto_updated.json');

// ---- constants ----------------------------------------------
const TILE_W  = 32;
const TILE_H  = 32;
const SRC_COLS = 16;
const FLIP_MASK = 0xE0000000;
const GID_MASK  = 0x1FFFFFFF;
const NEW_COLS  = 16;

// ============================================================
// 1. Parse map — collect unique raw tile indices
// ============================================================
console.log('Reading map JSON...');
const mapData = JSON.parse(fs.readFileSync(MAP_JSON_PATH, 'utf8'));

const usedGids = new Set(); // raw GIDs (after masking flip flags), 1-based

for (const layer of mapData.layers) {
  if (layer.type !== 'tilelayer' || !layer.data) continue;
  for (const rawId of layer.data) {
    if (rawId === 0) continue;
    const gid = rawId & GID_MASK;
    usedGids.add(gid);
  }
}

// Sort GIDs so the new sheet is ordered predictably
const sortedGids = Array.from(usedGids).sort((a, b) => a - b);
const uniqueCount = sortedGids.length;
console.log(`Unique tile GIDs used: ${uniqueCount}`);

// Map: old GID  ->  new GID (1-based in the compact sheet)
const oldToNew = new Map();
sortedGids.forEach((gid, i) => {
  oldToNew.set(gid, i + 1); // new firstgid = 1
});

// Tile indices (0-based) in the source sheet
const tileIndices = sortedGids.map(gid => gid - 1); // firstgid = 1 in source

// ============================================================
// 2. Build compact spritesheet with sharp
// ============================================================
const newCols = Math.min(NEW_COLS, uniqueCount);
const newRows = Math.ceil(uniqueCount / newCols);
const newW = newCols * TILE_W;
const newH = newRows * TILE_H;

console.log(`New spritesheet: ${newCols} cols × ${newRows} rows = ${newW}×${newH}px`);
console.log('Extracting tiles from source image...');

async function buildSpritesheet() {
  // We'll composite all tiles onto a blank canvas
  // Build an array of { input, left, top } for sharp composite

  const compositeOps = [];

  for (let i = 0; i < tileIndices.length; i++) {
    const srcIndex = tileIndices[i];
    const srcCol   = srcIndex % SRC_COLS;
    const srcRow   = Math.floor(srcIndex / SRC_COLS);
    const srcX     = srcCol * TILE_W;
    const srcY     = srcRow * TILE_H;

    const dstCol   = i % newCols;
    const dstRow   = Math.floor(i / newCols);
    const dstX     = dstCol * TILE_W;
    const dstY     = dstRow * TILE_H;

    // Extract tile as raw buffer
    const tileBuffer = await sharp(SRC_IMG_PATH)
      .extract({ left: srcX, top: srcY, width: TILE_W, height: TILE_H })
      .toBuffer();

    compositeOps.push({
      input: tileBuffer,
      left:  dstX,
      top:   dstY,
    });
  }

  // Create blank RGBA canvas and composite all tiles
  await sharp({
    create: {
      width:      newW,
      height:     newH,
      channels:   4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(compositeOps)
    .png()
    .toFile(OUT_IMG_PATH);

  console.log(`Written: ${OUT_IMG_PATH}`);
}

// ============================================================
// 3. Build new tileset JSON
// ============================================================
function buildTilesetJson() {
  const srcTsj = JSON.parse(fs.readFileSync(SRC_TSJ_PATH, 'utf8'));

  // Build lookup: old tile id (0-based) -> properties array
  const srcTileProps = new Map();
  if (srcTsj.tiles) {
    for (const t of srcTsj.tiles) {
      srcTileProps.set(t.id, t.properties || []);
    }
  }

  // Build new tiles array with remapped IDs
  const newTiles = [];
  sortedGids.forEach((oldGid, newIdx) => {
    const oldTileId = oldGid - 1; // 0-based in source
    const newTileId = newIdx;     // 0-based in new sheet (firstgid=1 -> id=0 is first)

    const props = srcTileProps.get(oldTileId);
    if (props && props.length > 0) {
      newTiles.push({ id: newTileId, properties: props });
    }
  });

  const newTsj = {
    columns:      newCols,
    image:        'kanto.png',
    imageheight:  newH,
    imagewidth:   newW,
    margin:       0,
    name:         'kanto',
    spacing:      0,
    tilecount:    uniqueCount,
    tiledversion: srcTsj.tiledversion || '1.11.2',
    tileheight:   TILE_H,
    tilewidth:    TILE_W,
    tiles:        newTiles,
    type:         'tileset',
    version:      srcTsj.version || '1.10',
  };

  fs.writeFileSync(OUT_TSJ_PATH, JSON.stringify(newTsj, null, 1));
  console.log(`Written: ${OUT_TSJ_PATH}`);
}

// ============================================================
// 4. Build updated map JSON
// ============================================================
function buildUpdatedMapJson() {
  // Deep clone
  const newMap = JSON.parse(fs.readFileSync(MAP_JSON_PATH, 'utf8'));

  // Update tileset reference
  newMap.tilesets = [{
    firstgid: 1,
    source:   '../../tileset/maps/kanto.json',
  }];

  // Remap tile IDs in all tile layers
  for (const layer of newMap.layers) {
    if (layer.type !== 'tilelayer' || !layer.data) continue;
    layer.data = layer.data.map(rawId => {
      if (rawId === 0) return 0;
      const flipBits = rawId & FLIP_MASK;
      const oldGid   = rawId & GID_MASK;
      const newGid   = oldToNew.get(oldGid);
      if (newGid === undefined) {
        throw new Error(`No mapping found for old GID ${oldGid} (raw: 0x${rawId.toString(16)})`);
      }
      return newGid | flipBits;
    });
  }

  fs.writeFileSync(OUT_MAP_PATH, JSON.stringify(newMap, null, 1));
  console.log(`Written: ${OUT_MAP_PATH}`);
}

// ============================================================
// Main
// ============================================================
(async () => {
  try {
    // Ensure output dir exists
    if (!fs.existsSync(OUT_DIR)) {
      fs.mkdirSync(OUT_DIR, { recursive: true });
    }

    await buildSpritesheet();
    buildTilesetJson();
    buildUpdatedMapJson();

    console.log('\n--- SUMMARY ---');
    console.log(`Unique tiles found:        ${uniqueCount}`);
    console.log(`New spritesheet size:       ${newW} × ${newH} px (${newCols} cols × ${newRows} rows)`);
    console.log(`Output spritesheet:         ${OUT_IMG_PATH}`);
    console.log(`Output tileset JSON:        ${OUT_TSJ_PATH}`);
    console.log(`Output updated map JSON:    ${OUT_MAP_PATH}`);
    console.log('All files written successfully.');
  } catch (err) {
    console.error('ERROR:', err);
    process.exit(1);
  }
})();
