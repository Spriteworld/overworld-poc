import { test as base, expect } from '@playwright/test';

// ─── Shared fixtures and helpers for the overworld e2e tests ────────────────
// The page is test.html (src/test-main.js → TestMapPage.vue). It exposes `window.__sw` with the Vuex store,
// the Phaser game (once PhaserGame mounts) and getGameDef / setGameDef. See docs/E2E.md.
//
// The tests find objects in the loaded tilemap at runtime and put the player next to them, so a map edit that
// moves a sign or a tree doesn't break a spec. Input goes through real key presses; the checks read the store,
// the recorded game events and the scene manager.

/** Console errors that are not the page's fault (the multiplayer RoomSync server is not running). */
const IGNORED_ERRORS = [
  /WebSocket connection to 'wss?:\/\/[^']*\/ws\/' failed/,
  /net::ERR_/,                  // an offline CDN script (PGInspector) or a missing optional asset
  /Failed to load resource/,
];

export const test = base.extend({
  errors: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (!IGNORED_ERRORS.some(re => re.test(text))) errors.push(text);
    });
    await use(errors);
    expect(errors, 'page errors').toEqual([]);
  },
});

export { expect };

// ─── Launch ─────────────────────────────────────────────────────────────────

/**
 * Open the test page on a scenario hash (a `maps.js` id or scene, or `scene:<Key>` for any scene) and wait
 * until the map is running with the player on it. Then apply the setup and start recording game events.
 * @param {import('@playwright/test').Page} page
 * @param {string} hash
 * @param {object} [setup]
 * @param {object} [setup.flags]   game flags (store.state.game.gameFlags)
 * @param {Array}  [setup.party]   party members, see setParty
 * @param {object} [setup.bag]     { itemId: qty }
 * @param {object} [setup.gameDef] setGameDef overrides
 * @param {number} [setup.money]
 */
export async function launch(page, hash, setup = {}) {
  await page.goto(`test.html#${hash}`);
  await waitForMap(page);
  await page.evaluate(({ flags, bag, gameDef, money }) => {
    const { store } = window.__sw;
    store.commit('game/SET_TEXT_SPEED', 'instant');
    if (gameDef) window.__sw.setGameDef(gameDef);
    if (flags) store.commit('game/PATCH_FLAGS', flags);
    if (bag) for (const [id, qty] of Object.entries(bag)) store.commit('bag/PICKUP', { id, qty });
    if (money != null) store.state.game.money = money;
  }, setup);
  if (setup.party) await setParty(page, setup.party);
  await recordEvents(page);
}

/** The key of the map scene the player is on (null while there is none). */
export const mapKey = page => page.evaluate(() => window.__sw?.game?.registry.get('map') ?? null);

/** Wait until a map scene is active with the player in GridEngine and input on (optionally a given scene). */
export async function waitForMap(page, key = null, { timeout = 45_000 } = {}) {
  await expect.poll(() => page.evaluate((want) => {
    const game = window.__sw?.game;
    const k = game?.registry.get('map');
    if (!k || (want && k !== want)) return false;
    const s = game.scene.getScene(k);
    return !!(s?.sys.isActive() && s.gridEngine?.hasCharacter('player') && game.registry.get('player_input') !== false);
  }, key), { timeout, message: `map ${key ?? ''} ready` }).toBe(true);
}

// ─── Store setup ────────────────────────────────────────────────────────────

/**
 * Replace the party. Each entry is `{ species, level, ...fields }`; fields (hp, moves, exp, …) are set on the
 * stored mon after it is built, and each gets a distinct pid.
 */
export async function setParty(page, members) {
  await page.evaluate((list) => {
    const { store } = window.__sw;
    store.commit('party/RESET');
    list.forEach(({ species, level, ...fields }, i) => {
      store.commit('party/ADD_POKEMON', { natDexId: species, level });
      Object.assign(store.state.party.list[i], { pid: 90_000 + i }, fields);
    });
  }, members);
}

/** Fill the box-bound party: six members, so the next catch goes to the box. */
export const fullParty = (lead) => [lead, ...[16, 19, 21, 10, 13].map(species => ({ species, level: 2 }))];

/** A plain snapshot of store state (party, box, bag, money, flags, pokedex). */
export const storeState = page => page.evaluate(() => {
  const s = window.__sw.store.state;
  return JSON.parse(JSON.stringify({
    party: s.party.list, box: s.party.box, bag: s.bag, money: s.game.money, flags: s.game.gameFlags,
    pokedex: s.pokedex, healLocation: s.game.healLocation ?? null,
  }));
});

