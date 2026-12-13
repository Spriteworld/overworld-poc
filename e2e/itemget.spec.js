import {
  test, expect, launch, findObjects, standFacing, press, storeState, waitForEvent, closeText,
} from './fixtures.js';

// Getting an item (src/utilities/itemGet.js): the fanfare (a key item's own), and a box in the middle of the screen with the item's icon,
// name and quantity that pops up, shakes and shrinks away. A script's give_item waits for it; a Poké Ball found on the map shows it
// over its message.

/** The item-get box on OverworldUI, or null. Plain values only. */
const itemBox = page => page.evaluate(() => {
  const ui = window.__sw.game.scene.getScene('OverworldUI');
  const c = ui._itemGet?.container;
  if (!c?.scene) return null;
  const icon = c.list.find(o => o.type === 'Image');
  // The label inside the box: both ends within the window's sides.
  const win = c.list.find(o => o.windowWidth != null);
  const label = ui._itemGet.label;
  return {
    x: c.x, y: c.y, scale: c.scale, angle: c.angle,
    icon: icon?.visible ? icon.texture.key : null,
    label: label.text,
    labelInside: label.x > win.x && label.x + label.displayWidth < win.x + win.windowWidth,
    screen: { width: ui.scale.width, height: ui.scale.height },
  };
});

/** Whether a fanfare is sounding (or has, while it still plays): `item_get`, or a key item's `key_item_get`. */
const fanfare = (page, key = 'item_get') => page.evaluate(k =>
  window.__sw.game.scene.getScene('OverworldUI').sound.sounds.some(s => s.key === k), key);

test('give_item plays the fanfare and shows the item in a shaking box; the script waits for it', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown');
  // Every frame the box is up, recorded in the page (it's only up for ITEM_GET_MS): where it is, its angle and
  // icon, and whether the script has gone on yet.
  await page.evaluate(async () => {
    const { default: ScriptRunner } = await import('/src/scriptrunner/index.js');
    const g = window.__sw.game;
    const ui = g.scene.getScene('OverworldUI');
    const frames = window.__swItemFrames = [];
    ui.events.on('update', () => {
      const c = ui._itemGet?.container;
      if (!c?.scene) return;
      const icon = c.list.find(o => o.type === 'Image');
      frames.push({
        x: c.x, y: c.y, angle: c.angle, scale: c.scale, icon: icon?.visible ? icon.texture.key : null,
        screen: { width: ui.scale.width, height: ui.scale.height },
        bagged: window.__sw.store.state.bag.medicine.some(e => e.id === 'potion' && e.quantity === 2),
        after: !!window.__sw.store.state.game.gameFlags.e2e_after_item_get,
      });
    });
    const s = g.scene.getScene(g.registry.get('map'));
    new ScriptRunner(s, [
      { cmd: 'give_item', item: { item: 'potion' }, qty: 2 },
      { cmd: 'set_flag', key: 'e2e_after_item_get', value: true },
    ]).run();
  });

  await expect.poll(() => itemBox(page)).not.toBeNull();
  expect(await fanfare(page)).toBe(true);
  // The item's name and how many, inside the box.
  expect(await itemBox(page)).toEqual(expect.objectContaining({ label: 'POTION ×2', labelInside: true }));
  await page.screenshot({ path: 'test-results/itemget.png' });

  // Then it goes, and the script goes on. (Phaser caps a frame's delta, so at headless Pallet Town's ~13 fps the box's
  // 2.1 s takes about 8 s.)
  await expect.poll(() => itemBox(page), { timeout: 20_000 }).toBeNull();
  await expect.poll(async () => (await storeState(page)).flags.e2e_after_item_get).toBe(true);

  const frames = await page.evaluate(() => window.__swItemFrames);
  expect(frames.length).toBeGreaterThan(10);
  // In the middle of the screen, with the potion's icon.
  expect(frames.every(f => f.x === Math.round(f.screen.width / 2))).toBe(true);
  expect(frames.some(f => f.icon === 'item-icon-potion')).toBe(true);
  // Pops up from nothing, shakes both ways, and shrinks away.
  const scales = frames.map(f => f.scale);
  expect(scales[0]).toBeLessThan(Math.max(...scales));
  expect(Math.min(...frames.map(f => f.angle))).toBeLessThan(-3);
  expect(Math.max(...frames.map(f => f.angle))).toBeGreaterThan(3);
  expect(scales.at(-1)).toBeLessThan(Math.max(...scales));
  // The item is in the bag throughout; the script's next command waited for the box to go.
  expect(frames.every(f => f.bagged && !f.after)).toBe(true);
});

