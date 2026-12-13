import {
  test, expect, launch, findObjects, standFacing, press, events, clearEvents, waitForEvent, texts, closeText,
  textboxOpen, player, inputOn, storeState, isFree, setFlags, step, teleport, face,
} from './fixtures.js';

// One test per press-Z interaction type: the player stands next to the object, faces it and presses Z.

test.describe('press-Z interactions (KantoHeroHouseF2)', () => {
  test.beforeEach(async ({ page }) => {
    await launch(page, 'scene:KantoHeroHouseF2');
  });

  test('sign: Z shows its text, Z again closes it', async ({ page, errors }) => {
    const [sign] = await findObjects(page, 'sign');
    expect(sign, 'a sign on the map').toBeTruthy();
    await standFacing(page, sign.x, sign.y);
    await press(page, 'z');
    expect(await waitForEvent(page, 'textbox-changedata')).toBe(sign.props.text);
    await expect.poll(() => textboxOpen(page)).toBe(true);
    await closeText(page);
    expect((await events(page, 'interact-with-obj')).length).toBe(1); // Z while the text is up does not re-read it
    expect(await events(page, 'textbox-disable')).not.toEqual([]);
    await expect.poll(() => inputOn(page)).toBe(true);
  });

  test('personal computer: Z opens the PC', async ({ page, errors }) => {
    const [pc] = await findObjects(page, 'personalComputer');
    await standFacing(page, pc.x, pc.y);
    await press(page, 'z');
    expect(await waitForEvent(page, 'computer-open')).toEqual({ type: 'personalComputer' });
    // OverworldUI runs the PC menus (PcMenu) with input off, starting with the boot-up line.
    await expect.poll(async () => (await texts(page)).some(t => t.endsWith('booted up the PC.'))).toBe(true);
    expect(await page.evaluate(() => !!window.__sw.game.scene.getScene('OverworldUI')._pcMenu)).toBe(true);
    expect(await inputOn(page)).toBe(false);
  });

  test('Z facing nothing does nothing', async ({ page, errors }) => {
    const p = await player(page);
    await clearEvents(page);
    await press(page, 'z');
    await page.waitForTimeout(300);
    expect(await events(page, 'interact-with-obj')).toEqual([]);
    expect(await texts(page)).toEqual([]);
    expect(await player(page)).toMatchObject({ x: p.x, y: p.y });
  });
});

// ─── Characters ─────────────────────────────────────────────────────────────

/** A map object's gridEngine character id (npc.js and pokemon.js key characters by name). */
const charId = (page, obj) => page.evaluate((cands) => {
  const game = window.__sw.game;
  const ge = game.scene.getScene(game.registry.get('map')).gridEngine;
  return cands.find(c => ge.hasCharacter(c)) ?? null;
}, [obj.name, String(obj.id)]);

/** Stand facing a character's live tile (it may have wandered from its map position). */
async function standFacingChar(page, obj) {
  const id = await charId(page, obj);
  const pos = id && await page.evaluate((id) => {
    const game = window.__sw.game;
    return game.scene.getScene(game.registry.get('map')).gridEngine.getPosition(id);
  }, id);
  return { id, ...(await standFacing(page, (pos ?? obj).x, (pos ?? obj).y)) };
}

test('npc: Z runs its script, the NPC turns to the player, the talked-to flag is set', async ({ page, errors }) => {
  await launch(page, 'scene:KantoHeroHouseF1');
  const mom = (await findObjects(page, 'npc')).find(o => o.props.script);
  expect(mom, 'an NPC with a script').toBeTruthy();
  const stood = await standFacingChar(page, mom);
  await press(page, 'z');
  await waitForEvent(page, 'textbox-changedata');
  const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' }[stood.dir];
  expect(await page.evaluate(id => {
    const game = window.__sw.game;
    return game.scene.getScene(game.registry.get('map')).gridEngine.getFacingDirection(id);
  }, stood.id)).toBe(opposite);
  await closeText(page);
  expect((await storeState(page)).flags[`npc_interacted_${mom.name}`]).toBe(true);
  await expect.poll(() => inputOn(page)).toBe(true);
});

test('pkmn: Z on an overworld Pokémon shows its cry text', async ({ page, errors }) => {
  await launch(page, 'scene:KantoSSAnneF1Room3');
  const mon = (await findObjects(page, 'pkmn')).find(o => o.props.text);
  await standFacingChar(page, mon);
  await press(page, 'z');
  expect(await waitForEvent(page, 'textbox-changedata')).toBe(mon.props.text);
  await closeText(page);
  await expect.poll(() => inputOn(page)).toBe(true);
});

// ─── Field objects ─────────────────────────────────────────────────────────