// ─── Events ─────────────────────────────────────────────────────────────────

/**
 * Record every `game.events.emit` into `window.__swEvents` as `{ name, arg }`, the first argument reduced to
 * something serialisable (a string stays a string; an object keeps its plain fields and a few known ones).
 */
export async function recordEvents(page) {
  await page.evaluate(() => {
    const ev = window.__sw.game.events;
    window.__swEvents = [];
    if (ev.__swRecording) return;
    ev.__swRecording = true;
    const plain = (v, depth = 0) => {
      if (v == null || typeof v !== 'object') return typeof v === 'function' ? '[fn]' : v;
      if (depth > 2) return '[…]';
      if (Array.isArray(v)) return v.slice(0, 20).map(x => plain(x, depth + 1));
      const out = {};
      for (const [k, x] of Object.entries(v)) {
        if (x && typeof x === 'object' && (x.sys || x.scene || x.game)) continue; // Phaser objects
        out[k] = plain(x, depth + 1);
      }
      return out;
    };
    // Phaser's own per-frame and window events go through game.events too: not recorded.
    const SKIP = new Set(['prestep', 'step', 'poststep', 'prerender', 'postrender', 'blur', 'focus', 'hidden',
      'visible', 'pause', 'resume', 'contextlost', 'contextrestored']);
    const emit = ev.emit;
    ev.emit = function (name, ...args) {
      if (SKIP.has(name)) return emit.call(this, name, ...args);
      let arg;
      try { arg = plain(args[0]); } catch { arg = '[unserialisable]'; }
      window.__swEvents.push({ name, arg });
      return emit.call(this, name, ...args);
    };
  });
}

/** The recorded events, optionally only those with a name. */
export const events = (page, name = null) => page.evaluate(n =>
  (window.__swEvents ?? []).filter(e => !n || e.name === n), name);

/** Forget the recorded events. */
export const clearEvents = page => page.evaluate(() => { window.__swEvents = []; });

/** Wait for an event (recorded since the last clear) and return its argument. */
export async function waitForEvent(page, name, { timeout = 15_000 } = {}) {
  await expect.poll(async () => (await events(page, name)).length, { timeout, message: `event ${name}` })
    .toBeGreaterThan(0);
  return (await events(page, name))[0].arg;
}

/** Every text shown in the textbox since the last clear. */
export const texts = async page => (await events(page, 'textbox-changedata')).map(e => e.arg);

// ─── The map and the player ────────────────────────────────────────────────

/** The player's tile, charLayer and facing direction. */
export const player = page => page.evaluate(() => {
  const game = window.__sw.game;
  const s = game.scene.getScene(game.registry.get('map'));
  const ge = s.gridEngine;
  return { ...ge.getPosition('player'), layer: ge.getCharLayer('player'), facing: ge.getFacingDirection('player'),
    state: s.characters.get('player')?.stateMachine?.currentState?.name ?? null };
});

/** Put the player on a tile (and charLayer) and wait for the move to settle. */
export async function teleport(page, x, y, layer = undefined) {
  await page.evaluate(({ x, y, layer }) => {
    const game = window.__sw.game;
    const s = game.scene.getScene(game.registry.get('map'));
    s.gridEngine.setPosition('player', { x, y }, layer ?? s.gridEngine.getCharLayer('player'));
  }, { x, y, layer });
  await expect.poll(async () => { const p = await player(page); return `${p.x},${p.y}`; }).toBe(`${x},${y}`);
}

/** Turn the player to face a direction ('up' | 'down' | 'left' | 'right'). */
export async function face(page, dir) {
  await page.evaluate(d => {
    const game = window.__sw.game;
    game.scene.getScene(game.registry.get('map')).gridEngine.turnTowards('player', d);
  }, dir);
  await expect.poll(async () => (await player(page)).facing).toBe(dir);
}

/**
 * Objects of a type from the map's 'interactions' layer (visible ones), as `{ name, type, id, x, y, w, h, props }`
 * in tiles (the maps use 32-px tiles, `Tile.WIDTH`). `layer` reads another object layer.
 */
