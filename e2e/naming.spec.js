import { test, expect, launch, press, tap, inputOn, namingScreenOpen, installGamepad, padPress, padTap, PAD } from './fixtures.js';

// The naming screen (src/scenes/misc/NamingScreen.js): typing on a keyboard, picking keys with the arrows / a pad,
// and handing the name back to whoever opened it.

/** Open the naming screen over the overworld UI; the name lands in window.__named. */
async function openNaming(page, opts) {
  await page.evaluate(async (opts) => {
    const { openNamingScreen } = await import('/src/utilities/namingScreen.js');
    window.__named = undefined;
    openNamingScreen(window.__sw.game.scene.getScene('OverworldUI'), opts).then(n => { window.__named = n; });
  }, opts);
  await expect.poll(() => namingScreenOpen(page), { message: 'naming screen open' }).toBe(true);
}

/** What the screen holds: the text, the page and where the cursor is. */
const board = page => page.evaluate(() => {
  const kb = window.__sw.game.scene.getScene('NamingScreen').keyboard;
  return { text: kb.text, page: kb.page, focus: kb.focus.kind, x: kb.x, y: kb.y };
});

const named = page => page.evaluate(() => window.__named);

test('naming screen: type on a keyboard, or pick keys with the arrows and Enter', async ({ page, errors }, info) => {
  await launch(page, 'scene:KantoWorld');
  await openNaming(page, { title: "PIKACHU's nickname?", maxChars: 10, mon: { species: 25, gender: '♂' } });
  expect(await inputOn(page)).toBe(false); // the player can't walk off while naming

  // Grid: Enter presses the key under the cursor; Tab turns the page; Backspace and Esc delete.
  await press(page, 'Enter');
  await tap(page, 'ArrowRight');
  await press(page, 'Enter');
  expect(await board(page)).toMatchObject({ text: 'AB', page: 'upper', focus: 'char' });
  await press(page, 'Tab');
  await press(page, 'Enter');
  expect(await board(page)).toMatchObject({ text: 'ABb', page: 'lower' });
  await press(page, 'Backspace');
  await press(page, 'Escape');
  expect((await board(page)).text).toBe('A');

  // Typing: any key on the keyboard's pages (z and x too), then the cursor waits on OK.
  await page.keyboard.type('sh zx 9!');
  expect(await board(page)).toMatchObject({ text: 'Ash zx 9!', focus: 'ok' });
  await page.waitForTimeout(300); // the fade-in
  await page.screenshot({ path: info.outputPath('naming-keyboard.png') });

  await page.keyboard.press('Enter');
  await expect.poll(() => named(page)).toBe('Ash zx 9!');
  await expect.poll(() => namingScreenOpen(page)).toBe(false);
  expect(await inputOn(page)).toBe(true);
});

test('naming screen: a pad works it as FR does, and a blank name comes back null', async ({ page, errors }) => {
  await installGamepad(page);
  await launch(page, 'scene:KantoWorld');
  await openNaming(page, { title: 'YOUR NAME?', maxChars: 7 });

  await padPress(page, PAD.A);                    // A
  await padPress(page, PAD.SELECT);               // to lower case
  await padTap(page, PAD.RIGHT);
  await padPress(page, PAD.A);                    // b
  expect(await board(page)).toMatchObject({ text: 'Ab', page: 'lower' });
  await padPress(page, PAD.B);                    // delete
  await padPress(page, PAD.START);                // to OK
  expect(await board(page)).toMatchObject({ text: 'A', focus: 'ok' });
  await padPress(page, PAD.A);
  await expect.poll(() => named(page)).toBe('A');

  await openNaming(page, { title: 'YOUR NAME?', maxChars: 7 });
  await padPress(page, PAD.START);
  await padPress(page, PAD.A);
  await expect.poll(() => named(page)).toBe(null);
  expect(await inputOn(page)).toBe(true);
});

/** Open the pause menu straight on a sub-screen (as OverworldUI does for its shortcuts). */
const openMenuAt = (page, name) => page.evaluate(n => window.__sw.game.scene.getScene('OverworldUI')._openPauseMenuAt(n), name);