test('give_item 5 Poké Balls: the box says ×5 and there are 5 balls in the bag', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown');
  await page.evaluate(async () => {
    window.__sw.store.commit('bag/RESET');
    const { default: ScriptRunner } = await import('/src/scriptrunner/index.js');
    const g = window.__sw.game;
    new ScriptRunner(g.scene.getScene(g.registry.get('map')), [
      { cmd: 'give_item', item: { item: 'poke_ball' }, qty: 5 },
    ]).run();
  });
  await expect.poll(async () => (await itemBox(page))?.label).toBe('POKé BALL ×5');
  await expect.poll(() => itemBox(page), { timeout: 20_000 }).toBeNull();
  const { bag } = await storeState(page);
  expect(bag.pokeballs).toEqual([expect.objectContaining({ id: 'poke_ball', quantity: 5 })]);
  // Nothing else: the 5 balls are all there is.
  const held = Object.values(bag).filter(Array.isArray).flat().reduce((n, e) => n + (e.quantity ?? 1), 0);
  expect(held).toBe(5);
});

test('a key item plays its own fanfare and still shows its box', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown');
  await page.evaluate(async () => {
    const { default: ScriptRunner } = await import('/src/scriptrunner/index.js');
    const g = window.__sw.game;
    new ScriptRunner(g.scene.getScene(g.registry.get('map')), [
      { cmd: 'give_item', item: { item: 'town_map' } },
    ]).run();
  });
  await expect.poll(async () => (await itemBox(page))?.label).toBe('TOWN MAP');
  expect(await itemBox(page)).toEqual(expect.objectContaining({ labelInside: true }));
  expect(await fanfare(page, 'key_item_get')).toBe(true);
  expect(await fanfare(page, 'item_get')).toBe(false);
  await page.screenshot({ path: 'test-results/itemget-key.png' });
  await expect.poll(() => itemBox(page), { timeout: 20_000 }).toBeNull();
  expect((await storeState(page)).bag.keyItems).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'town_map' })]));
});

test("getting the Pokédex (Oak's set_flag has_pokedex) plays the key-item fanfare and a box with its name", async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown', { flags: { has_pokedex: false } });
  await page.evaluate(async () => {
    const { default: ScriptRunner } = await import('/src/scriptrunner/index.js');
    const g = window.__sw.game;
    new ScriptRunner(g.scene.getScene(g.registry.get('map')), [
      { cmd: 'set_flag', key: 'has_pokedex', value: true },
      { cmd: 'set_flag', key: 'e2e_after_pokedex', value: true },
    ]).run();
  });
  await expect.poll(async () => (await itemBox(page))?.label).toBe('POKéDEX');
  // Just the name: no icon, and the text inside the box.
  expect(await itemBox(page)).toEqual(expect.objectContaining({ icon: null, labelInside: true }));
  expect(await fanfare(page, 'key_item_get')).toBe(true);
  expect(await fanfare(page, 'item_get')).toBe(false);
  await page.screenshot({ path: 'test-results/itemget-pokedex.png' });
  expect((await storeState(page)).flags.has_pokedex).toBe(true);
  expect((await storeState(page)).flags.e2e_after_pokedex).toBeFalsy();
  await expect.poll(() => itemBox(page), { timeout: 20_000 }).toBeNull();
  await expect.poll(async () => (await storeState(page)).flags.e2e_after_pokedex).toBe(true);
});

test('finding a Poké Ball shows the item-get box over its message', async ({ page, errors }) => {
  await launch(page, 'scene:KantoSSAnneBF1Room5');
  const [ball] = await findObjects(page, 'item');
  await standFacing(page, ball.x, ball.y);
  await press(page, 'z');
  expect(await waitForEvent(page, 'textbox-changedata')).toBe('You found a SUPER POTION!');
  await expect.poll(async () => (await itemBox(page))?.icon).toBe('item-icon-super_potion');
  expect((await itemBox(page)).label).toBe('SUPER POTION ×1');
  expect(await fanfare(page)).toBe(true);
  await expect.poll(() => itemBox(page), { timeout: 20_000 }).toBeNull();
  await closeText(page);
  expect(await waitForEvent(page, 'item-pickup')).toEqual({ name: ball.props.item, qty: 1 });
});