export const findObjects = (page, type, layer = 'interactions') => page.evaluate(({ type, layer }) => {
  const game = window.__sw.game;
  const s = game.scene.getScene(game.registry.get('map'));
  const map = s.config.tilemap;
  const tw = map.tileWidth, th = map.tileHeight;
  const objs = map.getObjectLayer(layer)?.objects ?? [];
  return objs.filter(o => o.type === type && o.visible !== false).map(o => ({
    name: o.name, type: o.type, id: o.id,
    // A tile object (gid) is anchored at its bottom-left corner.
    x: Math.floor(o.x / tw), y: Math.floor((o.gid ? o.y - o.height : o.y) / th),
    w: Math.max(1, Math.floor((o.width || tw) / tw)), h: Math.max(1, Math.floor((o.height || th) / th)),
    props: Object.fromEntries((o.properties ?? []).map(p => [p.name, p.value])),
  }));
}, { type, layer });

/** Can the player stand on a tile (in bounds, not blocked, nobody there)? */
export const isFree = (page, x, y) => page.evaluate(({ x, y }) => {
  const game = window.__sw.game;
  const s = game.scene.getScene(game.registry.get('map'));
  const ge = s.gridEngine;
  const layer = ge.getCharLayer('player');
  const map = s.config.tilemap;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const me = ge.getPosition('player');
  if (me.x === x && me.y === y) return true; // the player's own tile blocks only others
  if (ge.isBlocked({ x, y }, layer)) return false;
  return true;
}, { x, y });

const DIRS = [
  { dir: 'up', dx: 0, dy: 1 },     // stand below, face up
  { dir: 'down', dx: 0, dy: -1 },  // stand above, face down
  { dir: 'left', dx: 1, dy: 0 },
  { dir: 'right', dx: -1, dy: 0 },
];

/**
 * Stand on a free tile next to (x, y) facing it. `prefer` lists the facing directions to try first.
 * Returns the tile stood on.
 */
export async function standFacing(page, x, y, { prefer = ['up', 'down', 'left', 'right'] } = {}) {
  const order = [...prefer.map(d => DIRS.find(o => o.dir === d)), ...DIRS.filter(o => !prefer.includes(o.dir))];
  for (const { dir, dx, dy } of order) {
    if (await isFree(page, x + dx, y + dy)) {
      await teleport(page, x + dx, y + dy);
      await face(page, dir);
      return { x: x + dx, y: y + dy, dir };
    }
  }
  throw new Error(`no free tile next to ${x},${y}`);
}

// ─── Keys ───────────────────────────────────────────────────────────────────
// The InputManager polls isDown each frame, so a key is held for a few frames.

export async function press(page, key, holdMs = 80) {
  await page.keyboard.down(key);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(key);
  await page.waitForTimeout(40);
}

/**
 * Press a key once, as a tap that can't turn into a hold. Headless Chromium renders in software and its key-up can
 * land hundreds of ms after it was sent, long enough for hold-to-repeat (the naming screen, the pause menu) to
 * fire. So the InputManager gets a key-up in the same tick as its key-down, as if the key was let go at once.
 */
export async function tap(page, key) {
  await page.evaluate((code) => {
    const kb = window.__sw.game.scene.getScene('OverworldUI').input.keyboard;
    const up = (event) => {
      if (event.code !== code) return;
      kb.off('keydown', up);
      kb.emit('keyup', { code, key: code });
    };
    kb.on('keydown', up); // after the InputManager's own listener, so it sees the key-down first
  }, key);
  await press(page, key);
}

const ARROW = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

/** Walk one tile (holding the arrow until the player has left the tile) and wait for the step to finish. */
export async function step(page, dir) {
  await expect.poll(() => inputOn(page), { message: 'player input on' }).toBe(true);
  const from = await player(page);
  const moved = () => page.evaluate(({ x, y }) => {
    const game = window.__sw.game;
    const s = game.scene.getScene(game.registry.get('map'));
    const ge = s?.gridEngine;
    const p = ge?.getPosition('player');
    // A ledge jump is a tween, not a grid move: its state shows it has started.
    const st = s?.characters.get('player')?.stateMachine?.currentState?.name;
    return !!p && (ge.isMoving('player') || p.x !== x || p.y !== y || ['jump_ledge', 'spin', 'slide'].includes(st));
  }, from);
  // Short taps, not a held key: a held arrow keeps walking past the tile. A tap may only turn the
  // player, so tap until a move starts. Headless Chromium renders in software and its key-up can land
  // hundreds of ms after it was sent, longer than a tile takes, so the page lets go of the arrow itself on
  // the first frame the player is on the move.
  await releaseOnMove(page, ARROW[dir]);
  try {
    for (let i = 0; i < 4 && !(await moved()); i++) {
      await press(page, ARROW[dir], 60);
      await page.waitForTimeout(120);
    }
    await expect.poll(moved, { timeout: 2_000, message: `step ${dir}` }).toBe(true);
  } finally {
    await page.evaluate(() => window.__swStepRelease?.());
  }
  await waitIdle(page);
  return player(page);
}

