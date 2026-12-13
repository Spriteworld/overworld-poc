import {
  test, expect, launch, press, tap, texts, textboxOpen, closeText, inputOn, clearEvents, teleport, face, player,
  events,
} from './fixtures.js';

// Using a key item (`use-key-item`, src/utilities/keyItemUse.js): the item's onUse, or Oak's line in the textbox when
// it does nothing where the player is. Then the Bicycle and Surf at the water's edge, by item and on foot.

const NOT_THE_TIME = "Oak: Now isn't the time to use that.";

const bag = page => page.evaluate(() => {
  const menu = window.__sw.game.scene.getScene('OverworldUI').pauseMenu;
  const s = menu.bagScreen;
  return { screen: menu._currentScreen, open: menu.visible, tab: s._tabIndex, sub: s._subMenu, item: s.selected?.id };
});

/** Start → BAG → the KEY ITEMS pocket (the last), with the cursor on its first item. */
async function openKeyItems(page) {
  await press(page, 'Enter');
  const items = () => page.evaluate(() => window.__sw.game.scene.getScene('OverworldUI').pauseMenu._activeItems().map(i => i.key));
  await expect.poll(items).toContain('bag');
  const idx = (await items()).indexOf('bag');
  for (let i = 0; i < idx; i++) await tap(page, 'ArrowDown');
  await tap(page, 'z');
  await expect.poll(async () => (await bag(page)).screen).toBe('bag');
  for (let i = 0; i < 4; i++) {
    const tab = (await bag(page)).tab;
    await tap(page, 'ArrowRight');
    await expect.poll(async () => (await bag(page)).tab).toBe(tab + 1);
  }
}

