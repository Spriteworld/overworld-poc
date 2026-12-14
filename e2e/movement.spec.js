import {
  test, expect, launch, findObjects, standFacing, step, teleport, face, player, isFree, waitForMap, mapKey,
  trackPlayer, trail, waitIdle, tilesWith, inputOn,
} from './fixtures.js';

// Interactions the player walks into: warps, ledges, spin and ice tiles, grass, and the map's static effects.

const settle = page => expect.poll(async () => (await player(page)).state, { timeout: 10_000 }).toBe('idle');

test('warp: stepping onto a door loads the target map at its warp location', async ({ page, errors }) => {
  await launch(page, 'scene:KantoHeroHouseF2');
  const [warp] = await findObjects(page, 'warp');
  const stood = await standFacing(page, warp.x, warp.y);
  await page.keyboard.down({ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[stood.dir]);
  await expect.poll(() => mapKey(page), { timeout: 20_000 }).toBe(warp.props.warp);
  await page.keyboard.up({ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[stood.dir]);
  await waitForMap(page, warp.props.warp);
  // The player stands on the named warp location in the new map.
  const [loc] = (await findObjects(page, 'warpLocation')).filter(o => o.name === warp.props['warp-location']);
  expect(await player(page)).toMatchObject({ x: loc.x, y: loc.y });
  await expect.poll(() => inputOn(page)).toBe(true);
});

test.describe('Test map tiles', () => {
  test.beforeEach(async ({ page }) => { await launch(page, 'Test'); });

  test('ledge: walking off it jumps two tiles; it cannot be climbed back', async ({ page, errors }) => {
    const ledges = await tilesWith(page, 'sw_jump');
    // A ledge in a horizontal run, with walkable ground above it and below it.
    let pick = null;
    for (const l of ledges) {
      if (!ledges.some(o => o.y === l.y && Math.abs(o.x - l.x) === 1)) continue;
      if (await isFree(page, l.x, l.y - 1) && await isFree(page, l.x, l.y + 1)) { pick = l; break; }
    }
    expect(pick, 'a horizontal ledge').toBeTruthy();
    await teleport(page, pick.x, pick.y - 1);
    await face(page, 'down');
    await trackPlayer(page);
    await step(page, 'down');
    await settle(page);
    expect(await player(page)).toMatchObject({ x: pick.x, y: pick.y + 1 });
    expect((await trail(page)).states).toContain('jump_ledge');
    // From below, the ledge blocks.
    await face(page, 'up');
    await expect(step(page, 'up')).rejects.toThrow();
    expect(await player(page)).toMatchObject({ x: pick.x, y: pick.y + 1 });
  });

  test('spin tiles: the player spins along the arrows until a stop tile', async ({ page, errors }) => {
    const spins = await tilesWith(page, 'sw_spin');
    const stops = await tilesWith(page, 'sw_stop');
    // Start beside a spin tile, stepping in the direction it points.
    const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    let start = null;
    for (const s of spins) {
      const [dx, dy] = D[s.value];
      const from = { x: s.x - dx, y: s.y - dy };
      if (spins.some(o => o.x === from.x && o.y === from.y)) continue;
      if (await isFree(page, from.x, from.y)) { start = { ...from, dir: s.value }; break; }
    }
    expect(start, 'an entry to a spin tile').toBeTruthy();
    await teleport(page, start.x, start.y);
    await face(page, start.dir);
    await trackPlayer(page);
    await step(page, start.dir);
    await settle(page);
    const t = await trail(page);
    expect(t.states).toContain('spin');
    expect(t.tiles.length).toBeGreaterThan(2); // carried past the first tile without input
    const end = await player(page);
    // Spinning ends on a stop tile or against something solid.
    const onStop = stops.some(s => s.x === end.x && s.y === end.y);
    const [dx, dy] = D[end.facing];
    expect(onStop || !(await isFree(page, end.x + dx, end.y + dy))).toBe(true);
  });

  test('ice: the player slides until blocked or off the ice', async ({ page, errors }) => {
    const ice = await tilesWith(page, 'sw_slide');
    const isIce = (x, y) => ice.some(t => t.x === x && t.y === y);
    let start = null;
    for (const t of ice) {
      if (!isIce(t.x - 1, t.y) && isIce(t.x + 1, t.y) && await isFree(page, t.x - 1, t.y)) { start = { x: t.x - 1, y: t.y }; break; }
    }
    expect(start, 'an ice run entered from the left').toBeTruthy();
    await teleport(page, start.x, start.y);
    await face(page, 'right');
    await trackPlayer(page);
    await step(page, 'right');
    await settle(page);
    const t = await trail(page);
    expect(t.states).toContain('slide');
    const end = await player(page);
    expect(end.y).toBe(start.y);
    expect(end.x).toBeGreaterThan(start.x + 1);
    expect(!isIce(end.x, end.y) || !(await isFree(page, end.x + 1, end.y))).toBe(true);
  });

  test('grass: each step into grass plays the rustle, no encounter at rate 0', async ({ page, errors }) => {
    await page.evaluate(() => {
      const g = window.__sw.game;
      g.scene.getScene(g.registry.get('map')).mapPlugins.encounter._encounterRate = 0;
    });
    const grass = await page.evaluate(() => {
      const g = window.__sw.game;
      return g.scene.getScene(g.registry.get('map')).mapPlugins.grass.grassTiles;
    });
    const has = (x, y) => grass.some(t => t.x === x && t.y === y);
    let start = null;
    for (const t of grass) {
      if (!has(t.x - 1, t.y) && await isFree(page, t.x - 1, t.y) && await isFree(page, t.x, t.y)) { start = t; break; }
    }
    expect(start, 'grass with an edge to step in from').toBeTruthy();
    await teleport(page, start.x - 1, start.y);
    await face(page, 'right');
    // Log every sprite the map adds: the rustle may finish (and destroy itself) between two polls.
    await page.evaluate(() => {
      const g = window.__sw.game;
      const s = g.scene.getScene(g.registry.get('map'));
      window.__swSprites = [];
      const add = s.add.sprite;
      s.add.sprite = function (x, y, key, ...rest) {
        const spr = add.call(this, x, y, key, ...rest);
        const entry = { key, x: x / 32, y: y / 32, anim: null };
        window.__swSprites.push(entry);
        spr.once('animationstart', a => {
          entry.anim = a.key;
          // Visible: drawn over every tile layer under the player that has a tile here (the grass).
          const p = s.characters.get('player');
          entry.over = Object.values(s.tilemaps).filter(l => l.depth < p.depth && l.getTileAt(entry.x, entry.y))
            .every(l => spr.depth > l.depth || (spr.depth === l.depth && s.children.getIndex(spr) > s.children.getIndex(l)));
        });
        return spr;
      };
    });
    await step(page, 'right');
    await expect.poll(() => page.evaluate(() => window.__swSprites), { timeout: 2_000 })
      .toContainEqual({ key: 'animated_grass', x: start.x, y: start.y, anim: 'grass-rustle', over: true });
    expect(await mapKey(page)).toBe('Test');
  });

  test('lights: one point light per light object, named after it', async ({ page, errors }) => {
    const objs = await findObjects(page, 'light');
    expect(objs.length).toBeGreaterThan(0);
    const lights = await page.evaluate(() => {
      const g = window.__sw.game;
      const s = g.scene.getScene(g.registry.get('map'));
      return s.mapPlugins.light.getLights().map(l => ({ name: l.name, x: l.x, y: l.y, type: l.type }));
    });
    // nighttimeLightsOnly may suppress them in daylight: then there are none, otherwise one per object.
    if (lights.length) {
      expect(lights.map(l => l.name).sort()).toEqual(objs.map(o => o.name).sort());
      for (const o of objs) {
        const l = lights.find(x => x.name === o.name);
        expect(Math.floor(l.x / 32)).toBe(o.x);
      }
    }
  });
});

test('player spawn: the map starts the player on its playerSpawn object', async ({ page, errors }) => {
  await launch(page, 'Test');
  const [spawn] = await findObjects(page, 'playerSpawn');
  expect(await player(page)).toMatchObject({ x: spawn.x, y: spawn.y });
});

test('layer transition: skyland\'s bridge puts the player on the bridge layer and back on the ground at each end', async ({ page, errors }) => {
  await launch(page, 'scene:Skyland');
  const tr = await findObjects(page, 'layerTransition');
  const on = tr.filter(o => o.props.from === 'ground' && o.props.to === 'bridge').sort((a, b) => a.x - b.x);
  const off = tr.filter(o => o.props.from === 'bridge' && o.props.to === 'ground').sort((a, b) => a.x - b.x);
  expect(on.length, 'two ground->bridge tiles').toBe(2);
  expect(off.length, 'two bridge->ground tiles').toBe(2);
  const y = on[0].y;
  // West end: ground (west of the off tile) → off tile (still ground) → on tile (bridge).
  await teleport(page, off[0].x - 1, y, 'ground');
  expect(await step(page, 'right')).toMatchObject({ x: off[0].x, layer: 'ground' });
  expect(await step(page, 'right')).toMatchObject({ x: on[0].x, layer: 'bridge' });
  // Across: the east on tile keeps the bridge layer, the east off tile is ground again.
  for (let x = on[0].x + 1; x <= on[1].x; x++) expect(await step(page, 'right')).toMatchObject({ x, layer: 'bridge' });
  expect(await step(page, 'right')).toMatchObject({ x: off[1].x, layer: 'ground' });
  // And back west: onto the bridge at the east on tile, off it at the west off tile.
  expect(await step(page, 'left')).toMatchObject({ x: on[1].x, layer: 'bridge' });
  await teleport(page, on[0].x, y, 'bridge');
  expect(await step(page, 'left')).toMatchObject({ x: off[0].x, layer: 'ground' });
});

test('effect zones: each effect_type on the map builds its effect', async ({ page, errors }) => {
  await launch(page, 'effect-zones');
  const zones = await findObjects(page, 'effect_zone');
  const types = [...new Set(zones.map(z => z.props.effect_type))];
  expect(types.length).toBeGreaterThan(1);
  const FIELD = {
    darkness: 'darkness', light_rain: 'rainFx', heavy_rain: 'heavyRainFx', fog: 'fogFx', light_fog: 'fogFx',
    sandstorm: 'sandstormFx', snow: 'snowFx', heavy_snow: 'heavySnowFx', harsh_sunlight: 'sunlightFx',
  };
  const built = await page.evaluate((fields) => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    return Object.fromEntries(fields.map(f => [f, !!s[f]]));
  }, types.map(t => FIELD[t]));
  for (const t of types) expect(built[FIELD[t]], `${t} → scene.${FIELD[t]}`).toBe(true);
});

test('zone weather: crossing into a zone with other weather fades it out and back in', async ({ page, errors }) => {
  // With a Pokémon, or Oak stops the player leaving Pallet Town for Route 1.
  await launch(page, 'scene:KantoWorld', { flags: { has_pokemon: true } });
  // A zone with weather whose top edge has a walkable column into the zone above (Pallet Town's rain → Route 1).
  const zone = await page.evaluate(() => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    const z = s._locationZones.find(z => z.weather !== 'none'
      && s._locationZones.some(o => o.weather === 'none' && o.y + o.h === z.y && o.x < z.x + z.w && z.x < o.x + o.w));
    return z && { name: z.name, weather: z.weather, x: z.x, y: z.y, w: z.w };
  });
  expect(zone, 'a weather zone with a weather-free zone above it').toBeTruthy();
  let col = null;
  for (let x = zone.x; x < zone.x + zone.w && col === null; x++) {
    if (await isFree(page, x, zone.y) && await isFree(page, x, zone.y - 1)) col = x;
  }
  expect(col, `a walkable tile on ${zone.name}'s top edge`).not.toBeNull();

  const weather = () => page.evaluate(() => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    const names = s.cameras.main.postPipelines.map(p => p.name);
    return {
      type: s.currentWeatherType,
      fade: s.rainFx?.fade ?? null,
      retiring: [...s._retiringWeather].map(fx => fx.fade),
      // The rain pipeline(s) sit before the time-of-day tint, so night still tints them.
      order: names.lastIndexOf('fx_rain') < names.indexOf('fx_time_overlay'),
      rainPipelines: names.filter(n => n === 'fx_rain').length,
    };
  });

  // Record the weather on every frame from here on: headless Chromium renders in software at ~10 fps, so a
  // step can take longer than the fade and a single read after it would miss the fade entirely.
  const record = () => page.evaluate(() => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    window.__swWeather = [];
    const tick = () => {
      window.__swWeather.push({ type: s.currentWeatherType, fade: s.rainFx?.fade ?? null,
        retiring: [...s._retiringWeather].map(fx => fx.fade) });
      if (window.__swWeather.length < 600) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const recorded = () => page.evaluate(() => window.__swWeather);
  const nonIncreasing = xs => xs.every((v, i) => i === 0 || v <= xs[i - 1] + 1e-6);

  // In the zone: its weather at full strength.
  await teleport(page, col, zone.y);
  await expect.poll(weather).toMatchObject({ type: zone.weather, fade: 1, retiring: [] });

  // Step out: the rain leaves the scene slot at once and fades out over several frames instead of vanishing.
  await record();
  await step(page, 'up');
  await expect.poll(weather, { timeout: 5_000 }).toMatchObject({ type: 'none', retiring: [], rainPipelines: 0 });
  const out = (await recorded()).filter(f => f.type === 'none');
  expect(out.every(f => f.fade === null)).toBe(true);
  const outFades = out.filter(f => f.retiring.length).map(f => f.retiring[0]);
  expect(outFades.filter(v => v > 0 && v < 1).length, 'frames part-way through the fade-out').toBeGreaterThan(2);
  expect(nonIncreasing(outFades)).toBe(true);

  // Step back in: the rain fades in, behind the time-of-day tint.
  await record();
  await step(page, 'down');
  await expect.poll(weather, { timeout: 5_000 }).toMatchObject({ fade: 1, retiring: [], rainPipelines: 1, order: true });
  const inFades = (await recorded()).filter(f => f.type === zone.weather).map(f => f.fade);
  expect(inFades.filter(v => v > 0 && v < 1).length, 'frames part-way through the fade-in').toBeGreaterThan(2);
  expect(nonIncreasing(inFades.map(v => -v))).toBe(true);
});

test('zone music: crossing into a zone with other music cross-fades the tracks', async ({ page, errors }) => {
  // With a Pokémon, or Oak stops the player leaving Pallet Town for Route 1.
  await launch(page, 'scene:KantoWorld', { flags: { has_pokemon: true } });
  // Pallet Town has its own music; Route 1 above it has none yet, so give it a track for the test.
  const zone = await page.evaluate(() => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    const z = s._locationZones.find(z => z.bgm
      && s._locationZones.some(o => !o.bgm && o.y + o.h === z.y && o.x < z.x + z.w && z.x < o.x + o.w));
    const above = z && s._locationZones.find(o => !o.bgm && o.y + o.h === z.y && o.x < z.x + z.w && z.x < o.x + o.w);
    if (!above) return null;
    above.bgm = 'prof_oak_theme';
    return { name: z.name, bgm: z.bgm.replace(/\.[^.]+$/, ''), x: z.x, y: z.y, w: z.w };
  });
  expect(zone, 'a zone with music below a zone without').toBeTruthy();
  let col = null;
  for (let x = zone.x; x < zone.x + zone.w && col === null; x++) {
    if (await isFree(page, x, zone.y) && await isFree(page, x, zone.y - 1)) col = x;
  }
  expect(col, `a walkable tile on ${zone.name}'s top edge`).not.toBeNull();

  // Every BGM track playing: [key, volume as a share of the BGM volume setting]. Reads the volume Phaser
  // last set (currentConfig): its `volume` getter reads the Web Audio gain, which lags behind on the audio thread.
  const music = () => page.evaluate(() => {
    const g = window.__sw.game;
    const full = window.__sw.store.state.game.bgmVolume / 20;
    return g.sound.sounds.filter(x => x.isPlaying && x.loop) // BGM loops; sound effects don't
      .map(x => [x.key, Math.round((x.currentConfig.volume / full) * 1000) / 1000]);
  });
  // Per-frame log, as in the zone weather test: a headless step can outlast the fade.
  const record = () => page.evaluate(() => {
    const g = window.__sw.game;
    const full = window.__sw.store.state.game.bgmVolume / 20;
    window.__swMusic = [];
    const tick = () => {
      window.__swMusic.push(Object.fromEntries(g.sound.sounds.filter(x => x.isPlaying && x.loop).map(x => [x.key, x.currentConfig.volume / full])));
      if (window.__swMusic.length < 600) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const recorded = () => page.evaluate(() => window.__swMusic);
  const partway = (frames, key) => frames.filter(f => f[key] > 0.01 && f[key] < 0.99).length;
  const monotonic = (xs, dir) => xs.every((v, i) => i === 0 || dir * (v - xs[i - 1]) >= -1e-6);

  await teleport(page, col, zone.y);
  await expect.poll(music).toEqual([[zone.bgm, 1]]);

  // Out of the zone: its track fades out while Route 1's fades in, both heard together for a while.
  await record();
  await step(page, 'up');
  await expect.poll(music, { timeout: 10_000 }).toEqual([['prof_oak_theme', 1]]);
  let frames = (await recorded()).filter(f => 'prof_oak_theme' in f);
  expect(partway(frames, 'prof_oak_theme'), 'frames part-way through the fade-in').toBeGreaterThan(2);
  expect(frames.filter(f => zone.bgm in f && 'prof_oak_theme' in f).length, 'frames with both tracks').toBeGreaterThan(2);
  expect(monotonic(frames.map(f => f.prof_oak_theme), 1)).toBe(true);
  expect(monotonic(frames.filter(f => zone.bgm in f).map(f => f[zone.bgm]), -1)).toBe(true);

  // Back in: the zone's track fades back in.
  await record();
  await step(page, 'down');
  await expect.poll(music, { timeout: 10_000 }).toEqual([[zone.bgm, 1]]);
  frames = (await recorded()).filter(f => zone.bgm in f);
  expect(partway(frames, zone.bgm), 'frames part-way through the fade back').toBeGreaterThan(2);
  expect(monotonic(frames.map(f => f[zone.bgm]), 1)).toBe(true);
});

test('placeables: a map_enter script shows the laser door; hiding it opens the tile', async ({ page, errors }) => {
  await launch(page, 'scene:KantoVermilionGym');
  const state = () => page.evaluate(() => {
    const g = window.__sw.game;
    const p = g.scene.getScene(g.registry.get('map')).mapPlugins.placeable;
    return { defs: [...p._defs.keys()], active: Object.fromEntries(p._active) };
  });
  const st = await state();
  expect(st.defs).toEqual(expect.arrayContaining(['VermillionLazerOff', 'VermillionLazerOn', 'VermillionLazerStage1']));
  // VermilionGymPuzzleInit (trigger map_enter) shows the "on" laser at the VermilionGymLaserDoor anchor.
  expect(Object.keys(st.active)).toEqual(['VermillionLazerOn']);
  const door = st.active.VermillionLazerOn;
  const tileAt = () => page.evaluate(({ x, y }) => {
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    const p = s.mapPlugins.placeable._defs.get('VermillionLazerOn');
    return s.config.tilemap.getTileAt(x, y, false, p.layer)?.index ?? -1;
  }, door);
  expect(await tileAt()).not.toBe(-1);
  // The source tiles (where the placeable was drawn in Tiled) were lifted off the map at load.
  await page.evaluate(() => {
    const g = window.__sw.game;
    g.scene.getScene(g.registry.get('map')).mapPlugins.placeable.hide('VermillionLazerOn');
  });
  expect(await tileAt()).toBe(-1);
  expect((await state()).active).toEqual({});
});