test('item ball: Z picks it up into the bag, once', async ({ page, errors }) => {
  await launch(page, 'scene:KantoSSAnneBF1Room5');
  const [ball] = await findObjects(page, 'item');
  const before = await storeState(page);
  await standFacing(page, ball.x, ball.y);
  await press(page, 'z');
  expect(await waitForEvent(page, 'textbox-changedata')).toBe('You found a SUPER POTION!');
  await closeText(page);
  expect(await waitForEvent(page, 'item-pickup')).toEqual({ name: ball.props.item, qty: 1 });
  const after = await storeState(page);
  expect(after.bag.medicine).toContainEqual(expect.objectContaining({ id: 'super_potion', quantity: 1 }));
  const held = bag => Object.values(bag).filter(Array.isArray).flat().reduce((n, e) => n + (e.quantity ?? 1), 0);
  expect(held(after.bag)).toBe(held(before.bag) + 1);
  expect(await page.evaluate(() => window.__sw.store.state.overworld.collectedItems)).toContain(ball.name);
  // The ball is gone: Z again finds nothing.
  await clearEvents(page);
  await press(page, 'z');
  await page.waitForTimeout(300);
  expect(await events(page, 'interact-with-obj')).toEqual([]);
});

test('cut tree: without CUT it only says so; with CUT it is cut down and the way opens', async ({ page, errors }) => {
  await launch(page, 'scene:KantoCeruleanCity');
  const [tree] = await findObjects(page, 'cutTree');
  const stood = await standFacing(page, tree.x, tree.y);
  await press(page, 'z');
  expect(await waitForEvent(page, 'textbox-changedata')).toBe('You need the CUT ability to cut this tree.');
  await closeText(page);
  expect(await isFree(page, tree.x, tree.y)).toBe(false);

  await setFlags(page, { has_cut: true });
  await clearEvents(page);
  await press(page, 'z');
  expect(await waitForEvent(page, 'textbox-changedata')).toBe('This tree can be CUT.');
  await closeText(page);
  await expect.poll(() => isFree(page, tree.x, tree.y)).toBe(true);
  const p = await step(page, stood.dir);
  expect(p).toMatchObject({ x: tree.x, y: tree.y });
});

test('strength boulder: it will not move without STRENGTH, and walking into it pushes it with STRENGTH', async ({ page, errors }) => {
  await launch(page, 'Test');
  const boulder = await page.evaluate(() => {
    const game = window.__sw.game;
    const s = game.scene.getScene(game.registry.get('map'));
    const b = [...s.characters.values()].find(c => c.config?.type === 'strength-boulder');
    return { id: b.config.id, ...s.gridEngine.getPosition(b.config.id) };
  });
  const boulderPos = () => page.evaluate((id) => {
    const game = window.__sw.game;
    return game.scene.getScene(game.registry.get('map')).gridEngine.getPosition(id);
  }, boulder.id);
  // A boulder is pushed when the player finishes a step facing it: step left onto the tile to its right.
  await teleport(page, boulder.x + 2, boulder.y);
  await step(page, 'left');
  await page.waitForTimeout(400);
  expect(await boulderPos()).toMatchObject({ x: boulder.x, y: boulder.y });

  await setFlags(page, { has_strength: true });
  await step(page, 'right');
  await step(page, 'left');
  await expect.poll(async () => (await boulderPos()).x, { timeout: 5_000 }).toBe(boulder.x - 1);
});

test('trigger (interact): the mart counter opens the shop', async ({ page, errors }) => {
  await launch(page, 'scene:KantoPokeMart');
  const counter = (await findObjects(page, 'trigger')).find(o => o.props.trigger === 'interact' || !o.props.trigger);
  await standFacing(page, counter.x, counter.y);
  await press(page, 'z');
  expect(await waitForEvent(page, 'textbox-changedata')).toBe('How may I help you?');
  await waitForEvent(page, 'textbox-ready');
  await page.waitForTimeout(150);
  await press(page, 'z'); // BUY
  const shop = await waitForEvent(page, 'shop-open');
  expect(shop.items.length).toBeGreaterThan(0);
});

// A map_enter cutscene that starts as the warp fades in must keep input locked to the end: the fade-in used to
// hand input back 500ms in, while the clerk was still talking.
test('map_enter cutscene: the Viridian Mart clerk holds the player until the parcel is given', async ({ page, errors }) => {
  await launch(page, 'scene:KantoViridianCity', { flags: { has_pokemon: true, has_pokedex: false, got_oaks_parcel: false } });
  const door = (await findObjects(page, 'warp')).find(o => o.name === 'ViridianPokeMartNoPokedex');
  const stood = await standFacing(page, door.x, door.y);
  const key = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[stood.dir];
  await page.keyboard.down(key);
  expect(await waitForEvent(page, 'textbox-changedata', { timeout: 20_000 })).toBe('Hey!\nYou came from PALLET TOWN?');
  await page.keyboard.up(key);

  await page.waitForTimeout(1_000); // past the 500ms fade-in
  expect(await inputOn(page)).toBe(false);
  const at = await player(page);
  await press(page, 'ArrowLeft', 300);
  expect(await player(page)).toMatchObject({ x: at.x, y: at.y });

  // Every text page until the parcel is given: input stays off throughout, also while the player walks to the
  // counter. The clerk's lines follow each other at once, so press Z a page at a time rather than closeText.
  const done = async () => (await storeState(page)).flags.got_oaks_parcel === true;
  const box = () => page.evaluate(() => {
    const t = window.__sw.game.scene.getScene('OverworldUI')?.textbox;
    return { page: t?._pageIdx ?? 0, disables: (window.__swEvents ?? []).filter(e => e.name === 'textbox-disable').length };
  });
  for (let i = 0; i < 20 && !(await done()); i++) {
    await expect.poll(async () => (await textboxOpen(page)) || (await done()), { timeout: 15_000 }).toBe(true);
    if (await done()) break;
    expect(await inputOn(page)).toBe(false);
    const before = await box();
    await press(page, 'z');
    await expect.poll(async () => {
      const now = await box();
      return now.page !== before.page || now.disables > before.disables;
    }, { timeout: 5_000, intervals: [50] }).toBe(true);
  }
  expect(await done()).toBe(true);
  expect(await texts(page)).toContain('Okay, thanks! Please say hi to\nPROF. OAK for me, too.');
  await expect.poll(() => inputOn(page)).toBe(true);
});