test('USE on a key item with no use (S.S. Ticket) closes the bag and Oak says it isn\'t the time; Z closes it', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown', { bag: { ss_ticket: 1 } });
  await openKeyItems(page);
  for (let i = 0; i < 10 && (await bag(page)).item !== 'ss_ticket'; i++) await tap(page, 'ArrowDown');
  expect((await bag(page)).item).toBe('ss_ticket');
  await tap(page, 'z');
  await expect.poll(async () => (await bag(page)).sub).toBe(true);
  await clearEvents(page);
  await tap(page, 'z'); // USE

  await expect.poll(() => textboxOpen(page)).toBe(true);
  expect(await texts(page)).toEqual([NOT_THE_TIME]);
  expect((await bag(page)).open).toBe(false);
  await page.screenshot({ path: 'test-results/keyitem-not-now.png' });

  await closeText(page);
  await expect.poll(() => textboxOpen(page)).toBe(false);
  await expect.poll(() => inputOn(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('the Bicycle indoors, and Surf with no water ahead, get Oak\'s line too', async ({ page, errors }) => {
  await launch(page, 'scene:KantoRivalHouse', { bag: { bicycle: 1 } });
  await page.evaluate(() => window.__sw.game.events.emit('use-key-item', 'bicycle'));
  await expect.poll(() => texts(page)).toEqual([NOT_THE_TIME]);
  await closeText(page);
  await expect.poll(() => inputOn(page)).toBe(true);

  await clearEvents(page);
  await page.evaluate(() => window.__sw.store.commit('game/PATCH_FLAGS', { has_surf: true }));
  await page.evaluate(() => window.__sw.game.events.emit('use-key-item', 'hm03_surf'));
  await expect.poll(() => texts(page)).toEqual([NOT_THE_TIME]);
  await closeText(page);
  expect(errors).toEqual([]);
});

test('a key item that does something (the Bicycle outside) says nothing', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPalletTown', { bag: { bicycle: 1 } });
  await page.evaluate(() => window.__sw.game.events.emit('use-key-item', 'bicycle'));
  await expect.poll(() => page.evaluate(() => window.__sw.store.state.game.onBike)).toBe(true);
  await page.waitForTimeout(300);
  expect(await texts(page)).toEqual([]);
  expect(await textboxOpen(page)).toBe(false);
  expect(errors).toEqual([]);
});

// ─── Bicycle and Surf at the water ───────────────────────────────────────────────────────────────────────────────
// Pallet Town's pond: (23,14) is the shore, (23,15) the water below it.

const SHORE = { x: 23, y: 14 };
const WATER = { x: 23, y: 15 };
const use = (page, id) => page.evaluate(i => window.__sw.game.events.emit('use-key-item', i), id);
const game = page => page.evaluate(() => {
  const { onBike, onSurf } = window.__sw.store.state.game;
  const g = window.__sw.game;
  const p = g.scene.getScene(g.registry.get('map')).characters.get('player');
  return { onBike, onSurf, hopping: !!p._isHopping, texture: p.texture.key };
});
const at = async page => { const p = await player(page); return `${p.x},${p.y} ${p.state}`; };

/**
 * Hold an arrow, sent straight to the game's keyboard, until the player's tile or state changes; then let go that
 * same frame. A hop onto or off the water moves the player at its start, so this stops one tile in. (Real key
 * presses can miss the slow headless frames, or be let go late and carry the surfer further out.)
 */
async function nudge(page, code) {
  await page.evaluate((code) => new Promise((resolve) => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    const kb = g.scene.getScene('OverworldUI').input.keyboard;
    const p = s.characters.get('player');
    const was = () => `${JSON.stringify(s.gridEngine.getPosition('player'))} ${p.stateMachine.currentState?.name}`;
    const from = was();
    const done = () => { s.events.off('update', onUpdate); kb.emit('keyup', { code, key: code }); resolve(); };
    const onUpdate = () => { if (was() !== from) done(); };
    s.events.on('update', onUpdate);
    kb.emit('keydown', { code, key: code });
    setTimeout(done, 10_000);
  }), code);
}

/** On Pallet Town's shore facing the pond, with the Bicycle and Surf, and no wild battles on the water. */
async function atThePond(page, flags = { has_surf: true }) {
  await launch(page, 'scene:KantoPalletTown', { bag: { bicycle: 1, hm03_surf: 1 }, flags });
  await page.evaluate(() => { window.__sw.game.config.debug.noEncounters = true; });
  await teleport(page, SHORE.x, SHORE.y);
  await face(page, 'down');
}

/** Surf onto the pond with the item and wait for the hop to land. */
async function surfOut(page) {
  await use(page, 'hm03_surf');
  await expect.poll(() => at(page), { timeout: 20_000 }).toBe(`${WATER.x},${WATER.y} surf`);
  await expect.poll(async () => (await game(page)).hopping, { timeout: 20_000 }).toBe(false);
}

test('Surf onto the water; then neither Surf nor the Bicycle can be used on it', async ({ page, errors }) => {
  await atThePond(page);
  await surfOut(page);
  expect(await texts(page)).toEqual([]);

  // Surf again: no stopping on the water.
  await use(page, 'hm03_surf');
  await expect.poll(() => texts(page)).toEqual([NOT_THE_TIME]);
  await closeText(page);
  expect(await at(page)).toBe(`${WATER.x},${WATER.y} surf`);

  // The Bicycle: no bike on the water.
  await clearEvents(page);
  await use(page, 'bicycle');
  await expect.poll(() => texts(page)).toEqual([NOT_THE_TIME]);
  await closeText(page);
  expect(await at(page)).toBe(`${WATER.x},${WATER.y} surf`);
  expect((await game(page)).onBike).toBe(false);
  expect(errors).toEqual([]);
});

test('Surf facing a house, or water with someone on it, gets Oak\'s line and goes nowhere', async ({ page, errors }) => {
  await atThePond(page);

  // A house: the first free tile with a building wall above it.
  const wall = await page.evaluate(() => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    const ge = s.gridEngine; const layer = ge.getCharLayer('player');
    const map = s.config.tilemap;
    for (let y = 1; y < map.height; y++) for (let x = 0; x < map.width; x++) {
      const free = (tx, ty) => !ge.isBlocked({ x: tx, y: ty }, layer) && !s.isWaterTile(tx, ty);
      if (free(x, y) && ge.isBlocked({ x, y: y - 1 }, layer) && !s.isWaterTile(x, y - 1) && !s.isCharacterOnTile(x, y - 1)) return { x, y };
    }
    return null;
  });
  expect(wall).not.toBeNull();
  await teleport(page, wall.x, wall.y);
  await face(page, 'up');
  await use(page, 'hm03_surf');
  await expect.poll(() => texts(page)).toEqual([NOT_THE_TIME]);
  await closeText(page);
  expect(await at(page)).toBe(`${wall.x},${wall.y} idle`);

  // Someone on the water ahead: park an NPC there.
  await clearEvents(page);
  await page.evaluate(({ x, y }) => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    const id = s.gridEngine.getAllCharacters().find(c => c !== 'player' && s.characters.has(c));
    s.gridEngine.stopMovement(id);
    s.gridEngine.setPosition(id, { x, y }, s.gridEngine.getCharLayer('player'));
    s._indexCharacter(id);
  }, WATER);
  await expect.poll(() => page.evaluate(({ x, y }) => {
    const g = window.__sw.game;
    return g.scene.getScene(g.registry.get('map')).isCharacterOnTile(x, y);
  }, WATER)).toBe(true);
  await teleport(page, SHORE.x, SHORE.y);
  await face(page, 'down');
  await use(page, 'hm03_surf');
  await expect.poll(() => texts(page)).toEqual([NOT_THE_TIME]);
  await closeText(page);
  expect(await at(page)).toBe(`${SHORE.x},${SHORE.y} idle`);
  expect((await game(page)).onSurf).toBe(false);
  expect(errors).toEqual([]);
});

