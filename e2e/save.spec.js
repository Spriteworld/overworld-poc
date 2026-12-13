import { test, expect, launch, waitForMap } from './fixtures.js';

// Saving and continuing. The harness runs in test mode, where saveGame writes nothing, so these tests write the
// save slot themselves (each test has its own browser storage) and then continue it the way the title screen does.

test('continue: a map entered by a warp variant comes back with that variant', async ({ page, errors }) => {
  // Oak catches the player on Route 1 and warps them into the lab with variant `oak_gives_mon`; the lab's
  // scripts branch on it (if_variant).
  await launch(page, 'scene:KantoProfessorLab');
  await page.evaluate(() => {
    const { store, getGameDef } = window.__sw;
    const g = store.state.game;
    localStorage.setItem('sw_game_slot1', JSON.stringify({
      saveFormat: 2, seed: g.seed, playerName: 'TEST', currentMap: 'KantoProfessorLab',
      playerTile: { x: 6, y: 5, charLayer: 'ground' }, gameFlags: g.gameFlags, mapVars: {},
      mapVariant: 'oak_gives_mon', gameDef: getGameDef(),
    }));
    store.commit('game/SET_MAP_VARIANT', null);
    window.__sw.game.scene.getScene('TitleScreen')._continueSlot(1);
  });
  await waitForMap(page, 'KantoProfessorLab');
  await expect.poll(() => page.evaluate(() => {
    const s = window.__sw.game.scene.getScene('KantoProfessorLab');
    return { variant: s.config.variant ?? null, saved: window.__sw.store.state.game.mapVariant };
  })).toEqual({ variant: 'oak_gives_mon', saved: 'oak_gives_mon' });
});

// The real boot (index.html, not test mode), where no world is loaded until a save names one. The bag resolves
// saved items against the world's registered ones, so the world must load first: boot loads the active slot's
// world before Preload loads that save, and Continue loads the slot's world before the slot.
for (const active of [1, 2]) {
  const when = active === 1 ? 'at boot and on Continue' : 'on Continue of a slot other than the active one';
  test(`a saved bag keeps its items ${when}`, async ({ page }) => {
    const warnings = [];
    page.on('console', m => { if (m.text().includes('[bag/LOAD]')) warnings.push(m.text()); });
    await page.addInitScript((activeSlot) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      window.__sw = {}; // PhaserGame.vue puts the game here
      localStorage.setItem('sw_active_slot', String(activeSlot));
      localStorage.setItem('sw_game_slot1', JSON.stringify({
        saveFormat: 2, seed: 1, playerName: 'TEST', currentMap: 'KantoPalletTown',
        playerTile: { x: 5, y: 8, charLayer: 'ground' }, gameFlags: {}, mapVars: {},
      }));
      localStorage.setItem('sw_bag_slot1', JSON.stringify({
        items: [], medicine: [{ id: 'potion', label: 'Potion', quantity: 2 }],
        pokeballs: [{ id: 'poke_ball', label: 'Poké Ball', quantity: 5 }], tms: [], keyItems: [],
      }));
    }, active);
    await page.goto('/');
    const bag = () => page.evaluate(() => {
      const s = document.querySelector('#app')?.__vue_app__?.config.globalProperties.$store;
      return s && [...s.state.bag.medicine, ...s.state.bag.pokeballs].map(e => `${e.id} x${e.quantity}`);
    });
    const saved = ['potion x2', 'poke_ball x5'];
    await expect.poll(() => page.evaluate(() => !!window.__sw.game?.scene.isActive('TitleScreen')), { timeout: 60_000 }).toBe(true);
    if (active === 1) expect(await bag()).toEqual(saved);

    await page.evaluate(() => window.__sw.game.scene.getScene('TitleScreen')._continueSlot(1));
    await expect.poll(() => page.evaluate(() => window.__sw.game.registry.get('map')), { timeout: 60_000 }).toBe('KantoPalletTown');
    expect(await bag()).toEqual(saved);
    expect(warnings).toEqual([]);
  });
}
