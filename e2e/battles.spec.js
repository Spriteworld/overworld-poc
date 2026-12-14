import {
  test, expect, launch, teleport, face, step, player, playBattle, waitBackOnMap, waitForEvent, events, clearEvents,
  storeState, closeText, setParty, fullParty, STRONG, answerNickname, findObjects, standFacing, press, inputOn, textboxOpen,
  battleStatus, waitForMap, texts,
} from './fixtures.js';

// Battles started from the overworld, played to the end through the real BattleScenePR, and what they write back
// to the save (src/battle/applyBattleResult.js, OverworldUI._onBattleComplete).

/** Make every grass step on the current map start a battle. */
const alwaysEncounter = page => page.evaluate(() => {
  const game = window.__sw.game;
  game.scene.getScene(game.registry.get('map')).mapPlugins.encounter._encounterRate = 1;
});

/** Test map: step from (18,2) into the topGrass1 zone (area4, levels 3–6) and wait for the battle. */
async function walkIntoGrass(page) {
  await alwaysEncounter(page);
  await teleport(page, 18, 2);
  await face(page, 'right');
  await step(page, 'right').catch(() => {}); // the battle takes input away mid-step
  return waitForEvent(page, 'battle-start', { timeout: 20_000 });
}

/**
 * Command menu: FIGHT BAG / POKéMON RUN (no wrap): up and right is BAG, and its first entry is used (the only ball
 * in the bag). A move list opened by a key that landed early is closed again rather than attacking.
 */
const throwFirstBall = (s) => {
  if (s.screen === 'command') return ['ArrowUp', 'ArrowRight', 'z'];
  if (s.screen === 'fight') return ['x'];
  return ['z'];
};

/** The post-FX on the current map's camera (time-of-day tint, weather …), by name. */
const cameraFx = page => page.evaluate(() => {
  const game = window.__sw.game;
  return game.scene.getScene(game.registry.get('map')).cameras.main.postPipelines.map(p => p.name);
});

test('wild battle: a grass step starts it, winning returns to the map with the party written back', async ({ page, errors }) => {
  test.setTimeout(120_000);
  await launch(page, 'Test', { party: [STRONG] });
  const fxBefore = await cameraFx(page);
  expect(fxBefore).toContain('fx_time_overlay');
  const start = await walkIntoGrass(page);
  expect(start.battle.type).toBe('wild');
  expect(start.meta).toMatchObject({ kind: 'wild', writeBack: true });

  const end = await playBattle(page);
  expect(end.result.outcome).toBe('win');
  await waitBackOnMap(page, 'Test');
  await expect.poll(() => inputOn(page)).toBe(true);
  expect((await events(page)).map(e => e.name)).toEqual(expect.arrayContaining(['battle-complete', 'post-battle-overworld-ready']));
  // The battle's wipe comes off the map's camera, and only it: the time of day (and weather) are still there.
  expect(await cameraFx(page)).toEqual(fxBefore);
  const [lead] = (await storeState(page)).party;
  expect(lead).toMatchObject({ species: 150, level: 100, pid: 90_000 });
  expect(lead.moves.map(m => m.id ?? m.name)).not.toContain('me first'); // moves come from the Gen 3 decomp learnset
});

test('catch with a full party: the Pokémon goes to the box and the Pokédex marks it caught', async ({ page, errors }) => {
  test.setTimeout(120_000);
  await launch(page, 'Test', { party: fullParty(STRONG), bag: { master_ball: 1 } });
  await walkIntoGrass(page);

  const end = await playBattle(page, { choose: throwFirstBall });
  expect(end.result.catches?.length ?? (end.result.caught ? 1 : 0)).toBe(1);
  await answerNickname(page, 'CATCHY'); // back on the map, the catch is offered a nickname
  await waitBackOnMap(page, 'Test');

  const st = await storeState(page);
  expect(st.party).toHaveLength(6);
  const caught = st.box.at(-1);
  expect(caught).toMatchObject({ ball: 'master_ball', nickname: 'CATCHY' });
  expect(st.pokedex.entries[caught.species]).toMatchObject({ caught: true });
  expect(st.bag.pokeballs ?? []).not.toContainEqual(expect.objectContaining({ id: 'master_ball' }));
});