/**
 * Until the player starts moving (a grid move, a ledge jump, a spin or a slide), watch every frame; then send
 * InputManager a key-up for `code`, as if the key was let go there and then. `window.__swStepRelease()` disarms it.
 */
const releaseOnMove = (page, code) => page.evaluate((code) => {
  window.__swStepRelease?.();
  const game = window.__sw.game;
  const s = game.scene.getScene(game.registry.get('map'));
  const ge = s.gridEngine;
  const from = ge.getPosition('player');
  const onUpdate = () => {
    const p = ge.getPosition('player');
    const st = s.characters.get('player')?.stateMachine?.currentState?.name;
    if (!ge.isMoving('player') && p.x === from.x && p.y === from.y && !['jump_ledge', 'spin', 'slide'].includes(st)) return;
    window.__swStepRelease();
    game.scene.getScene('OverworldUI').input.keyboard.emit('keyup', { code, key: code });
  };
  s.events.on('update', onUpdate);
  window.__swStepRelease = () => { s.events.off('update', onUpdate); window.__swStepRelease = null; };
}, code);

/** Wait until the player is not moving. */
export const waitIdle = page => expect.poll(() => page.evaluate(() => {
  const game = window.__sw.game;
  const s = game.scene.getScene(game.registry.get('map'));
  return s?.gridEngine?.isMoving('player') === false;
}), { message: 'player idle' }).toBe(true);

/** Is the overworld textbox showing? */
export const textboxOpen = page => page.evaluate(() =>
  !!window.__sw.game.scene.getScene('OverworldUI')?.textbox?._bg?.visible);

/** Press Z until the textbox is gone (at most `max` presses). */
export async function closeText(page, { max = 20 } = {}) {
  const state = () => page.evaluate(() => {
    const t = window.__sw.game.scene.getScene('OverworldUI')?.textbox;
    return { open: !!t?._bg?.visible, page: t?._pageIdx ?? 0,
      disables: (window.__swEvents ?? []).filter(e => e.name === 'textbox-disable').length };
  });
  for (let i = 0; i < max; i++) {
    const before = await state();
    if (!before.open) return;
    await press(page, 'z');
    // One Z per page: wait until it turned the page or closed the box (the close lands CLOSE_DELAY later),
    // so a spare Z never reaches the map and re-triggers the object.
    await expect.poll(async () => {
      const now = await state();
      return !now.open || now.page !== before.page || now.disables > before.disables;
    }, { timeout: 2_000, intervals: [50] }).toBe(true);
    const now = await state();
    if (now.disables > before.disables || !now.open) {
      await expect.poll(async () => (await state()).open).toBe(false);
      return;
    }
  }
  await expect.poll(() => textboxOpen(page)).toBe(false);
}

// ─── Battles ────────────────────────────────────────────────────────────────

/** BattleScenePR's status ({ phase, screen, result }) or null when the scene is not running. */
export const battleStatus = page => page.evaluate(() => {
  const s = window.__sw.game.scene.getScene('BattleScenePR');
  if (!s || !s.sys.isActive()) return null;
  return s.status ? JSON.parse(JSON.stringify(s.status)) : null;
});

/** Wait until the battle asks for input (or ends). */
export async function waitForBattleInput(page, { timeout = 45_000 } = {}) {
  await expect.poll(async () => (await battleStatus(page))?.phase ?? 'none', { timeout, message: 'battle input' })
    .toMatch(/^(input|ended|error)$/);
  return battleStatus(page);
}

/**
 * Default `choose` for playBattle: FIGHT, then the move under the cursor. The command menu (FIGHT BAG / POKéMON
 * RUN) does not wrap and remembers its cursor between battles, so go to the top-left corner first; a bag opened by
 * a key that landed early is closed again.
 */
