import {
  test, expect, launch, player, isFree, waitIdle, teleport, face, inputOn, clearEvents, waitForEvent, playBattle,
  waitBackOnMap, STRONG, installGamepad, padPress, padStick, padKeys, PAD,
} from './fixtures.js';

// Controller support: the game played on a (virtual) standard-mapping gamepad alone, keyboard untouched.
// The overworld InputManager (d-pad, left stick, A/B/Start/Select), the battle scene's InputController (d-pad,
// stick, A, B) and the title screen. See docs/Controls.md.

const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const STICK = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const DPAD = { up: PAD.UP, down: PAD.DOWN, left: PAD.LEFT, right: PAD.RIGHT };

/** Turn the current map's encounters off (0) or make every grass step one (1). */
const encounterRate = (page, rate) => page.evaluate((r) => {
  const game = window.__sw.game;
  game.scene.getScene(game.registry.get('map')).mapPlugins.encounter._encounterRate = r;
}, rate);

/** A direction the player can walk from where they stand. */
async function freeDir(page) {
  const p = await player(page);
  for (const [dir, [dx, dy]] of Object.entries(DELTA)) {
    if (await isFree(page, p.x + dx, p.y + dy)) return dir;
  }
  throw new Error(`no free tile around ${p.x},${p.y}`);
}

const isMoving = page => page.evaluate(() => {
  const game = window.__sw.game;
  return game.scene.getScene(game.registry.get('map')).gridEngine.isMoving('player');
});

/** Walk one tile with the d-pad (taps: the first may only turn the player) or the stick (lean until it moves). */
async function padWalk(page, dir, how) {
  const from = await player(page);
  const moved = async () => {
    const p = await player(page);
    return (await isMoving(page)) || p.x !== from.x || p.y !== from.y;
  };
  if (how === 'dpad') {
    for (let i = 0; i < 4 && !(await moved()); i++) {
      await padPress(page, DPAD[dir], 60);
      await page.waitForTimeout(120);
    }
  } else {
    await padStick(page, ...STICK[dir]);
    await expect.poll(moved, { timeout: 2_000, intervals: [20] }).toBe(true);
    await padStick(page, 0, 0);
  }
  await expect.poll(moved, { timeout: 2_000, message: `${how} ${dir}` }).toBe(true);
  await waitIdle(page);
  return { from, to: await player(page) };
}

const pauseMenuOpen = page => page.evaluate(() => !!window.__sw.game.scene.getScene('OverworldUI')?.pauseMenu?.visible);

test('overworld: the d-pad and the stick walk; Start opens the pause menu, B closes it; Select uses the registered item', async ({ page, errors }) => {
  await installGamepad(page);
  await launch(page, 'Test');
  await encounterRate(page, 0);

  for (const how of ['dpad', 'stick']) {
    const dir = await freeDir(page);
    const { from, to } = await padWalk(page, dir, how);
    const [dx, dy] = DELTA[dir];
    // One tile at least, that way only (a stick held to the end of a step may take a second).
    expect(Math.sign(to.x - from.x)).toBe(dx);
    expect(Math.sign(to.y - from.y)).toBe(dy);
    expect(to.facing).toBe(dir);
  }

  await padPress(page, PAD.START);
  await expect.poll(() => pauseMenuOpen(page)).toBe(true);
  expect(await inputOn(page)).toBe(false);
  const before = await player(page);
  await padPress(page, PAD.DOWN); // moves the menu cursor, not the player
  await padPress(page, PAD.B);
  await expect.poll(() => pauseMenuOpen(page)).toBe(false);
  await expect.poll(() => inputOn(page)).toBe(true);
  expect(await player(page)).toMatchObject({ x: before.x, y: before.y });

  await page.evaluate(() => window.__sw.store.commit('bag/REGISTER_ITEM', 'bicycle'));
  await clearEvents(page);
  await padPress(page, PAD.SELECT);
  expect(await waitForEvent(page, 'use-key-item')).toBe('bicycle');
});

test('battle: a wild battle walked into with the stick and played on the d-pad, stick, A and B', async ({ page, errors }) => {
  test.setTimeout(120_000);
  await installGamepad(page);
  await launch(page, 'Test', { party: [STRONG] });
  await encounterRate(page, 1);
  // Test map: (18,2) is next to the topGrass1 zone (see battles.spec.js).
  await teleport(page, 18, 2);
  await face(page, 'right');
  await padStick(page, 1, 0);
  const start = await waitForEvent(page, 'battle-start', { timeout: 20_000 });
  await padStick(page, 0, 0);
  expect(start.battle.type).toBe('wild');

  // Command menu (FIGHT BAG / POKéMON RUN): the stick to the top-left corner, A for FIGHT, A for the move.
  const send = padKeys(page);
  const stickTo = dir => async () => { await padStick(page, ...STICK[dir]); await page.waitForTimeout(80); await padStick(page, 0, 0); };
  const tokens = { 'stick:up': stickTo('up'), 'stick:left': stickTo('left') };
  const screens = [];
  const end = await playBattle(page, {
    send: k => (tokens[k] ? tokens[k]() : send(k)),
    choose: (s) => {
      screens.push(s.screen);
      if (s.screen === 'command') return ['stick:up', 'stick:left', 'z'];
      if (s.screen === 'bag') return ['x'];
      return ['z'];
    },
  });
  expect(end.result.outcome).toBe('win');
  // Input screens were reached and answered on the pad (an early A can open FIGHT before a poll sees COMMAND).
  expect(screens.some(x => x === 'command' || x === 'fight')).toBe(true);
  await waitBackOnMap(page, 'Test');
  await expect.poll(() => inputOn(page)).toBe(true);
  // The pad's A and B during the battle did not reach the overworld behind it.
  expect(await pauseMenuOpen(page)).toBe(false);
});

test('title screen: the pad wakes it and works its menus (after F1, the overworld input is gone)', async ({ page, errors }) => {
  await installGamepad(page);
  await launch(page, 'Test');
  await page.keyboard.press('F1');
  const title = () => page.evaluate(() => {
    const s = window.__sw.game.scene.getScene('TitleScreen');
    return s?.sys.isActive() ? { state: s._state, cursor: s._cursorIdx } : null;
  });
  await expect.poll(async () => (await title())?.state, { timeout: 20_000 }).toBe('idle');

  await padPress(page, PAD.A);
  await expect.poll(async () => (await title()).state).toBe('mainMenu');
  const top = (await title()).cursor;
  await padPress(page, PAD.DOWN);
  await padPress(page, PAD.DOWN);
  expect((await title()).cursor).toBe(top + 2); // OPTIONS
  await padStick(page, 0, -1);
  await page.waitForTimeout(80);
  await padStick(page, 0, 0);
  await page.waitForTimeout(40);
  expect((await title()).cursor).toBe(top + 1);
  await padPress(page, PAD.DOWN);

  await padPress(page, PAD.A);
  await expect.poll(async () => (await title()).state).toBe('options');
  await padPress(page, PAD.B);
  await expect.poll(async () => (await title()).state).toBe('mainMenu');
});