test('white-out: losing costs money, heals the party and sends the player to the heal location', async ({ page, errors }) => {
  test.setTimeout(150_000);
  // A Magikarp on 1 HP only knows Splash: the wild Pokémon wins.
  await launch(page, 'Test', { party: [{ species: 129, level: 2, hp: 1 }], money: 5000 });
  const before = await storeState(page);
  await walkIntoGrass(page);

  const end = await playBattle(page);
  expect(end.result.outcome).toBe('lose');
  // No Pokémon Center visited yet: the world's default (Kanto: the player's house), else the engine's fallback.
  const heal = before.healLocation ?? await page.evaluate(() => window.__sw.getGameDef().defaultHealLocation)
    ?? { map: 'KantoWorld', x: 74, y: 287 };
  await waitBackOnMap(page, heal.map, { timeout: 60_000 });
  await expect.poll(() => player(page)).toMatchObject({ x: heal.x, y: heal.y });

  const after = await storeState(page);
  expect(after.money).toBeLessThan(5000);
  expect(after.party[0].hp ?? Infinity).toBeGreaterThan(1); // party/RESTORE_ALL (a stored mon with no hp is at full HP)
});

test('level-up evolution: the EXP from a win levels Charmeleon to 36 and it evolves', async ({ page, errors }) => {
  test.setTimeout(150_000);
  await launch(page, 'Test');
  // One EXP short of level 36: the exp a fresh level-36 Charmeleon starts with, minus one. Level 35 with Slash
  // so it wins against anything in the grass (a level-18 Dratini can turn up).
  await page.evaluate(() => {
    const { store } = window.__sw;
    store.commit('party/RESET');
    store.commit('party/ADD_POKEMON', { natDexId: 5, level: 36 });
    const exp36 = store.state.party.list[0].exp;
    store.commit('party/RESET');
    store.commit('party/ADD_POKEMON', { natDexId: 5, level: 35 });
    Object.assign(store.state.party.list[0], {
      pid: 90_000, exp: exp36 - 1, moves: [{ id: 163, pp: 20, ppUps: 0 }], // slash
      ivs: { hp: 31, attack: 31, defense: 31, spAttack: 31, spDefense: 31, speed: 31 },
    });
  });
  await walkIntoGrass(page);
  const end = await playBattle(page);
  expect(end.result.outcome).toBe('win');
  expect(end.result.pendingEvolutions).toEqual([expect.objectContaining({ partyIndex: 0, species: 5, into: 6 })]);

  // EvolutionScene plays over the battle: Z moves its text on (X would cancel the morph).
  const evoRunning = () => page.evaluate(() => window.__sw.game.scene.isActive('EvolutionScene'));
  await expect.poll(evoRunning, { timeout: 15_000 }).toBe(true);
  while (await evoRunning()) {
    await page.keyboard.press('z');
    await page.waitForTimeout(250);
  }
  await waitBackOnMap(page, 'Test');
  const [mon] = (await storeState(page)).party;
  expect(mon).toMatchObject({ species: 6, level: 36 });
});

test('trainer: sight, intro text, battle, prize money, defeated flag, then post-defeat text on Z', async ({ page, errors }) => {
  test.setTimeout(150_000);
  await launch(page, 'scene:KantoSSAnneF1Room5', { party: [STRONG], money: 1000 });
  const [arthur] = await findObjects(page, 'trainer');
  const flag = `trainer_defeated_${arthur.name}`;

  // The player starts in Arthur's line of sight (2,2; he looks up from 2,6, radius 4), or walks into it.
  const intro = arthur.props['text-intro'];
  await expect.poll(async () => (await events(page, 'textbox-changedata')).some(e => e.arg === intro), { timeout: 5_000 })
    .toBe(true).catch(async () => {
      await teleport(page, arthur.x + 1, arthur.y - 3);
      await step(page, 'left').catch(() => {});
    });
  await expect.poll(async () => (await events(page, 'textbox-changedata')).map(e => e.arg)).toContain(intro);
  await closeText(page);

  const start = await waitForEvent(page, 'battle-start', { timeout: 20_000 });
  expect(start.meta).toMatchObject({ isTrainer: true });
  // Keep the engine's log: the scene drops its driver when it closes.
  await page.evaluate(() => {
    window.__swBattleLog = null;
    const grab = setInterval(() => {
      const s = window.__sw.game.scene.getScene('BattleScenePR');
      if (s?.driver?.log) { window.__swBattleLog = s.driver.log; clearInterval(grab); }
    }, 20);
  });
  const end = await playBattle(page);
  expect(end.result.outcome).toBe('win');
  expect(end.result.money).toBeGreaterThan(0);
  await waitBackOnMap(page, 'KantoSSAnneF1Room5');

  const st = await storeState(page);
  expect(st.flags[flag]).toBe(true);
  expect(st.money).toBe(1000 + end.result.money);
  // Each Pokémon he sent out is seen in the Pokédex (src/battle/seenDriver.js), none caught.
  const sentOut = await page.evaluate(() => window.__swBattleLog.all
    .filter(e => e.type === 'switch:in' && e.side === 1).map(e => Number(e.species)));
  expect(sentOut.length).toBeGreaterThan(0);
  for (const id of sentOut) expect(st.pokedex.entries[id]).toMatchObject({ seen: true, caught: false });

  // Beaten: no second battle, and Z gets the post-defeat line.
  await expect.poll(() => inputOn(page)).toBe(true);
  await clearEvents(page);
  // He walked up to the player before the battle: find his live tile.
  const pos = await page.evaluate(() => {
    const game = window.__sw.game;
    const s = game.scene.getScene(game.registry.get('map'));
    return s.gridEngine.getPosition(s.mapPlugins.trainer.trainers[0].char.config.id);
  });
  await standFacing(page, pos.x, pos.y);
  await press(page, 'z');
  expect(await waitForEvent(page, 'textbox-changedata')).toBe(arthur.props['text-post-defeat']);
  await closeText(page);
  expect(await events(page, 'battle-start')).toEqual([]);
});