/** Type a name on the open naming screen and finish it. */
async function typeName(page, name) {
  await expect.poll(() => namingScreenOpen(page), { message: 'naming screen open' }).toBe(true);
  await page.waitForTimeout(250); // the fade-in
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect.poll(() => namingScreenOpen(page), { message: 'naming screen closed' }).toBe(false);
}

test("trainer screen: the player's name and the rival's are changed on their own", async ({ page, errors }) => {
  await launch(page, 'scene:KantoWorld');
  const names = () => page.evaluate(() => {
    const { playerName, rivalName } = window.__sw.store.state.game;
    return { playerName, rivalName };
  });
  const before = await names();
  await openMenuAt(page, 'user');

  // CHANGE RIVAL'S NAME: only the rival's changes.
  await tap(page, 'ArrowDown');
  await press(page, 'z');
  await typeName(page, 'Gary');
  await expect.poll(names).toEqual({ playerName: before.playerName, rivalName: 'Gary' });

  // CHANGE NAME: the naming screen opens a second time (it used to throw on its stale backdrop).
  await tap(page, 'ArrowUp');
  await press(page, 'z');
  await typeName(page, 'Ash');
  await expect.poll(names).toEqual({ playerName: 'Ash', rivalName: 'Gary' });

  // Back on the main menu, the trainer row shows the new name.
  await press(page, 'x');
  const labels = await page.evaluate(() =>
    window.__sw.game.scene.getScene('OverworldUI').pauseMenu._activeItems().map(i => i.label));
  expect(labels).toContain('ASH');
});

test('POKéMON list: NICKNAME names the Pokémon on the card', async ({ page, errors }, info) => {
  await launch(page, 'scene:KantoWorld', { party: [{ species: 25, level: 5 }, { species: 16, level: 3 }] });
  await openMenuAt(page, 'team');

  await tap(page, 'ArrowDown');                // the second card
  await press(page, 'z');                        // its sub-menu
  const items = await page.evaluate(() =>
    window.__sw.game.scene.getScene('OverworldUI').pauseMenu.teamScreen.screen._opts.menu.map(i => i.label));
  expect(items).toEqual(['SWITCH', 'SUMMARY', 'NICKNAME', 'CANCEL']);
  await tap(page, 'ArrowDown');
  await tap(page, 'ArrowDown');
  await press(page, 'z');                        // NICKNAME
  await typeName(page, 'Birdy');

  const state = () => page.evaluate(() => {
    const s = window.__sw.game.scene.getScene('OverworldUI').pauseMenu.teamScreen.screen;
    return {
      nicknames: window.__sw.store.state.party.list.map(m => m.nickname ?? null),
      card: s.party[1]?.name, index: s.index, mode: s.mode,
    };
  });
  // The card is redrawn once the naming screen's promise settles: a frame or so after it closes.
  await expect.poll(state).toEqual({ nicknames: [null, 'Birdy'], card: 'Birdy', index: 1, mode: 'list' });
  await page.screenshot({ path: info.outputPath('team-nickname.png') });

  // The naming screen starts from the nickname; a blank name keeps it.
  await press(page, 'z');
  await tap(page, 'ArrowDown');
  await tap(page, 'ArrowDown');
  await press(page, 'z');
  await expect.poll(() => namingScreenOpen(page)).toBe(true);
  const kb = () => page.evaluate(() => window.__sw.game.scene.getScene('NamingScreen').keyboard.text);
  expect(await kb()).toBe('Birdy');
  await page.waitForTimeout(250);
  for (let i = 0; i < 5; i++) await press(page, 'Backspace');
  expect(await kb()).toBe('');
  await page.evaluate(() => window.__sw.game.scene.getScene('NamingScreen').keyboard.toOk());
  await page.keyboard.press('Enter');            // OK with nothing typed
  await expect.poll(() => namingScreenOpen(page)).toBe(false);
  expect((await state()).nicknames).toEqual([null, 'Birdy']);
});
