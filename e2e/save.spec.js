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
