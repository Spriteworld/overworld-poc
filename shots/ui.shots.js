import fs from 'node:fs';
import path from 'node:path';
import {
  test, expect, launch, press, closeText, textboxOpen, inputOn, waitForBattleInput, battleStatus, playBattle,
  waitBackOnMap, STRONG,
} from '../e2e/fixtures.js';
import { THEMES, ALL_THEMES, SCALES, VIEWPORTS, SCREENS, OUT_DIR, wanted, scaleDir } from './options.js';

// ─── UI screenshots: every screen × window theme × UI scale × window size ───
// npm run shots:ui (playwright.shots.config.js); docs/Screenshots.md. Each test plays one combination on the
// Test map through real key presses and saves PNGs of the game canvas:
//
//   <OUT_DIR>/<viewport>/<theme>/scale-<s>/NN-<screen>.png   overworld UI (pause menu and its screens, textbox, …)
//   <OUT_DIR>/<viewport>/<theme>/battle/NN-<screen>.png      battle and evolution (themed, but the UI scale
//                                                            option doesn't reach them)
//   <OUT_DIR>/<viewport>/title/NN-<screen>.png               title screen (neither themed nor scaled)
//
// A screen that fails is recorded and the run goes on to the next one; the test fails at the end with the list.
// shots/gallery.mjs then writes <OUT_DIR>/index.html, every combination side by side.

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.resolve(ROOT, OUT_DIR);

// ─── The save the screens show ──────────────────────────────────────────────

const BULBASAUR_SLOT = 1;
const PARTY = [
  { ...STRONG, nickname: 'MEWTWO' },
  { species: 1, level: 16 },       // evolves (the evolution screens)
  { species: 25, level: 22 },
  { species: 94, level: 40 },
  { species: 131, level: 35 },
  { species: 6, level: 50 },
];
const BOX = [16, 19, 129];
// Kanto registers no TMs and files its HMs as key items, so the TMs & HMs pocket shows empty.
const BAG = {
  escape_rope: 2, repel: 4, potion: 5, super_potion: 3, antidote: 2, rare_candy: 3, poke_ball: 12, great_ball: 4,
  bicycle: 1, hm01_cut: 1,
};
const SEEN = [1, 2, 3, 4, 7, 10, 16, 19, 25, 129, 131, 150];

async function setUp(page, { theme, scale }) {
  await launch(page, 'Test', {
    flags: { has_pokemon: true, has_pokedex: true }, bag: BAG, money: 3456,
  });
  await page.evaluate(({ party, box, seen, theme, scale }) => {
    const { store, game } = window.__sw;
    store.commit('party/RESET');
    store.state.party.list.splice(0);
    box.forEach((species) => {
      store.commit('party/ADD_POKEMON', { natDexId: species, level: 5 });
      store.commit('party/MOVE_TO_BOX', { slot: 0 });
    });
    party.forEach(({ species, level, ...fields }, i) => {
      store.commit('party/ADD_POKEMON', { natDexId: species, level });
      Object.assign(store.state.party.list[i], { pid: 90_000 + i }, fields);
    });
    for (const id of seen) store.commit('pokedex/SEE', id);
    for (const id of seen.slice(0, 6)) store.commit('pokedex/CATCH', id);
    store.commit('bag/REGISTER_ITEM', 'bicycle');
    // A quest on the go: the pause screen's tracker and the QUEST LOG.
    store.commit('quests/START', { id: 'oaks_parcel' });
    store.commit('game/SET_WINDOW_THEME', theme);
    game.events.emit('window-theme-change', theme);
    store.commit('game/SET_UI_SCALE', scale);
    game.events.emit('ui-scale-change', scale);
    // Same look on every run: daytime, no map-name toast, no wild Pokémon wandering the map.
    game.config.debug.forceTimeOfDay = 'day';
    game.config.debug.toasts = false;
    game.config.debug.noEncounters = true;
    const wild = game.scene.getScene(game.registry.get('map'))?.mapPlugins?.overworld_encounter;
    if (wild) {
      wild._pending = [];
      for (const spawn of [...wild._active]) wild._removeSpawn(spawn);
    }
    game.scene.getScene('OverworldUI')?.toast?.hide();
  }, { party: PARTY, box: BOX, seen: SEEN, theme, scale });
  await page.waitForTimeout(500);
}

