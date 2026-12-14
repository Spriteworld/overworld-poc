import Phaser from 'phaser';
import { townMapBounds } from './pokedexArea.js';

/**
 * A Town Map drawn into a menu screen (the Pokédex's AREA page, the quest log's detail): cropped to the part with
 * places on it (`townMapBounds`), as big as fits in `area`, on a frame of `frameColor`. The image is the world's
 * own import, loaded the first time it is shown, as the Town Map scene loads it.
 * @param {Phaser.Scene} scene
 * @param {(obj: object) => object} add - puts a display object in the screen's container
 * @param {() => boolean} live - whether the screen that drew it is still on show (the image may load later)
 * @param {{data: object, image?: string}} tm - a registered Town Map
 * @param {{x: number, y: number, width: number, height: number}} area - logical px
 * @param {{frameColor: number, centreX?: boolean}} opts - centreX: centred across `area` (else at its left)
 * @returns {{b: object, s: number, x: number, y: number, width: number, height: number}} where it went: `b` the
 *   bounds in squares, `s` logical px per square, so square (sx, sy) is at (x + (sx - b.x) * s, y + (sy - b.y) * s)
 */
export function drawTownMap(scene, add, live, tm, area, { frameColor, centreX = false }) {
  const data = tm.data;
  const b = townMapBounds(data);
  const s = Math.min(area.height / b.height, area.width / b.width);
  const width = b.width * s;
  const height = b.height * s;
  // Whole pixels: with roundPixels Phaser floors an image's position before its container's scale, which would
  // draw the map up to a scaled pixel off the marks laid over it.
  const x = Math.round(area.x + (centreX ? (area.width - width) / 2 : 0));
  const y = Math.round(area.y + (area.height - height) / 2);
  add(new Phaser.GameObjects.Graphics(scene)).fillStyle(frameColor, 1).fillRect(x - 1, y - 1, width + 2, height + 2);
  const key = `townmap-${(data.region ?? 'region').toLowerCase()}`;
  const sq = data.squareSize ?? 16;
  const img = add(new Phaser.GameObjects.Image(scene, x, y, '__DEFAULT').setOrigin(0).setVisible(false));
  const show = () => {
    if (!img.scene || !live() || !scene.textures.exists(key)) return;
    // A frame of just the bounds, drawn at (x, y): a crop of the whole image would need it placed at a fraction.
    const frame = `area-${b.x},${b.y},${b.width},${b.height}`;
    const texture = scene.textures.get(key);
    if (!texture.has(frame)) texture.add(frame, 0, b.x * sq, b.y * sq, b.width * sq, b.height * sq);
    img.setTexture(key, frame).setScale(s / sq).setVisible(true);
  };
  if (scene.textures.exists(key)) show();
  else if (tm.image && scene.load) {
    scene.load.once(`filecomplete-image-${key}`, show);
    scene.load.image(key, tm.image);
    if (!scene.load.isLoading?.()) scene.load.start();
  }
  return { b, s, x, y, width, height };
}
