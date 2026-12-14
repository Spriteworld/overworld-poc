import {
  test, expect, launch, findObjects, standFacing, press, inputOn, storeState, waitForEvent, events, texts,
} from './fixtures.js';

// The Town Map key item (src/scenes/misc/TownMap.js) and where the player gets it (Daisy, in her house).

const townMap = page => page.evaluate(() => {
  const s = window.__sw.game.scene.getScene('TownMap');
  if (!s?.sys.isActive()) return null;
  return { player: s._player, cursor: { ...s._cursor }, name: s._nameText?.text ?? null };
});

/**
 * Move the Town Map cursor one square. Headless Chromium's key-up can land after the hold-repeat delay, so the page
 * lets go of the arrow (an InputManager key-up) on the first frame the cursor has moved, as `step` does for the player.
 */
async function moveCursor(page, key) {
  await page.evaluate((code) => {
    const game = window.__sw.game;
    const s = game.scene.getScene('TownMap');
    const from = `${s._cursor.x},${s._cursor.y}`;
    const onUpdate = () => {
      if (`${s._cursor.x},${s._cursor.y}` === from) return;
      s.events.off('update', onUpdate);
      game.scene.getScene('OverworldUI').input.keyboard.emit('keyup', { code, key: code });
    };
    s.events.on('update', onUpdate);
  }, key);
  const from = (await townMap(page)).cursor;
  await page.keyboard.down(key);
  await expect.poll(async () => JSON.stringify((await townMap(page)).cursor)).not.toBe(JSON.stringify(from));
  await page.keyboard.up(key);
  await page.waitForTimeout(600); // past the repeat delay: the cursor must not move again
  return (await townMap(page)).cursor;
}

test('using the Town Map shows where the player is, the cursor names squares, B closes it', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown', { bag: { town_map: 1 } });
  await page.evaluate(() => window.__sw.game.events.emit('use-key-item', 'town_map'));
  await expect.poll(async () => (await townMap(page))?.name ?? null).toBe('Pallet Town');
  const open = await townMap(page);
  expect(open.cursor).toEqual({ x: open.player.x, y: open.player.y });
  expect(await inputOn(page)).toBe(false);
  // A screenshot with the marker showing (it blinks).
  await expect.poll(() => page.evaluate(() => window.__sw.game.scene.getScene('TownMap')._marker?.visible)).toBe(true);
  await page.screenshot({ path: 'test-results/townmap.png' });

  // Two squares up from Pallet Town is Route 1.
  await moveCursor(page, 'ArrowUp');
  expect(await moveCursor(page, 'ArrowUp')).toEqual({ x: open.player.x, y: open.player.y - 2 });
  expect((await townMap(page)).name).toBe('Route 1');

  await press(page, 'x');
  await expect.poll(() => townMap(page)).toBeNull();
  await expect.poll(() => inputOn(page)).toBe(true);

  // The Pokédex's AREA page and the quest log add a cropped frame to the same texture (townMapImage.js), which
  // Phaser then makes the texture's default frame.
  await page.evaluate(() => { window.__sw.game.textures.get('townmap-kanto').add('area-test', 0, 160, 160, 320, 320); });

  // Opened again (the image is loaded now, so it's built while the scene creates): the whole map, not a blank
  // screen and not the crop.
  await page.evaluate(() => window.__sw.game.events.emit('use-key-item', 'town_map'));
  await expect.poll(async () => (await townMap(page))?.name ?? null).toBe('Pallet Town');
  expect(await page.evaluate(() => {
    const s = window.__sw.game.scene.getScene('TownMap');
    return s.children.list.filter(o => o.type === 'Image').map(o => [o.texture.key, o.frame.name, o.displayWidth, o.displayHeight]);
  })).toEqual([['townmap-kanto', '__BASE', 480, 320]]);
  await press(page, 'x');
  await expect.poll(() => townMap(page)).toBeNull();
  await expect.poll(() => inputOn(page)).toBe(true);
});

test('Daisy gives the Town Map once the player has the Pokédex, with the key-item fanfare', async ({ page, errors }) => {
  await launch(page, 'scene:KantoRivalHouse', { flags: { has_pokedex: true, has_pokemon: true } });
  const daisy = (await findObjects(page, 'npc')).find(o => o.name === 'PalletGarySister');
  expect(daisy, 'Daisy in her house').toBeTruthy();
  // She wanders (move: true): stand by her live tile, and hold her still while the player is put there.
  const pos = await page.evaluate((cands) => {
    const game = window.__sw.game;
    const ge = game.scene.getScene(game.registry.get('map')).gridEngine;
    const id = cands.find(c => ge.hasCharacter(c)); // npc.js keys characters by name or object id
    ge.stopMovement(id);
    return ge.getPosition(id);
  }, [daisy.name, String(daisy.id)]);
  await standFacing(page, pos.x, pos.y);
  // Which fanfares sound while the script runs (src/utilities/itemGet.js), recorded in the page.
  await page.evaluate(() => {
    const ui = window.__sw.game.scene.getScene('OverworldUI');
    const heard = window.__swFanfares = new Set();
    ui.events.on('update', () => ui.sound.sounds.forEach(s => s.isPlaying && /item_get/.test(s.key) && heard.add(s.key)));
  });
  await press(page, 'z');
  await waitForEvent(page, 'script-runner-start');
  // Four boxes: the errand line, the gift, how to use it.
  // (closeText waits for the box to close, but in a script the next box opens at once: press Z until it ends.)
  for (let i = 0; i < 12 && !(await events(page, 'script-runner-end')).length; i++) {
    await press(page, 'z');
    await page.waitForTimeout(600); // the textbox's close delay
  }
  expect(await events(page, 'script-runner-end')).toHaveLength(1);
  expect((await storeState(page)).bag.keyItems.map(e => e.id)).toContain('town_map');
  expect(await texts(page)).toContain('{player} received a TOWN MAP\nfrom DAISY.');
  expect(await page.evaluate(() => [...window.__swFanfares])).toEqual(['key_item_get']);
  await expect.poll(() => inputOn(page)).toBe(true);
});

test('a script setting has_pokedex (Oak) adds POKéDEX to the pause menu', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown', { flags: { has_pokedex: false } });
  const menuKeys = () => page.evaluate(() => window.__sw.game.scene.getScene('OverworldUI').pauseMenu._activeItems().map(i => i.key));
  expect(await menuKeys(page)).not.toContain('pokedex');
  // What Oak's cmd-set_flag does (src/scriptrunner/commands/flags.js).
  await page.evaluate(() => window.__sw.store.commit('game/PATCH_FLAGS', { has_pokedex: true }));
  await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => !!window.__sw.game.scene.getScene('OverworldUI').pauseMenu?.visible)).toBe(true);
  expect(await menuKeys(page)).toContain('pokedex');
  await press(page, 'Escape');
});