// ─── Capture ────────────────────────────────────────────────────────────────

/** An error in a line: the message and, for an expect, what it got. The stack line is in the step. */
function brief(err) {
  const lines = String(err.message).replace(/\x1b\[[0-9;]*m/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  const at = String(err.stack).split('\n').find(l => l.includes('ui.shots.js'))?.match(/:(\d+):\d+\)?$/)?.[1];
  return [lines[0], ...lines.filter(l => /^(Expected|Received)/.test(l))].join(' ') + (at ? ` (line ${at})` : '');
}

/** A run over one folder: numbered shots, and screens that failed. */
function shooter(page, dir) {
  fs.mkdirSync(dir, { recursive: true });
  // A full run starts the folder afresh; a SHOTS_SCREENS run only replaces its own files.
  if (SCREENS.length === 0) for (const f of fs.readdirSync(dir)) if (f.endsWith('.png')) fs.rmSync(path.join(dir, f));
  const failures = [];
  return {
    failures,
    /** Save the game canvas as NN-name.png once it has settled. */
    async shot(n, name, settleMs = 350) {
      await page.waitForTimeout(settleMs);
      const clip = await page.evaluate(() => {
        const r = window.__sw.game.canvas.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      await page.screenshot({ path: path.join(dir, `${String(n).padStart(2, '0')}-${name}.png`), clip });
    },
    /** Run one screen's steps when SHOTS_SCREENS wants it; on failure note it and get back to the map. */
    async screen(name, fn, recover) {
      if (!wanted(name)) return;
      try {
        await fn();
      } catch (err) {
        failures.push(`${name}: ${brief(err)}`);
      }
      try {
        await recover?.();
      } catch (err) {
        failures.push(`${name} (closing): ${brief(err)}`);
      }
    },
  };
}

// ─── Overworld UI ───────────────────────────────────────────────────────────

const ui = (page, fn, arg) => page.evaluate(([src, arg]) => {
  // eslint-disable-next-line no-new-func
  return new Function('ui', 'store', 'arg', src)(window.__sw.game.scene.getScene('OverworldUI'), window.__sw.store, arg);
}, [fn, arg]);

const menuScreen = page => ui(page, 'return ui.pauseMenu.visible ? (ui.pauseMenu._currentScreen ?? "main") : null');
// A closed prompt can stay referenced by `_activeChoicePrompt`; its menu is destroyed then.
const PROMPT_OPEN = '!!ui._activeChoicePrompt?._menu?.active';
const hasPrompt = page => ui(page, `return ${PROMPT_OPEN}`);

/** The labels of the open choice prompt, or null. */
const promptLabels = page => ui(page, `return ${PROMPT_OPEN}
  ? ui._activeChoicePrompt._choices.map(c => (typeof c === 'string' ? c : c.label)) : null`);

/**
 * Press Z through text until a prompt offering `label` is open. Z is pressed only while the textbox waits for it
 * (`_closeOnce`): it closes a moment after the press, and a second Z in that moment would land on the next menu.
 */
async function readUntilPrompt(page, label) {
  for (let i = 0; i < 60; i++) {
    const labels = await promptLabels(page);
    if (labels?.includes(label)) return;
    if (labels) throw new Error(`a prompt without ${label}: ${labels.join(', ')}`);
    if (await ui(page, 'return !!ui.textbox._closeOnce')) await press(page, 'z');
    await page.waitForTimeout(100);
  }
  throw new Error(`no prompt with ${label}`);
}

/** Close whatever is open (menus, prompts, the shop, the PC, text) until the player can move again. */
async function backToMap(page) {
  let s;
  for (let i = 0; i < 40; i++) {
    s = await ui(page, `return {
      menu: ui.pauseMenu.visible, text: !!ui.textbox?._bg?.visible, prompt: ${PROMPT_OPEN},
      shop: !!ui._shopMenu, pc: !!ui._pcMenu, input: ui.registry.get('player_input') !== false,
    }`);
    if (!s.menu && !s.text && !s.prompt && !s.shop && !s.pc && s.input) return;
    // Held for 200 ms, not press()'s 80: with three 1080p canvases rendering at once a frame can outlast a short
    // press, and the game never sees it.
    if (s.menu) await ui(page, 'ui.pauseMenu.close()');
    else if (s.text && !s.prompt && !s.shop) await press(page, 'z', 200);
    else await press(page, 'x', 200);
    await page.waitForTimeout(120);
  }
  throw new Error(`could not get back to the map: ${JSON.stringify(s)}`);
}

/** Open the pause menu (Enter), then a main-menu entry by key (arrows and Z), as a player would. */
async function openMenu(page, key = null) {
  await backToMap(page);
  await press(page, 'Enter');
  await expect.poll(() => menuScreen(page)).toBe('main');
  if (!key) return;
  const idx = await ui(page, 'return ui.pauseMenu._activeItems().findIndex(i => i.key === arg)', key);
  if (idx < 0) throw new Error(`no "${key}" in the pause menu`);
  for (let i = 0; i < idx; i++) await press(page, 'ArrowDown');
  await press(page, 'z');
  await expect.poll(() => menuScreen(page)).toBe(key);
}

/** Press a key and wait for a value read from the page to change (a tab, a cursor). */
async function pressUntilChanged(page, key, read) {
  const before = await read();
  await press(page, key);
  await expect.poll(read).not.toEqual(before);
  return read();
}

/** Run a one-off script (ScriptRunner) on the map, as a map object would. */
const runScript = (page, commands) => page.evaluate(async (commands) => {
  const { default: ScriptRunner } = await import('/src/scriptrunner/index.js');
  const g = window.__sw.game;
  new ScriptRunner(g.scene.getScene(g.registry.get('map')), commands).run();
}, commands);

async function overworldScreens(page, s) {
  const back = () => backToMap(page);

  await s.screen('textbox', async () => {
    await page.evaluate(() => window.__sw.game.events.emit('textbox-changedata',
      'Welcome to the world of POKéMON! This text box is the one every sign, NPC and script uses.'));
    await expect.poll(() => textboxOpen(page)).toBe(true);
    await s.shot(1, 'textbox', 600);
    // Not closeText: it gives one Z 2 s to turn the page, and with three 1080p canvases rendering at once a frame
    // can outlast the 80 ms press, so the press is missed. backToMap presses until the box is gone.
    await backToMap(page);
  }, back);

  await s.screen('yes-no', async () => {
    await runScript(page, [{ cmd: 'yes_no', text: 'Would you like to save the game?', yes: [], no: [] }]);
    await expect.poll(() => hasPrompt(page)).toBe(true);
    await s.shot(2, 'yes-no');
  }, back);

  await s.screen('toast', async () => {
    await ui(page, `ui.game.config.debug.toasts = true; ui.toast.showMessage('BICYCLE registered to Backspace!')`);
    await s.shot(3, 'toast', 500);
    await ui(page, `ui.game.config.debug.toasts = false; ui.toast.hide()`);
  }, back);

  await s.screen('menu', async () => {
    await openMenu(page);
    await s.shot(4, 'menu');
  }, back);

  await s.screen('pokedex', async () => {
    await openMenu(page, 'pokedex');
    await s.shot(5, 'pokedex');
    // Z gives the first entry (seen) focus; then its detail pages, until they come round again.
    const focus = () => ui(page, 'return ui.pauseMenu.pokedexScreen.focus');
    await pressUntilChanged(page, 'z', focus);
    const tab = () => ui(page, 'return ui.pauseMenu.pokedexScreen.page');
    for (let t = 1; t < 6; t++) {
      if (await pressUntilChanged(page, 'ArrowRight', tab) === 0) break;
      await s.shot(5, `pokedex-tab${t}`);
    }
  }, back);

  await s.screen('team', async () => {
    await openMenu(page, 'team');
    await s.shot(6, 'team');
    // battle's shared PartyScreen: Z on a card opens SWITCH / SUMMARY / CANCEL; SUMMARY shows its pages.
    const mode = () => ui(page, 'return ui.pauseMenu.teamScreen.screen?.mode');
    await press(page, 'z');
    await expect.poll(mode).toBe('menu');
    await s.shot(7, 'team-submenu');
    await press(page, 'ArrowDown'); // SUMMARY
    await press(page, 'z');
    await expect.poll(mode).toBe('summary');
    const page_ = () => ui(page, 'return ui.pauseMenu.teamScreen.screen.summary.page');
    for (let t = 0; t < 3; t++) {
      if (t > 0 && await pressUntilChanged(page, 'ArrowRight', page_) === 0) break;
      await s.shot(8, `team-summary-${await page_()}`);
    }
  }, back);

  const BAG_TABS = ['items', 'medicine', 'pokeballs', 'tms', 'keyItems'];
  await s.screen('bag', async () => {
    await openMenu(page, 'bag');
    const tab = () => ui(page, 'return ui.pauseMenu.bagScreen.tabs.tab');
    for (let t = 0; t < BAG_TABS.length; t++) {
      if (t > 0) await pressUntilChanged(page, 'ArrowRight', tab);
      await s.shot(9, `bag-${BAG_TABS[t]}`);
    }
    // Key Items is the last tab: Z on the BICYCLE opens USE / REGISTER / CANCEL.
    await press(page, 'z');
    await expect.poll(() => ui(page, 'return ui.pauseMenu.bagScreen._subMenu')).toBe(true);
    await s.shot(10, 'bag-key-item-menu');
  }, back);

  await s.screen('bag-team-pick', async () => {
    await openMenu(page, 'bag');
    // RARE CANDY, wherever its pocket is: Z on it asks which Pokémon.
    const where = await ui(page, `
      const tabs = ${JSON.stringify(BAG_TABS)};
      for (let t = 0; t < tabs.length; t++) {
        const i = (store.state.bag[tabs[t]] ?? []).findIndex(e => e.id === 'rare_candy');
        if (i >= 0) return { t, i };
      }
      return null`);
    if (!where) throw new Error('no RARE CANDY in the bag');
    const tab = () => ui(page, 'return ui.pauseMenu.bagScreen.tabs.tab');
    for (let t = 0; t < where.t; t++) await pressUntilChanged(page, 'ArrowRight', tab);
    for (let i = 0; i < where.i; i++) await press(page, 'ArrowDown');
    await press(page, 'z');
    await expect.poll(() => menuScreen(page)).toBe('bag-team-pick');
    await s.shot(11, 'bag-team-pick');
  }, back);

  // OPTION opens with the cursor on its tab strip: ◄► step through the tabs.
  const OPTION_TABS = ['game', 'battle', 'graphics', 'sound'];
  await s.screen('option', async () => {
    await openMenu(page, 'option');
    const tab = () => ui(page, 'return ui.pauseMenu.optionScreen.tabs.tab');
    for (let t = 0; t < OPTION_TABS.length; t++) {
      if (t > 0) await pressUntilChanged(page, 'ArrowRight', tab);
      await s.shot(13, `option-${OPTION_TABS[t]}`);
    }
  }, back);

  // QUEST LOG opens on ACCEPTED, the cursor on its first quest: Z opens it, X goes back, ► is COMPLETED.
  await s.screen('quests', async () => {
    await openMenu(page, 'quests');
    await s.shot(26, 'quests-accepted');
    const detail = () => ui(page, 'return ui.pauseMenu.questLogScreen.detail');
    await pressUntilChanged(page, 'z', detail);
    await s.shot(26, 'quests-detail');
    await pressUntilChanged(page, 'x', detail);
    await pressUntilChanged(page, 'ArrowRight', () => ui(page, 'return ui.pauseMenu.questLogScreen.tabs.tab'));
    await s.shot(26, 'quests-completed');
  }, back);

  for (const [n, key] of [[12, 'user'], [14, 'online'], [15, 'debug']]) {
    await s.screen(key, async () => {
      const present = await ui(page, 'return ui.pauseMenu._activeItems().some(i => i.key === arg)', key);
      if (!present) return; // DEBUG only shows with VITE_DEBUG
      await openMenu(page, key);
      await s.shot(n, key);
    }, back);
  }

  await s.screen('shop', async () => {
    await backToMap(page);
    await runScript(page, [{ cmd: 'open_shop' }]);
    await expect.poll(() => hasPrompt(page)).toBe(true);
    await s.shot(16, 'shop-prompt');
    await press(page, 'z'); // BUY
    await expect.poll(() => ui(page, 'return ui._shopMenu?._phase ?? null')).toBe('browse');
    await s.shot(17, 'shop');
    await press(page, 'z'); // the first item: how many?
    await expect.poll(() => ui(page, 'return ui._shopMenu?._phase ?? null')).not.toBe('browse');
    await s.shot(18, 'shop-quantity');
  }, back);

  await s.screen('pc-items', async () => {
    // The bedroom PC: ITEM STORAGE, its menu, the DEPOSIT ITEM list and HOW MANY.
    await backToMap(page);
    await page.evaluate(() => window.__sw.game.events.emit('computer-open', { type: 'personalComputer' }));
    await readUntilPrompt(page, 'ITEM STORAGE'); // after "… booted up the PC."
    await s.shot(19, 'pc-player');
    await press(page, 'z'); // ITEM STORAGE
    await readUntilPrompt(page, 'DEPOSIT ITEM');
    await s.shot(20, 'pc-item-storage');
    await press(page, 'ArrowDown');
    await press(page, 'z'); // DEPOSIT ITEM
    await readUntilPrompt(page, 'CANCEL');
    await s.shot(21, 'pc-deposit-item');
    await press(page, 'z'); // the first item: how many?
    await expect.poll(() => ui(page, `return !!ui._pcMenu?._prompt && !(${PROMPT_OPEN})`)).toBe(true);
    await s.shot(22, 'pc-quantity');
  }, back);

  await s.screen('pc-storage', async () => {
    // The Pokémon Center PC: which PC, the storage system, WITHDRAW (a party slot free for it).
    await backToMap(page);
    await ui(page, 'if (store.state.party.list.length >= 6) store.commit("party/MOVE_TO_BOX", { slot: 5 })');
    await page.evaluate(() => window.__sw.game.events.emit('computer-open', { type: 'pokecenterComputer' }));
    await readUntilPrompt(page, 'LOG OFF'); // after "… booted up the PC."
    await s.shot(23, 'pc-center');
    await press(page, 'z'); // SOMEONE'S PC, then "Accessed…" and "…opened." to read
    await readUntilPrompt(page, 'WITHDRAW POKéMON');
    await s.shot(24, 'pc-storage');
    await press(page, 'z'); // WITHDRAW POKéMON (the box)
    await readUntilPrompt(page, 'CANCEL');
    await s.shot(25, 'pc-withdraw');
  }, async () => {
    await back();
    // Put the party back as it was for the next screens.
    await ui(page, 'if (store.state.party.list.length < 6 && store.state.party.box.length > 3) store.commit("party/WITHDRAW_FROM_BOX", { index: store.state.party.box.length - 1 })');
  });
}

// ─── Battle and evolution ───────────────────────────────────────────────────

const screenIs = (page, want) => expect.poll(async () => (await battleStatus(page))?.screen ?? null).toBe(want);

async function battleScreens(page, s) {
  await s.screen('battle', async () => {
    await runScript(page, [{ cmd: 'start_battle', type: 'wild', team: [{ species: 'Pidgey', level: 12 }] }]);
    expect((await waitForBattleInput(page, { timeout: 60_000 })).screen).toBe('command');
    await s.shot(1, 'battle-command', 600);
    await press(page, 'z');
    await screenIs(page, 'fight');
    await s.shot(2, 'battle-fight');
    await press(page, 'x');
    await screenIs(page, 'command');
    await press(page, 'ArrowRight');
    await press(page, 'z');
    await screenIs(page, 'bag');
    await s.shot(3, 'battle-bag');
    await press(page, 'x');
    await screenIs(page, 'command');
    await press(page, 'ArrowLeft');
    await press(page, 'ArrowDown');
    await press(page, 'z');
    await screenIs(page, 'party');
    await s.shot(4, 'battle-party');
    await press(page, 'x');
    await screenIs(page, 'command');
    // A move: the message box while the turn plays.
    await press(page, 'ArrowUp');
    await press(page, 'z');
    await screenIs(page, 'fight');
    await press(page, 'z');
    await expect.poll(async () => (await battleStatus(page))?.phase ?? 'ended').not.toBe('input');
    await s.shot(5, 'battle-message', 700);
    await playBattle(page);
    await waitBackOnMap(page);
  });

  await s.screen('evolution', async () => {
    const evo = () => page.evaluate(() => {
      const sc = window.__sw.game.scene.getScene('EvolutionScene');
      return sc?.sys.isActive() ? sc.state : null;
    });
    await page.evaluate(pid => window.__sw.game.events.emit('overworld-item-result', { pid, readyToEvolve: 2 }),
      90_000 + BULBASAUR_SLOT);
    await expect.poll(evo, { timeout: 30_000 }).toBe('intro');
    await s.shot(6, 'evolution-intro', 800);
    await press(page, 'z');
    await expect.poll(evo).toBe('morph');
    await s.shot(7, 'evolution-morph', 1500);
    await press(page, 'x');
    await expect.poll(evo).toBe('cancelled');
    await s.shot(8, 'evolution-cancelled', 500);
    await press(page, 'z');
    await expect.poll(evo).toBe(null);
  });
}

// ─── Title screen ───────────────────────────────────────────────────────────

async function titleScreens(page, s) {
  await s.screen('title', async () => {
    await page.keyboard.press('F1');
    const title = () => page.evaluate(() => {
      const t = window.__sw.game.scene.getScene('TitleScreen');
      return t?.sys.isActive() ? { state: t._state, cursor: t._cursorIdx } : null;
    });
    await expect.poll(async () => (await title())?.state, { timeout: 20_000 }).toBe('idle');
    await s.shot(1, 'title', 800);
    await press(page, 'z');
    await expect.poll(async () => (await title()).state).toBe('mainMenu');
    await s.shot(2, 'title-menu');
    await press(page, 'ArrowDown');
    await press(page, 'ArrowDown'); // OPTIONS
    await press(page, 'z');
    await expect.poll(async () => (await title()).state).toBe('options');
    await s.shot(3, 'title-options');
  });
}

// ─── The tests: one per combination ─────────────────────────────────────────

const done = (s) => expect(s.failures, 'screens that could not be captured').toEqual([]);

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const theme of THEMES) {
      for (const scale of SCALES) {
        test(`${theme} @ ×${scale}: overworld UI`, async ({ page }) => {
          test.setTimeout(240_000);
          await setUp(page, { theme, scale });
          if (theme === THEMES[0] && scale === SCALES[0] && !process.env.SHOTS_THEMES) {
            const known = await page.evaluate(async () => {
              const { windowThemeChoices } = await import('/src/utilities/windowTheme.js');
              return windowThemeChoices().filter(k => k !== 'auto');
            });
            expect(known.filter(k => !ALL_THEMES.includes(k)), 'themes missing from shots/options.js ALL_THEMES')
              .toEqual([]);
          }
          const s = shooter(page, path.join(OUT, vp.name, theme, scaleDir(scale)));
          await overworldScreens(page, s);
          done(s);
        });
      }

      test(`${theme}: battle and evolution`, async ({ page }) => {
        test.setTimeout(240_000);
        await setUp(page, { theme, scale: 1 });
        const s = shooter(page, path.join(OUT, vp.name, theme, 'battle'));
        await battleScreens(page, s);
        done(s);
      });
    }

    test('title screen', async ({ page }) => {
      test.setTimeout(120_000);
      await setUp(page, { theme: 'auto', scale: 1 });
      const s = shooter(page, path.join(OUT, vp.name, 'title'));
      await titleScreens(page, s);
      done(s);
    });
  });
}