export const fightFirstMove = (s) => {
  if (s.screen === 'command') return ['ArrowUp', 'ArrowLeft', 'z'];
  if (s.screen === 'bag') return ['x'];
  return ['z'];
};

/**
 * Drive the battle until it ends. Each loop asks `choose(status)` for the keys to press at an input screen
 * (default: `fightFirstMove`); while the battle plays, Z moves its text on. `send(key)` presses one of those keys
 * (default: the keyboard; `padKeys` plays them on the virtual gamepad). Returns the final status and the screens seen.
 */
export async function playBattle(page, { timeout = 120_000, choose = fightFirstMove, send = k => page.keyboard.press(k) } = {}) {
  const screens = new Set();
  const end = Date.now() + timeout;
  const completes = () => page.evaluate(() => window.__swEvents.filter(e => e.name === 'battle-complete'));
  const before = (await completes()).length;
  await expect.poll(async () => (await battleStatus(page)) !== null || (await completes()).length > before,
    { timeout: 30_000, message: 'battle scene started' }).toBe(true);
  for (;;) {
    const s = await battleStatus(page);
    if (s?.screen) screens.add(s.screen);
    if (s?.phase === 'ended' || s?.phase === 'error') return { ...s, screens };
    const done = await completes();
    // The scene can close between two polls: the battle-complete event still has the result.
    if (done.length > before) return { phase: 'ended', result: done.at(-1).arg, screens };
    if (Date.now() > end) throw new Error(`battle still running: ${JSON.stringify(s)}`);
    const keys = s?.phase === 'input' ? choose(s) : ['z'];
    for (const k of keys) await send(k);
    await page.waitForTimeout(80);
  }
}

/**
 * Answer the "Do you want to give a nickname to …?" offer (src/utilities/nicknamePrompt.js) that follows a catch
 * or a gift: NO (X), or YES (Z) with `nickname` typed on the naming screen and Enter. Waits for the offer's YES/NO
 * prompt, then for the textbox to close (and the naming screen with it).
 */
export async function answerNickname(page, nickname = null, { timeout = 30_000 } = {}) {
  const offered = async () => {
    const all = (await events(page)).map(e => e.name === 'textbox-changedata' ? `text:${e.arg}` : e.name);
    const at = all.findLastIndex(e => e.startsWith('text:Do you want to give a nickname'));
    return at >= 0 && all.indexOf('textbox-intercept', at) > at; // the YES/NO prompt is up
  };
  await expect.poll(offered, { timeout, message: 'nickname offer' }).toBe(true);
  if (nickname == null) await press(page, 'x');
  else {
    await press(page, 'z');
    await expect.poll(() => namingScreenOpen(page), { message: 'naming screen' }).toBe(true);
    await page.keyboard.type(nickname);
    await page.keyboard.press('Enter');
    await expect.poll(() => namingScreenOpen(page), { message: 'naming screen closed' }).toBe(false);
  }
  await expect.poll(() => textboxOpen(page), { message: 'nickname offer closed' }).toBe(false);
}

/** Whether the naming screen (src/scenes/misc/NamingScreen.js) is up and taking input. */
export const namingScreenOpen = page => page.evaluate(() => {
  const s = window.__sw.game.scene.getScene('NamingScreen');
  return !!(s?.sys.isActive() && !s._closing);
});

/** Wait until the battle scene is gone and the player is back on a map (optionally a given one). */
export async function waitBackOnMap(page, key = null, { timeout = 30_000 } = {}) {
  await expect.poll(async () => (await battleStatus(page)) === null, { timeout, message: 'battle closed' }).toBe(true);
  await waitForMap(page, key, { timeout });
}

/** Strong lead for battles that must be won: a level-100 Mewtwo. */
export const STRONG = { species: 150, level: 100 };

/** Is the player free to move (no textbox, menu, script or battle holding input)? */
export const inputOn = page => page.evaluate(() => window.__sw.game.registry.get('player_input') !== false);

/** Set game flags in the store. */
export const setFlags = (page, flags) => page.evaluate((f) => {
  window.__sw.store.commit('game/PATCH_FLAGS', f);
}, flags);

