import Phaser from 'phaser';

/**
 * Build a tile-resolution mask texture: one pixel per map tile, white where
 * `eachTile` marks a tile, transparent elsewhere.
 *
 * Shaders sample these masks with `worldPx / uMapSize` (map size in world
 * pixels), a 0..1 UV that lands on the same texel whatever the texture's
 * resolution. One pixel per tile is enough because every mask is decided per
 * tile, and it keeps the texture tiny on big maps: the stitched Kanto
 * overworld is 437×417 instead of 13984×13344, which no GPU could allocate
 * comfortably. Nearest filtering keeps tile edges hard.
 *
 * @param {Phaser.Scene} scene
 * @param {string} key - texture key to save the mask under (replaces any old one)
 * @param {Phaser.Tilemaps.Tilemap} tilemap - the map the mask covers
 * @param {(mark: (tileX: number, tileY: number) => void) => void} eachTile -
 *   calls `mark` for every tile that should be white
 * @returns {Phaser.GameObjects.RenderTexture|null} the (hidden) render texture,
 *   or null when no tile was marked
 */
export function buildTileMask(scene, key, tilemap, eachTile) {
  const gfx = scene.make.graphics({ add: false });
  gfx.fillStyle(0xffffff, 1);
  let count = 0;
  eachTile((tx, ty) => {
    gfx.fillRect(tx, ty, 1, 1);
    count++;
  });
  if (count === 0) {
    gfx.destroy();
    return null;
  }

  // A prior visit to this scene may have left the key behind (destroy()
  // skips texture removal during scene shutdown).
  if (scene.textures.exists(key)) scene.textures.remove(key);

  const rt = scene.add.renderTexture(0, 0, tilemap.width, tilemap.height);
  rt.setOrigin(0, 0);
  rt.setVisible(false);
  rt.draw(gfx, 0, 0);
  rt.saveTexture(key);
  rt.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
  gfx.destroy();
  return rt;
}