test('the bike can\'t ride onto the water, and A there gives the deep-blue hint without Surf', async ({ page, errors }) => {
  await atThePond(page, {});
  await use(page, 'bicycle');
  await expect.poll(() => at(page)).toBe(`${SHORE.x},${SHORE.y} bike`);

  await clearEvents(page);
  await press(page, 'ArrowDown', 1500);
  await expect.poll(() => events(page, 'player-blocked-tile')).toEqual([{ name: 'player-blocked-tile', arg: WATER }]);
  await page.waitForTimeout(400);
  expect(await at(page)).toBe(`${SHORE.x},${SHORE.y} bike`);

  await tap(page, 'z');
  await expect.poll(() => texts(page)).toEqual(['The water is a deep blue...']);
  await closeText(page);
  expect(await at(page)).toBe(`${SHORE.x},${SHORE.y} bike`);
  expect((await game(page)).onSurf).toBe(false);
  expect(errors).toEqual([]);
});

test('riding into the water with autoSurf puts the bike away and surfs; landing again is on foot', async ({ page, errors }) => {
  await atThePond(page);
  await page.evaluate(() => window.__sw.store.commit('game/SET_AUTO_SURF', true));
  await use(page, 'bicycle');
  await expect.poll(async () => (await game(page)).onBike).toBe(true);

  await nudge(page, 'ArrowDown');
  await expect.poll(() => at(page), { timeout: 20_000 }).toBe(`${WATER.x},${WATER.y} surf`);
  await expect.poll(async () => (await game(page)).hopping, { timeout: 20_000 }).toBe(false);
  const surfing = await game(page);
  expect(surfing.onBike).toBe(false);
  expect(surfing.texture.endsWith('_bike')).toBe(false);

  await nudge(page, 'ArrowUp'); // the hop onto the shore
  await expect.poll(() => at(page), { timeout: 20_000 }).toBe(`${SHORE.x},${SHORE.y} idle`);
  expect(await game(page)).toMatchObject({ onBike: false, onSurf: false });
  expect(errors).toEqual([]);
});

test('surfing back with the arrow held stops at the shore; a fresh press gets off', async ({ page, errors }) => {
  await atThePond(page);
  await surfOut(page);
  await nudge(page, 'ArrowDown');
  await expect.poll(() => at(page), { timeout: 20_000 }).toBe(`${WATER.x},${WATER.y + 1} surf`);

  // Hold up for 4 s, sent straight to the game's keyboard: one tile back over the water, then a bump at the shore.
  await page.evaluate(() => new Promise((resolve) => {
    const kb = window.__sw.game.scene.getScene('OverworldUI').input.keyboard;
    kb.emit('keydown', { code: 'ArrowUp', key: 'ArrowUp' });
    setTimeout(() => { kb.emit('keyup', { code: 'ArrowUp', key: 'ArrowUp' }); resolve(); }, 4000);
  }));
  await expect.poll(async () => (await game(page)).hopping).toBe(false);
  expect(await at(page)).toBe(`${WATER.x},${WATER.y} surf`);

  await nudge(page, 'ArrowUp');
  await expect.poll(() => at(page), { timeout: 20_000 }).toBe(`${SHORE.x},${SHORE.y} idle`);
  expect(errors).toEqual([]);
});

test('Surf from the bike puts the bike away', async ({ page, errors }) => {
  await atThePond(page);
  await use(page, 'bicycle');
  await expect.poll(async () => (await game(page)).onBike).toBe(true);
  await surfOut(page);
  expect((await game(page)).onBike).toBe(false);
  expect(await texts(page)).toEqual([]);
  expect(errors).toEqual([]);
});
