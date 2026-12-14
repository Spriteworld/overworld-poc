import { test, expect, launch, press, tap } from './fixtures.js';

// The pause menu's POKéDEX (src/objects/menus/PokedexScreen.js): the list has focus until Z on an entry gives its
// pages focus; X gives it back, then leaves.

const dex = page => page.evaluate(() => {
  const menu = window.__sw.game.scene.getScene('OverworldUI').pauseMenu;
  const s = menu.pokedexScreen;
  return { screen: menu._currentScreen, focus: s.focus, cursor: s.cursor, page: s.page, scroll: s.scroll, scrollMax: s._scrollMax };
});

async function openPokedex(page) {
  await press(page, 'Enter');
  const ui = () => page.evaluate(() => window.__sw.game.scene.getScene('OverworldUI').pauseMenu._activeItems().map(i => i.key));
  await expect.poll(ui).toContain('pokedex');
  const idx = (await ui()).indexOf('pokedex');
  for (let i = 0; i < idx; i++) await tap(page, 'ArrowDown');
  await tap(page, 'z');
  await expect.poll(async () => (await dex(page)).screen).toBe('pokedex');
}

test('Z on an entry gives its pages focus: ◄► change the page, ▲▼ scroll a long one; X back to the list, then out', async ({ page, errors }) => {
  await launch(page, 'scene:KantoViridianCity', { flags: { has_pokemon: true, has_pokedex: true } });
  // Chansey (113) has more level-up moves than the MOVES page holds. Caught: MOVES shows only for a caught species.
  await page.evaluate(() => window.__sw.store.commit('pokedex/CATCH', 113));
  await openPokedex(page);
  await page.evaluate(() => {
    const s = window.__sw.game.scene.getScene('OverworldUI').pauseMenu.pokedexScreen;
    s.cursor = s.entries.findIndex(e => e.nat_dex_id === 113);
    s.rebuild();
  });
  const start = await dex(page);
  expect(start.focus).toBe('list');

  // The list's keys: ◄► don't change the page.
  await tap(page, 'ArrowRight');
  expect((await dex(page)).page).toBe(0);

  await tap(page, 'z');
  await expect.poll(async () => (await dex(page)).focus).toBe('entry');
  for (let i = 0; i < 2; i++) await tap(page, 'ArrowRight');
  await expect.poll(async () => (await dex(page)).page).toBe(2); // MOVES
  const moves = await dex(page);
  expect(moves.scrollMax).toBeGreaterThan(0);

  await tap(page, 'ArrowDown');
  await expect.poll(async () => (await dex(page)).scroll).toBe(1);
  expect((await dex(page)).cursor).toBe(start.cursor); // ▼ scrolled the page, not the list

  await tap(page, 'x');
  await expect.poll(async () => (await dex(page)).focus).toBe('list');
  await tap(page, 'ArrowDown');
  await expect.poll(async () => (await dex(page)).cursor).toBe(start.cursor + 1);

  await tap(page, 'x');
  await expect.poll(async () => (await dex(page)).screen).toBe(null);
  await press(page, 'Escape');
  expect(errors).toEqual([]);
});