/** Record the player's state machine states (each change) and tiles from now on: read with `trail`. */
export const trackPlayer = page => page.evaluate(() => {
  const game = window.__sw.game;
  const s = game.scene.getScene(game.registry.get('map'));
  window.__swTrail = { states: [], tiles: [] };
  // off(name, undefined) would drop every update listener on the scene.
  if (window.__swTrailFn) s.events.off('update', window.__swTrailFn);
  window.__swTrailFn = () => {
    const st = s.characters.get('player')?.stateMachine?.currentState?.name ?? null;
    const p = s.gridEngine.getPosition('player');
    const t = window.__swTrail;
    if (t.states.at(-1) !== st) t.states.push(st);
    const last = t.tiles.at(-1);
    if (!last || last.x !== p.x || last.y !== p.y) t.tiles.push({ x: p.x, y: p.y });
  };
  s.events.on('update', window.__swTrailFn);
});
export const trail = page => page.evaluate(() => window.__swTrail);

/** Tiles of the current map carrying a tile property: [{ x, y, layer, value }]. */
export const tilesWith = (page, prop) => page.evaluate((prop) => {
  const game = window.__sw.game;
  const tm = game.scene.getScene(game.registry.get('map')).config.tilemap;
  const out = [];
  for (const layer of tm.getTileLayerNames()) {
    for (const t of tm.getTilesWithin(0, 0, tm.width, tm.height, {}, layer)) {
      const props = t?.properties;
      const v = Array.isArray(props) ? props.find(p => p.name === prop)?.value : props?.[prop];
      if (v) out.push({ x: t.x, y: t.y, layer, value: v });
    }
  }
  return out;
}, prop);

// ─── Gamepad ────────────────────────────────────────────────────────────────
// Headless Chromium has no gamepads, so `installGamepad` (before `launch`) replaces navigator.getGamepads with one
// virtual standard-mapping pad. Phaser's gamepad plugin polls getGamepads every frame, so pressing a button here is
// what a real pad does: the InputManager, BattleScene's InputController and TitleScreen all read it.

/** Standard-mapping button indices. */
export const PAD = { A: 0, B: 1, X: 2, Y: 3, SELECT: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

/** Give the page one connected virtual gamepad. Call before `launch` (it runs on every page load). */
export async function installGamepad(page) {
  await page.addInitScript(() => {
    const pad = {
      id: 'Virtual pad (STANDARD GAMEPAD Vendor: 0000 Product: 0000)', index: 0, connected: true, mapping: 'standard',
      timestamp: 0, axes: [0, 0, 0, 0], vibrationActuator: null,
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    window.__swPad = {
      button(i, down) {
        Object.assign(pad.buttons[i], { pressed: down, touched: down, value: down ? 1 : 0 });
        pad.timestamp = performance.now(); // Phaser skips a pad whose input is older than its Gamepad object
      },
      stick(x, y) { pad.axes[0] = x; pad.axes[1] = y; pad.timestamp = performance.now(); },
    };
  });
}

/** Hold a pad button for a few frames, then let go. */
export async function padPress(page, button, holdMs = 80) {
  await page.evaluate(i => window.__swPad.button(i, true), button);
  await page.waitForTimeout(holdMs);
  await page.evaluate(i => window.__swPad.button(i, false), button);
  await page.waitForTimeout(40);
}

/**
 * Press a pad button for exactly one frame: let go after the frame that read it, so hold-to-repeat can't fire
 * however slowly the page runs (see `tap`).
 */
export async function padTap(page, button) {
  await page.evaluate(i => new Promise((resolve) => {
    const { game } = window.__sw;
    window.__swPad.button(i, true);
    game.events.once('postrender', () => {
      window.__swPad.button(i, false);
      // A frame to read the release. Not `resolve` itself: postrender passes the renderer, and page.evaluate would
      // serialize the whole game to hand it back (the page hangs and its renderer grows by gigabytes).
      game.events.once('postrender', () => resolve());
    });
  }), button);
}

/** Lean the left stick (-1…1 each way; 0, 0 lets go). */
export const padStick = (page, x, y) => page.evaluate(([x, y]) => window.__swPad.stick(x, y), [x, y]);

/** `playBattle`'s `send` for the gamepad: the arrows, Z and X it is given become the d-pad, A and B. */
export const padKeys = page => (key) => {
  const button = { ArrowUp: PAD.UP, ArrowDown: PAD.DOWN, ArrowLeft: PAD.LEFT, ArrowRight: PAD.RIGHT, z: PAD.A, x: PAD.B }[key];
  if (button == null) throw new Error(`no pad button for ${key}`);
  return padPress(page, button);
};