test("trainer: the map trainer's in-battle lines (text-battle-start, text-mid-fight) are said in the battle", async ({ page, errors }) => {
  test.setTimeout(150_000);
  await launch(page, 'scene:KantoSSAnneF1Room5', { party: [STRONG], money: 1000 });
  // Give Arthur the lines before he reaches the player (the battle is built when he arrives).
  const team = await page.evaluate(() => {
    const game = window.__sw.game;
    const { obj } = game.scene.getScene(game.registry.get('map')).mapPlugins.trainer.trainers[0];
    const set = (name, value) => {
      const p = obj.properties.find(q => q.name === name);
      if (p) p.value = value; else obj.properties.push({ name, type: 'string', value });
    };
    set('text-battle-start', 'E2E: here I go!');
    set('text-mid-fight', 'E2E: my last one!');
    const team = obj.properties.find(q => q.name === 'trainer-pokemon').value;
    return (typeof team === 'string' ? JSON.parse(team) : team).length;
  });
  const [arthur] = await findObjects(page, 'trainer');
  await expect.poll(async () => (await texts(page)).includes(arthur.props['text-intro']), { timeout: 5_000 })
    .toBe(true).catch(async () => {
      await teleport(page, arthur.x + 1, arthur.y - 3);
      await step(page, 'left').catch(() => {});
    });
  await closeText(page);

  await waitForEvent(page, 'battle-start', { timeout: 20_000 });
  // Keep the engine's log: the scene drops its driver when it closes.
  await page.evaluate(() => {
    window.__swBattleLog = null;
    const grab = setInterval(() => {
      const s = window.__sw.game.scene.getScene('BattleScenePR');
      if (s?.driver?.log) { window.__swBattleLog = s.driver.log; clearInterval(grab); }
    }, 20);
  });
  const end = await playBattle(page);
  expect(end.result.outcome).toBe('win');
  const said = await page.evaluate(() => window.__swBattleLog.all.filter(e => e.type === 'message').map(e => e.text));
  expect(said).toContain('E2E: here I go!');
  // With more than one Pokémon he says it as he sends out his last; a one-Pokémon team says it at low HP, which a
  // one-hit KO never reaches.
  if (team > 1) expect(said).toContain('E2E: my last one!');
  expect(said.filter(t => t === 'E2E: here I go!')).toHaveLength(1);
  await waitBackOnMap(page, 'KantoSSAnneF1Room5');
});

test('Old Man tutorial: the scripted catch plays itself and leaves party, bag and Pokédex untouched', async ({ page, errors }) => {
  test.setTimeout(150_000);
  await launch(page, 'scene:KantoViridianCity', { party: [STRONG], flags: { has_pokemon: true, has_pokedex: true } });
  const before = await storeState(page);
  const trigger = (await findObjects(page, 'trigger')).find(o => o.name === 'ViridianBattleTutorialEvent');
  await teleport(page, trigger.x, trigger.y - 1);
  await step(page, 'down');
  expect(await waitForEvent(page, 'textbox-changedata')).toMatch(/show you how to\ncatch/);
  await closeText(page);

  const start = await waitForEvent(page, 'battle-start', { timeout: 20_000 });
  expect(start.meta).toMatchObject({ writeBack: false });
  const end = await playBattle(page, { choose: () => [] }); // nothing to press: the tutorial plays itself
  expect(end.result.scripted).toBe(true);
  // The trigger's script still holds input after the battle (it shows one more text), so wait for the scene to
  // close rather than for the map to take input.
  await expect.poll(() => battleStatus(page), { timeout: 30_000 }).toBeNull();
  await expect.poll(async () => (await events(page, 'textbox-changedata')).map(e => e.arg))
    .toContain("And that's how you catch\na POKéMON!");
  await closeText(page);

  const after = await storeState(page);
  expect(after.flags.seen_battle_tutorial).toBe(true);
  expect(after.party).toEqual(before.party);
  expect(after.box).toEqual(before.box);
  expect(after.bag).toEqual(before.bag);
  expect(after.pokedex).toEqual(before.pokedex);
});

