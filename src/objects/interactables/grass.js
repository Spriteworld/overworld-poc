import Phaser from 'phaser';
import { Tile } from '@Objects';
import store from '../../store/index.js';

const ANIM_KEY    = 'grass-rustle';
const TEXTURE_KEY = 'animated_grass';
const FRAME_COUNT = 8;
const FRAME_RATE  = 10; // 100 ms per frame

/** Ray-casting point-in-polygon test (pixel space). */
function pointInPolygon(px, py, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;
    if (((yi > py) !== (yj > py)) &&
        (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * The depth of the tile layer a character walks on: the map layer GridEngine takes the char layer from
 * (`ge_charLayer`). Characters there draw at this depth plus a fraction, so a sprite at it covers the layer's grass
 * and stays under them. Falls back to the lowest char layer, then 0.
 */
export function charLayerDepth(scene, charLayer) {
  const layers = scene.config?.tilemap?.layers ?? [];
  const named = (l) => (l.properties ?? []).find(p => p.name === 'ge_charLayer')?.value;
  const layer = layers.find(l => named(l) === charLayer) ?? layers.find(l => named(l) != null);
  return (layer && scene.tilemaps?.[layer.name]?.depth) ?? 0;
}

export default class {
  constructor(scene) {
    this.scene      = scene;
    this.grassTiles = [];
  }

  init() {
    const zones = this.scene.findInteractions('encounters');
    if (zones.length === 0) return;

    zones.forEach(obj => {
      // Only grass zones rustle. Surf / fishing / cave zones share the
      // `encounters` type; a missing section means grass (as in encounter.js).
      const section = this.scene.getPropertyFromTile?.(obj, 'section') || 'grass';
      if (section !== 'grass') return;

      if (typeof obj.polygon !== 'undefined') {
        // Polygon — test tile centres against the shape boundary.
        const abs = obj.polygon.map(pt => ({ x: obj.x + pt.x, y: obj.y + pt.y }));
        const minTx = Math.floor(Math.min(...abs.map(p => p.x)) / Tile.WIDTH);
        const maxTx = Math.floor(Math.max(...abs.map(p => p.x)) / Tile.WIDTH);
        const minTy = Math.floor(Math.min(...abs.map(p => p.y)) / Tile.HEIGHT);
        const maxTy = Math.floor(Math.max(...abs.map(p => p.y)) / Tile.HEIGHT);
        for (let tx = minTx; tx <= maxTx; tx++) {
          for (let ty = minTy; ty <= maxTy; ty++) {
            const cx = tx * Tile.WIDTH  + Tile.WIDTH  / 2;
            const cy = ty * Tile.HEIGHT + Tile.HEIGHT / 2;
            if (pointInPolygon(cx, cy, abs)) {
              this.grassTiles.push({ x: tx, y: ty });
            }
          }
        }
        return;
      }

      // Rectangle
      const cols = Math.floor(obj.width  / Tile.WIDTH);
      const rows = Math.floor(obj.height / Tile.HEIGHT);
      for (let dx = 0; dx < cols; dx++) {
        for (let dy = 0; dy < rows; dy++) {
          this.grassTiles.push({
            x: (obj.x / Tile.WIDTH)  + dx,
            y: (obj.y / Tile.HEIGHT) + dy,
          });
        }
      }
    });

    if (this.grassTiles.length === 0) return;

    if (!this.scene.anims.exists(ANIM_KEY)) {
      this.scene.anims.create({
        key:       ANIM_KEY,
        frames:    this.scene.anims.generateFrameNumbers(TEXTURE_KEY, { start: 0, end: FRAME_COUNT - 1 }),
        frameRate: FRAME_RATE,
        repeat:    0,
      });
    }
  }

  update() {}

  event() {
    if (this.grassTiles.length === 0) return;

    this._sub = this.scene.gridEngine.positionChangeStarted().subscribe(({ charId, enterTile }) => {
      if (charId !== 'player') return;

      const isGrass = this.grassTiles.some(t => t.x === enterTile.x && t.y === enterTile.y);
      if (!isGrass) return;
      // A grass zone drawn over a shoreline still never rustles on water.
      if (store.state.game.onSurf || this.scene.isWaterTile?.(enterTile.x, enterTile.y)) return;

      const sprite = this.scene.add.sprite(
        enterTile.x * Tile.WIDTH,
        enterTile.y * Tile.HEIGHT,
        TEXTURE_KEY,
        0,
      );
      // Over the grass the player walks through, under the player (the map's layers set the depth: it moves when a
      // layer is added under the walking one).
      sprite.setOrigin(0).setDepth(charLayerDepth(this.scene, this.scene.gridEngine.getCharLayer?.('player')));
      sprite.play(ANIM_KEY);
      sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => sprite.destroy());
    });
  }

  destroy() {
    this._sub?.unsubscribe();
  }
}