// Known gap: the Kanto maps place item balls whose item the world never registers (all TMs, berries,
// held items, valuables). Picking one up does nothing. Marked as failing until the items exist;
// it reports "unexpectedly passed" once they do.
test('every Kanto item ball names a registered item', async ({ page, errors }) => {
  test.fail();
  const fs = await import('node:fs');
  const dir = new URL('../worlds/kanto/maps/', import.meta.url);
  const names = new Set();
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const map = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
    for (const o of map.layers.flatMap(l => l.objects ?? [])) {
      if ((o.type ?? o.class) !== 'item') continue;
      const item = o.properties?.find(p => p.name === 'item')?.value;
      if (item && item !== 'none') names.add(item); // 'none': the Game Corner's hidden coins
    }
  }
  await launch(page, 'scene:KantoPokeMart');
  const unknown = await page.evaluate(async (list) => {
    const { resolveItemId } = await import('/src/data/itemDefs.js');
    return list.filter(n => resolveItemId(n) == null);
  }, [...names]);
  expect(unknown).toEqual([]);
});

// ─── Debug plugin ──────────────────────────────────────────────────────────

/** Client (page) coordinates of a tile's centre, through the camera and the canvas's CSS letterboxing. */
const tileToClient = (page, x, y) => page.evaluate(({ x, y }) => {
  const game = window.__sw.game;
  const cam = game.scene.getScene(game.registry.get('map')).cameras.main;
  const canvas = game.canvas;
  const rect = canvas.getBoundingClientRect();
  // getWorldPoint is affine (no rotation): invert it from two samples.
  const a = cam.getWorldPoint(0, 0), b = cam.getWorldPoint(100, 100);
  const sx = (b.x - a.x) / 100, sy = (b.y - a.y) / 100;
  const gameX = (x * 32 + 16 - a.x) / sx, gameY = (y * 32 + 16 - a.y) / sy;
  const gameAspect = canvas.width / canvas.height, boxAspect = rect.width / rect.height;
  const contentW = gameAspect > boxAspect ? rect.width : rect.height * gameAspect;
  const contentH = gameAspect > boxAspect ? rect.width / gameAspect : rect.height;
  return {
    x: rect.left + (rect.width - contentW) / 2 + gameX / canvas.width * contentW,
    y: rect.top + (rect.height - contentH) / 2 + gameY / canvas.height * contentH,
  };
}, { x, y });

test('debug click-to-move: off by default; with the flag on, a click puts the player on that tile', async ({ page, errors }) => {
  await launch(page, 'Test');
  const start = await player(page);
  // A free tile two to the side, on screen.
  let target = null;
  for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [3, 1], [-3, 1]]) {
    if (await isFree(page, start.x + dx, start.y + dy)) { target = { x: start.x + dx, y: start.y + dy }; break; }
  }
  expect(target, 'a free tile near the player').toBeTruthy();

  let at = await tileToClient(page, target.x, target.y);
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(300);
  expect(await player(page)).toMatchObject({ x: start.x, y: start.y });

  await page.evaluate(() => { window.__sw.game.config.debug.clickToMove = true; });
  at = await tileToClient(page, target.x, target.y);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => player(page)).toMatchObject(target);
  await page.evaluate(() => { window.__sw.game.config.debug.clickToMove = false; });
});

test('debug noTrainerSight: a trainer does not see the player while it is on', async ({ page, errors }) => {
  await launch(page, 'scene:KantoSSAnneF1Room5', { party: [{ species: 150, level: 100 }] });
  const [arthur] = await findObjects(page, 'trainer');
  await page.evaluate(() => { window.__sw.game.config.debug.noTrainerSight = true; });
  await teleport(page, arthur.x + 1, arthur.y - 3);
  await step(page, 'left');
  await page.waitForTimeout(800);
  expect(await texts(page)).toEqual([]);
  expect(await inputOn(page)).toBe(true);
  await page.evaluate(() => { window.__sw.game.config.debug.noTrainerSight = false; });
});