test('nuzlocke: the first catch in a zone sets its flag, and the next battle there cannot catch', async ({ page, errors }) => {
  test.setTimeout(180_000);
  await launch(page, 'Test', { party: [STRONG], bag: { master_ball: 2 }, gameDef: { gameMode: 'nuzlocke' } });
  const first = await walkIntoGrass(page);
  expect(first.meta.nuzlockeFlag).toBe('nuzlocke_caught_area4_grass');
  const end = await playBattle(page, { choose: throwFirstBall });
  expect(end.result.catches, JSON.stringify({ outcome: end.result.outcome, turns: end.result.turns, screens: [...end.screens] })).toHaveLength(1);
  await answerNickname(page);
  await waitBackOnMap(page, 'Test');
  expect((await storeState(page)).flags.nuzlocke_caught_area4_grass).toBe(true);

  await expect.poll(() => inputOn(page)).toBe(true);
  await clearEvents(page);
  await alwaysEncounter(page); // the map's encounter plugin was rebuilt when the battle returned to it
  await teleport(page, 22, 3);
  await step(page, 'right').catch(() => {});
  const second = await waitForEvent(page, 'battle-start', { timeout: 20_000 });
  expect(second.battle.options).toMatchObject({ canCatch: false });
  expect(second.meta.nuzlockeFlag).toBeNull();
  const end2 = await playBattle(page);
  expect(end2.result.outcome).toBe('win');
  await waitBackOnMap(page, 'Test');
  expect((await storeState(page)).box).toHaveLength(0);
});

test('overworld encounter: walking into a visible wild Pokémon starts its battle, and it is gone afterwards', async ({ page, errors }) => {
  test.setTimeout(150_000);
  await launch(page, 'Test', { party: [STRONG], gameDef: { owEncounters: true } });
  // The plugin places its Pokémon when the map is created: restart the map with owEncounters on, every grass
  // tile populated (map-settings ow-encounter-rate 100) and the hidden grass encounters off.
  await page.evaluate(() => {
    const game = window.__sw.game;
    const s = game.scene.getScene(game.registry.get('map'));
    game.cache.tilemap.get(s.config.mapName).data.properties
      .find(p => p.name === 'map-settings').value['ow-encounter-rate'] = 100;
    s.scene.restart();
  });
  await page.waitForTimeout(300);
  await waitForMap(page, 'Test');
  await page.evaluate(() => {
    const game = window.__sw.game;
    game.scene.getScene(game.registry.get('map')).mapPlugins.encounter._encounterRate = 0;
  });

  // Hold every visible Pokémon still and pick one with a free tile beside it to step in from.
  const target = await page.evaluate(() => {
    const game = window.__sw.game;
    const s = game.scene.getScene(game.registry.get('map'));
    const ge = s.gridEngine;
    const ow = s.mapPlugins.overworld_encounter;
    const live = ow._active.filter(a => a.geId && ge.hasCharacter(a.geId));
    for (const a of live) ge.stopMovement(a.geId);
    const taken = new Set(live.map(a => { const p = ge.getPosition(a.geId); return `${p.x},${p.y}`; }));
    const dirs = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }; // step dir → offset of the start tile
    for (const a of live) {
      const p = ge.getPosition(a.geId);
      for (const [dir, [dx, dy]] of Object.entries(dirs)) {
        const from = { x: p.x + dx, y: p.y + dy };
        if (!taken.has(`${from.x},${from.y}`) && !ge.isBlocked(from, ge.getCharLayer('player'))) {
          return { id: a.geId, species: a.wild.mon.species, at: p, from, dir, count: live.length };
        }
      }
    }
    return null;
  });
  expect(target, 'a visible wild Pokémon with a free tile next to it').toBeTruthy();

  await teleport(page, target.from.x, target.from.y);
  await step(page, target.dir).catch(() => {}); // the battle takes input away mid-step
  const start = await waitForEvent(page, 'battle-start', { timeout: 20_000 });
  expect(start.meta).toMatchObject({ kind: 'wild' });
  const end = await playBattle(page);
  expect(end.result.outcome).toBe('win');
  await waitBackOnMap(page, 'Test');

  const after = await page.evaluate((id) => {
    const game = window.__sw.game;
    const s = game.scene.getScene(game.registry.get('map'));
    return { onGrid: s.gridEngine.hasCharacter(id), active: s.mapPlugins.overworld_encounter._active.some(a => a.geId === id) };
  }, target.id);
  expect(after).toEqual({ onGrid: false, active: false });
});
