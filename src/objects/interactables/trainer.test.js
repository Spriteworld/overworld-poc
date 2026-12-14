jest.mock('../../store/index.js', () => {
  const state = { game: { gameFlags: {} } };
  return {
    __esModule: true,
    default: {
      state,
      commit: jest.fn((type, payload) => {
        if (type === 'game/PATCH_FLAGS') Object.assign(state.game.gameFlags, payload);
      }),
    },
  };
});

jest.mock('@Objects/characters/Trainer.js', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(function (def) {
    this.config   = def;
    this.x        = def.x * 32;
    this.y        = def.y * 32;
    this.width    = 32;
    this._spotted = false;
    this._pos     = { x: def.x, y: def.y };
    this._facing  = 'down';
    this.setTexture         = jest.fn();
    this.characterDef       = jest.fn(() => ({ id: def.id }));
    this.getFacingDirection = jest.fn(() => this._facing);
    this.look               = jest.fn(dir => { this._facing = dir; });
    this.moveTo             = jest.fn();
    this.stopMove           = jest.fn();
    this.getPosition        = jest.fn(() => this._pos);
    this.setDefeated        = jest.fn();
  }),
}));

jest.mock('../../utilities/ScriptRunner.js', () => {
  const run  = jest.fn();
  const Ctor = jest.fn(() => ({ run }));
  Ctor._run = run;
  return { __esModule: true, default: Ctor };
});

jest.mock('../../battle/toBattleConfig.js', () => ({
  trainerBattle:     jest.fn((scene, cfg) => ({ kind: 'trainer', ...cfg })),
  trainerSpritePath: jest.fn(sprite => (sprite ? `trainers/${sprite}.png` : null)),
  legacyOutcome:     jest.fn(result => ({ win: 'won', lose: 'lost', run: 'run' })[result?.outcome] ?? null),
}));

jest.mock('@spriteworld/data', () => ({
  buildStoredMon: jest.fn((id, level, overrides) => ({ speciesId: id, level, ...overrides })),
  buildMovePool:  jest.fn(() => []),
  resolveSpecies: jest.fn(species => ({
    id: { pidgey: 16, rattata: 19, onix: 95, geodude: 74 }[String(species).toLowerCase()] ?? null,
  })),
  getMoveMaxPP:   jest.fn(name => ({ tackle: 35, 'rock throw': 15 })[name] ?? null),
}));

jest.mock('@Data/gameDef.js', () => {
  const def = { game: 'firered', learnsets: 'level', prizeMoneyMultiplier: 1 };
  return {
    getGameDef:     jest.fn(() => def),
    battleFeatures: jest.fn(() => ({})),
    __def:          def,
  };
});

jest.mock('@Data/dex.js',      () => ({ dexSpec: jest.fn(() => ({})) }));
jest.mock('@Data/tiledMon.js', () => ({ tiledMonOverrides: jest.fn(() => ({})) }));
jest.mock('@Tileset', () => ({ __esModule: true, default: { sprites: {}, trainer: {} } }));

import Phaser from 'phaser';
import Trainers from './trainer.js';
import Trainer from '@Objects/characters/Trainer.js';
import ScriptRunner from '../../utilities/ScriptRunner.js';
import store from '../../store/index.js';
import { trainerBattle } from '../../battle/toBattleConfig.js';
import { buildStoredMon } from '@spriteworld/data';
import { __def as gameDef } from '@Data/gameDef.js';

// ─── Factories ────────────────────────────────────────────────────────────────

const TS = 32;

/** A minimal GridEngine-style observable. */
function makeSubject() {
  const subs = new Set();
  return {
    subscribe(fn) {
      subs.add(fn);
      return { unsubscribe: () => subs.delete(fn) };
    },
    next(v) { [...subs].forEach(fn => fn(v)); },
    get size() { return subs.size; },
  };
}

/** Tiled object with an array of { name, value } properties. */
function trainerObj(name, x, y, props = {}) {
  return {
    name,
    type: 'trainer',
    x: x * TS,
    y: y * TS,
    properties: Object.entries({ 'overworld-texture': 'youngster', ...props })
      .map(([n, value]) => ({ name: n, value })),
  };
}

function makeScene({ objs = [], textures = true, playerPos = { x: 5, y: 9 } } = {}) {
  const events       = new Phaser.Events.EventEmitter();
  const moveFinished = makeSubject();
  const children     = [];
  const anims        = new Set();
  const exclaim      = { setDepth: jest.fn().mockReturnThis(), setOrigin: jest.fn().mockReturnThis(), play: jest.fn(), destroy: jest.fn() };
  const player       = {
    getOppositeFacingDirection: jest.fn(() => 'down'),
    getPosition:                jest.fn(() => playerPos),
  };
  return {
    game:     { events, config: { tilemap: {}, debug: { console: {} } } },
    config:   {},
    mapVars:  {},
    add: {
      group:  () => ({ add: c => children.push(c), getChildren: () => children }),
      sprite: jest.fn(() => exclaim),
    },
    anims: {
      exists:               jest.fn(key => anims.has(key)),
      create:               jest.fn(({ key }) => anims.add(key)),
      generateFrameNumbers: jest.fn(() => []),
    },
    textures:            { exists: jest.fn(() => textures) },
    findInteractions:    jest.fn(type => (type === 'trainer' ? objs : [])),
    getPropertyFromTile: (obj, name) => obj.properties?.find(p => p.name === name)?.value,
    interactTile:        jest.fn(),
    registry:            { set: jest.fn() },
    time:                { delayedCall: jest.fn((_ms, fn) => fn()) },
    characters:          new Map([['player', player]]),
    gridEngine: {
      positionChangeFinished: () => moveFinished,
      addCharacter:           jest.fn(),
    },
    ge_init:   false,
    _children: children,
    _exclaim:  exclaim,
    _player:   player,
    _moveFinished: moveFinished,
  };
}

/** Init + event a trainer interactable over the given scene. */
function setup(sceneOpts) {
  const scene    = makeScene(sceneOpts);
  const trainers = new Trainers(scene);
  trainers.init();
  trainers.event();
  return { scene, trainers };
}

function listen(scene, event) {
  const fn = jest.fn();
  scene.game.events.on(event, fn);
  return fn;
}

beforeEach(() => {
  store.state.game.gameFlags = {};
  store.state.quests = { trainers: {} };
  store.commit.mockClear();
  Trainer.mockClear();
  ScriptRunner.mockClear();
  ScriptRunner._run.mockClear();
  trainerBattle.mockClear();
  buildStoredMon.mockClear();
  gameDef.prizeMoneyMultiplier = 1;
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ─── init ─────────────────────────────────────────────────────────────────────

describe('Trainer init', () => {
  test('creates one Trainer per map object at its tile position', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 3, 4), trainerObj('ben', 7, 2)] });

    expect(Trainer).toHaveBeenCalledTimes(2);
    expect(trainers.trainers).toHaveLength(2);
    expect(scene._children).toHaveLength(2);
    const def = Trainer.mock.calls[0][0];
    expect(def).toMatchObject({ id: 'trainer_joey', type: 'trainer', texture: 'youngster', x: 3, y: 4 });
    expect(trainers.trainers[0].defeatedFlag).toBe('trainer_defeated_joey');
  });

  test('registers an interact tile at the object pixel position', () => {
    const { scene } = setup({ objs: [trainerObj('joey', 3, 4)] });

    expect(scene.interactTile).toHaveBeenCalledWith(
      scene.game.config.tilemap,
      expect.objectContaining({ id: 'trainer_joey', type: 'trainer', x: 3 * TS, y: 4 * TS }),
      0xff8800,
    );
  });

  test('map properties cannot override seen-character or move', () => {
    setup({ objs: [trainerObj('joey', 0, 0, { 'seen-character': 'rival', move: true })] });

    const def = Trainer.mock.calls[0][0];
    expect(def['seen-character']).toBe('player');
    expect(def.move).toBe(false);
  });

  test('seen-radius comes from the map, defaulting to 5', () => {
    setup({ objs: [trainerObj('a', 0, 0, { 'seen-radius': '2' }), trainerObj('b', 1, 0), trainerObj('c', 2, 0, { 'seen-radius': 0 })] });

    expect(Trainer.mock.calls.map(c => c[0]['seen-radius'])).toEqual([2, 5, 0]);
  });

  test('a non-numeric seen-radius falls back to 5', () => {
    setup({ objs: [trainerObj('a', 0, 0, { 'seen-radius': 'far' })] });
    expect(Trainer.mock.calls[0][0]['seen-radius']).toBe(5);
  });

  test('movement-behavior spinner turns on spin', () => {
    setup({ objs: [trainerObj('a', 0, 0, { 'movement-behavior': 'spinner' })] });
    expect(Trainer.mock.calls[0][0].spin).toBe(true);
  });

  test('skips trainers whose only_if fails', () => {
    const onlyIf = { type: 'flag', key: 'got_badge', value: true };
    const { trainers } = setup({ objs: [trainerObj('a', 0, 0, { only_if: onlyIf }), trainerObj('b', 1, 0)] });

    expect(trainers.trainers.map(t => t.obj.name)).toEqual(['b']);
  });

  test('a trainer already defeated is created locked (_spotted)', () => {
    store.state.game.gameFlags.trainer_defeated_joey = true;
    const { trainers } = setup({ objs: [trainerObj('joey', 0, 0), trainerObj('ben', 1, 0)] });

    expect(trainers.trainers[0].char._spotted).toBe(true);
    expect(trainers.trainers[1].char._spotted).toBe(false);
  });

  test('registers the exclamation animation only once per scene', () => {
    const scene = makeScene({ objs: [trainerObj('a', 0, 0)] });
    new Trainers(scene).init();
    new Trainers(scene).init();

    const keys = scene.anims.create.mock.calls.map(c => c[0].key);
    expect(keys.filter(k => k === 'trainer-spotted')).toHaveLength(1);
  });

  test('does nothing on a map with no trainers', () => {
    const { scene, trainers } = setup({ objs: [] });
    expect(trainers.trainers).toEqual([]);
    expect(scene.anims.create).not.toHaveBeenCalled();
  });

  test('adds the trainer to GridEngine when it is already running', () => {
    const scene = makeScene({ objs: [trainerObj('a', 0, 0)] });
    scene.ge_init = true;
    new Trainers(scene).init();

    expect(scene.gridEngine.addCharacter).toHaveBeenCalledWith({ id: 'trainer_a' });
  });

  test('falls back to the red sprite when the texture has no sprite path', () => {
    const { trainers } = setup({ objs: [trainerObj('a', 0, 0)], textures: false });

    expect(trainers.trainers[0].char.setTexture).toHaveBeenCalledWith('red');
    expect(console.warn).toHaveBeenCalledWith('[Trainer] no sprite path for texture:', 'youngster');
  });
});

// ─── spotting the player ──────────────────────────────────────────────────────

describe('Trainer spot sequence', () => {
  test('sight (event-can-see-character with its own id) locks input and shows the intro text', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5, { 'text-intro': 'My Rattata is tops!' })] });
    const textbox = listen(scene, 'textbox-changedata');

    Trainer.mock.calls[0][0]['event-can-see-character']('trainer_joey');

    expect(trainers.trainers[0].char._spotted).toBe(true);
    expect(scene.registry.set).toHaveBeenCalledWith('player_input', false);
    expect(scene.add.sprite).toHaveBeenCalledWith(5 * TS + 16, 5 * TS - 2, 'animation', 21);
    expect(scene._exclaim.play).toHaveBeenCalledWith('trainer-spotted');
    expect(textbox).toHaveBeenCalledWith('My Rattata is tops!');
  });

  test('dismissing the intro text removes the exclamation and walks to the player', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5, { 'text-intro': 'Hi!' })] });
    trainers._onSpotPlayer('trainer_joey');

    const char = trainers.trainers[0].char;
    expect(char.moveTo).not.toHaveBeenCalled();
    scene.game.events.emit('textbox-disable');

    expect(scene._exclaim.destroy).toHaveBeenCalled();
    expect(char.moveTo).toHaveBeenCalledWith({ x: 5, y: 9 }, expect.objectContaining({ noPathFoundStrategy: 'CLOSEST_REACHABLE' }));
  });

  test('without intro text the trainer walks after a timed delay', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5)] });
    trainers._onSpotPlayer('trainer_joey');

    expect(scene.time.delayedCall).toHaveBeenCalledWith(700, expect.any(Function));
    expect(trainers.trainers[0].char.moveTo).toHaveBeenCalled();
  });

  test('a trainer already spotting does not start again', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5)] });
    trainers._onSpotPlayer('trainer_joey');
    trainers._onSpotPlayer('trainer_joey');

    expect(scene.add.sprite).toHaveBeenCalledTimes(1);
  });

  test('a defeated trainer never spots the player', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5)] });
    trainers.trainers[0].char._spotted = false;
    store.state.game.gameFlags.trainer_defeated_joey = true;
    trainers._onSpotPlayer('trainer_joey');

    expect(scene.add.sprite).not.toHaveBeenCalled();
    expect(scene.registry.set).not.toHaveBeenCalled();
  });

  test('an unknown character id is ignored', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5)] });
    trainers._onSpotPlayer('trainer_nobody');
    expect(scene.add.sprite).not.toHaveBeenCalled();
  });
});

// ─── walking up and starting the battle ───────────────────────────────────────

describe('Trainer walk and battle start', () => {
  function spotAndWalk(objProps = {}) {
    const ctx   = setup({ objs: [trainerObj('joey', 5, 5, objProps)] });
    const start = listen(ctx.scene, 'battle-start');
    ctx.trainers._onSpotPlayer('trainer_joey');
    return { ...ctx, start, entry: ctx.trainers.trainers[0] };
  }

  test('the battle waits until the trainer is next to the player', () => {
    const { scene, start, entry } = spotAndWalk();

    entry.char._pos = { x: 5, y: 7 }; // two tiles away
    scene._moveFinished.next({ charId: 'trainer_joey' });
    expect(start).not.toHaveBeenCalled();
    expect(entry.moveSub).not.toBeNull();
  });

  test('other characters finishing a move are ignored', () => {
    const { scene, start, entry } = spotAndWalk();

    entry.char._pos = { x: 5, y: 8 };
    scene._moveFinished.next({ charId: 'player' });
    expect(start).not.toHaveBeenCalled();
  });

  test('arriving next to the player stops, faces them and starts the battle', () => {
    const { scene, start, entry } = spotAndWalk();

    entry.char._pos = { x: 5, y: 8 };
    scene._moveFinished.next({ charId: 'trainer_joey' });

    expect(entry.char.stopMove).toHaveBeenCalledWith(true);
    expect(entry.char.look).toHaveBeenCalledWith('down');
    expect(entry.moveSub).toBeNull();
    expect(scene._moveFinished.size).toBe(0);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][0]).toMatchObject({ kind: 'trainer', name: 'joey' });
  });

  test('the battle config carries the trainer name, sprite, AI and battle lines', () => {
    const { scene, entry } = spotAndWalk({
      'trainer-name':      'YOUNGSTER JOEY',
      'battle-texture':    'youngster_battle',
      'text-battle-start': 'Go!',
      'text-post-defeat':  'Aww.',
      'prize-money':       120,
    });
    entry.char._pos = { x: 5, y: 8 };
    scene._moveFinished.next({ charId: 'trainer_joey' });

    const cfg = trainerBattle.mock.calls[0][1];
    expect(cfg.name).toBe('YOUNGSTER JOEY');
    expect(cfg.sprite).toBe('trainers/youngster_battle.png');
    expect(cfg.prizeMoney).toBe(120);
    expect(typeof cfg.ai).toBe('string');
    expect(cfg.text).toMatchObject({ start: 'Go!', defeat: 'Aww.' });
  });

  test('trainer-items go to the battle as the trainer\'s items (none: an empty list)', () => {
    const items = [{ propertytype: 'inventory-entry', type: 'class', value: { name: 'hyper_potion', qty: 2 } }];
    const { scene, entry } = spotAndWalk({ 'trainer-items': items });
    entry.char._pos = { x: 5, y: 8 };
    scene._moveFinished.next({ charId: 'trainer_joey' });
    expect(trainerBattle.mock.calls[0][1].items).toEqual(items);

    trainerBattle.mockClear();
    const plain = spotAndWalk();
    plain.entry.char._pos = { x: 5, y: 8 };
    plain.scene._moveFinished.next({ charId: 'trainer_joey' });
    expect(trainerBattle.mock.calls[0][1].items).toEqual([]);
  });

  test('the battle sprite falls back to the overworld texture', () => {
    const { scene, entry } = spotAndWalk();
    entry.char._pos = { x: 5, y: 8 };
    scene._moveFinished.next({ charId: 'trainer_joey' });

    expect(trainerBattle.mock.calls[0][1].sprite).toBe('trainers/youngster.png');
  });

  test('with no player on the map the battle starts at once', () => {
    const scene = makeScene({ objs: [trainerObj('joey', 5, 5)] });
    const trainers = new Trainers(scene);
    trainers.init();
    trainers.event();
    const start = listen(scene, 'battle-start');
    scene.characters.delete('player');

    trainers._onSpotPlayer('trainer_joey');
    expect(start).toHaveBeenCalledTimes(1);
  });
});

// ─── battle result ────────────────────────────────────────────────────────────

describe('Trainer battle result', () => {
  function battle(objProps = {}) {
    const ctx = setup({ objs: [trainerObj('joey', 5, 5, objProps)] });
    const entry = ctx.trainers.trainers[0];
    entry.char._pos = { x: 5, y: 8 };
    ctx.trainers._onSpotPlayer('trainer_joey');
    ctx.scene._moveFinished.next({ charId: 'trainer_joey' });
    return { ...ctx, entry };
  }

  test('winning sets the defeated flag and marks the trainer defeated', () => {
    const { scene, entry } = battle();
    scene.game.events.emit('battle-complete', { outcome: 'win' });

    expect(store.commit).toHaveBeenCalledWith('game/PATCH_FLAGS', { trainer_defeated_joey: true });
    expect(store.state.game.gameFlags.trainer_defeated_joey).toBe(true);
    expect(entry.char.setDefeated).toHaveBeenCalled();
  });

  test('losing leaves the trainer undefeated', () => {
    const { scene, entry } = battle();
    scene.game.events.emit('battle-complete', { outcome: 'lose' });

    expect(store.commit).not.toHaveBeenCalled();
    expect(entry.char.setDefeated).not.toHaveBeenCalled();
  });

  test('a post-defeat-script runs once the overworld is back', () => {
    const script = [{ cmd: 'text', text: 'Take this.' }];
    const { scene, entry } = battle({ 'post-defeat-script': script });
    scene.game.events.emit('battle-complete', { outcome: 'win' });
    expect(ScriptRunner).not.toHaveBeenCalled();

    scene.game.events.emit('post-battle-overworld-ready');
    expect(entry.char.look).toHaveBeenLastCalledWith('down');
    expect(ScriptRunner).toHaveBeenCalledWith(scene, script, { owner: 'joey' });
    expect(ScriptRunner._run).toHaveBeenCalledTimes(1);

    scene.game.events.emit('post-battle-overworld-ready');
    expect(ScriptRunner._run).toHaveBeenCalledTimes(1);
  });

  test('no script runs after a win without post-defeat-script', () => {
    const { scene } = battle();
    scene.game.events.emit('battle-complete', { outcome: 'win' });
    scene.game.events.emit('post-battle-overworld-ready');
    expect(ScriptRunner).not.toHaveBeenCalled();
  });
});

// ─── rematches (quests/rematch.js) ─────────────────────────────────────────────

describe('Trainer rematch', () => {
  const team = (species, level) => ({ propertytype: 'rematch-team', type: 'class', value: { pokemon: [{ value: { species, level } }] } });
  const props = {
    'trainer-pokemon': [{ value: { species: 'Rattata', level: 5 } }],
    'rematch-teams':   [team('Pidgey', 20), team('Onix', 30)],
    'text-intro':         'First time!',
    'text-rematch-intro': 'Again!',
    'post-defeat-script': [{ cmd: 'text', text: 'Story.' }],
  };

  function armed(wins = 0) {
    store.state.game.gameFlags = { trainer_defeated_joey: true };
    store.state.quests = { trainers: { joey: { armed: true, wins } } };
    const ctx = setup({ objs: [trainerObj('joey', 5, 5, props)] });
    const entry = ctx.trainers.trainers[0];
    entry.char._pos = { x: 5, y: 8 };
    return { ...ctx, entry };
  }

  test('a beaten trainer that is not armed stays beaten', () => {
    store.state.game.gameFlags = { trainer_defeated_joey: true };
    const { trainers, entry } = setup({ objs: [trainerObj('joey', 5, 5, props)] });
    expect(trainers._isBeaten(trainers.trainers[0])).toBe(true);
    expect(entry).toBeUndefined();
  });

  test('an armed trainer battles again with its rematch intro and the team for its wins', () => {
    const { scene, trainers, entry } = armed(1);
    const starts = listen(scene, 'battle-start');
    const texts  = listen(scene, 'textbox-changedata');
    expect(trainers._isBeaten(entry)).toBe(false);

    trainers._onSpotPlayer('trainer_joey');
    expect(texts).toHaveBeenCalledWith('Again!');
    scene.game.events.emit('textbox-disable');
    scene._moveFinished.next({ charId: 'trainer_joey' });

    expect(starts.mock.calls[0][0].party.map(p => [p.speciesId, p.level])).toEqual([[95, 30]]);
  });

  test('a rematch win counts in the quests store and runs no post-defeat script', () => {
    const { scene, trainers, entry } = armed();
    trainers._onSpotPlayer('trainer_joey');
    scene.game.events.emit('textbox-disable');
    scene._moveFinished.next({ charId: 'trainer_joey' });
    scene.game.events.emit('battle-complete', { outcome: 'win' });
    scene.game.events.emit('post-battle-overworld-ready');

    expect(store.commit).toHaveBeenCalledWith('quests/TRAINER_WON', 'joey');
    expect(store.commit).not.toHaveBeenCalledWith('game/PATCH_FLAGS', expect.anything());
    expect(entry.char.setDefeated).toHaveBeenCalled();
    expect(ScriptRunner).not.toHaveBeenCalled();
  });

  test('trainer-rearmed lets a trainer on this map spot the player again', () => {
    const { scene, entry } = armed();
    entry.char._spotted = true;
    scene.game.events.emit('trainer-rearmed', 'joey');
    expect(entry.char._spotted).toBe(false);
  });
});

// ─── talking to a trainer (Z) ─────────────────────────────────────────────────

describe('Trainer interact', () => {
  test('Z on an undefeated trainer starts the spot sequence', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5, { 'seen-radius': 0 })] });
    scene.game.events.emit('interact-with-obj', { obj: { type: 'trainer', id: 'trainer_joey' } });

    expect(trainers.trainers[0].char.look).toHaveBeenCalledWith('down');
    expect(trainers.trainers[0].char._spotted).toBe(true);
    expect(scene.registry.set).toHaveBeenCalledWith('player_input', false);
  });

  test('Z on a defeated trainer shows text-post-defeat, then they turn back', () => {
    store.state.game.gameFlags.trainer_defeated_joey = true;
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5, { 'text-post-defeat': 'You are strong.' })] });
    const textbox = listen(scene, 'textbox-changedata');
    const char = trainers.trainers[0].char;
    char._facing = 'left';

    scene.game.events.emit('interact-with-obj', { obj: { type: 'trainer', id: 'trainer_joey' } });
    expect(char.look).toHaveBeenLastCalledWith('down');
    expect(textbox).toHaveBeenCalledWith('You are strong.');

    scene.game.events.emit('textbox-disable');
    expect(char.look).toHaveBeenLastCalledWith('left');
    expect(scene.add.sprite).not.toHaveBeenCalled();
  });

  test('Z on a defeated trainer with no post-defeat text turns them straight back', () => {
    store.state.game.gameFlags.trainer_defeated_joey = true;
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5)] });
    const textbox = listen(scene, 'textbox-changedata');
    const char = trainers.trainers[0].char;
    char._facing = 'right';

    scene.game.events.emit('interact-with-obj', { obj: { type: 'trainer', id: 'trainer_joey' } });
    expect(textbox).not.toHaveBeenCalled();
    expect(char.look).toHaveBeenLastCalledWith('right');
  });

  test('other object types and unknown trainers are ignored', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5)] });
    scene.game.events.emit('interact-with-obj', { obj: { type: 'npc', id: 'trainer_joey' } });
    scene.game.events.emit('interact-with-obj', { obj: { type: 'trainer', id: 'trainer_nobody' } });

    expect(trainers.trainers[0].char.look).not.toHaveBeenCalled();
  });

  test('destroy stops listening and drops a pending walk', () => {
    const { scene, trainers } = setup({ objs: [trainerObj('joey', 5, 5)] });
    trainers._onSpotPlayer('trainer_joey');
    expect(scene._moveFinished.size).toBe(1);

    trainers.destroy();
    expect(scene._moveFinished.size).toBe(0);
    expect(scene.game.events.listenerCount('interact-with-obj')).toBe(0);
    expect(scene.game.events.listenerCount('post-battle-overworld-ready')).toBe(0);
  });
});

// ─── prize money ──────────────────────────────────────────────────────────────

describe('Trainer prize money', () => {
  const t = () => new Trainers(makeScene());

  test('uses the prize-money property when set', () => {
    expect(t()._calcPrizeMoney(trainerObj('a', 0, 0, { 'prize-money': '300' }), [{ level: 50 }])).toBe(300);
  });

  test('a negative or invalid prize-money is clamped to 0', () => {
    expect(t()._calcPrizeMoney(trainerObj('a', 0, 0, { 'prize-money': -10 }), [])).toBe(0);
    expect(t()._calcPrizeMoney(trainerObj('a', 0, 0, { 'prize-money': 'lots' }), [])).toBe(0);
  });

  test('otherwise it is the highest party level × 50', () => {
    expect(t()._calcPrizeMoney(trainerObj('a', 0, 0), [{ level: 9 }, { level: 14 }, { level: 11 }])).toBe(700);
  });

  test('the game prizeMoneyMultiplier scales the formula', () => {
    gameDef.prizeMoneyMultiplier = 2;
    expect(t()._calcPrizeMoney(trainerObj('a', 0, 0), [{ level: 10 }])).toBe(1000);
  });

  test('an empty party pays level 1 × 50', () => {
    expect(t()._calcPrizeMoney(trainerObj('a', 0, 0), [])).toBe(50);
  });
});

// ─── team parsing ─────────────────────────────────────────────────────────────

describe('Trainer team parsing', () => {
  const parse = (team) => new Trainers(makeScene())._parseTrainerTeam(trainerObj('a', 0, 0, { 'trainer-pokemon': team }));

  test('parses the legacy JSON string format', () => {
    const party = parse(JSON.stringify([{ species: 'Pidgey', level: 9 }, { species: 'Rattata', level: 11 }]));

    expect(party.map(p => [p.speciesId, p.level])).toEqual([[16, 9], [19, 11]]);
    expect(party[0]).toMatchObject({ game: 'firered', trainer: true });
  });

  test('parses the Tiled list format and caps the party at six', () => {
    const entry = { propertytype: 'mon', type: 'class', value: { species: 'Geodude', level: 12 } };
    const party = parse(Array(8).fill(entry));

    expect(party).toHaveLength(6);
    expect(party[0]).toMatchObject({ speciesId: 74, level: 12 });
  });

  test('list entries without a species are skipped', () => {
    const party = parse([{ value: { species: 'Onix', level: 14 } }, { value: { level: 5 } }]);
    expect(party.map(p => p.speciesId)).toEqual([95]);
  });

  test('unknown species are dropped', () => {
    expect(parse(JSON.stringify([{ species: 'Missingno', level: 5 }, { species: 'Onix', level: 14 }])).map(p => p.speciesId)).toEqual([95]);
  });

  test('invalid JSON or no team gives an empty party', () => {
    expect(parse('{not json')).toEqual([]);
    expect(parse(undefined)).toEqual([]);
  });

  test('a missing level defaults to 1', () => {
    expect(parse(JSON.stringify([{ species: 'Onix' }]))[0].level).toBe(1);
  });

  test('move1-4 become full moves with max PP', () => {
    const [mon] = parse([{ value: { species: 'Geodude', level: 12, move1: 'tackle', move2: 'rock throw', move3: ' ', move4: 'mystery' } }]);

    expect(mon.moves).toEqual([
      { name: 'tackle',     pp: { max: 35, current: 35 } },
      { name: 'rock throw', pp: { max: 15, current: 15 } },
      { name: 'mystery',    pp: { max: 5,  current: 5 } },
    ]);
  });

  test('legacy moves[] names are expanded, objects kept, capped at four', () => {
    const custom = { name: 'rock throw', pp: { max: 1, current: 1 } };
    const [mon] = parse(JSON.stringify([{ species: 'Onix', level: 14, moves: ['tackle', custom, 'tackle', 'tackle', 'tackle'] }]));

    expect(mon.moves).toHaveLength(4);
    expect(mon.moves[0]).toEqual({ name: 'tackle', pp: { max: 35, current: 35 } });
    expect(mon.moves[1]).toEqual(custom);
  });

  test('with no moves given, moves are left for buildStoredMon to roll', () => {
    const [mon] = parse(JSON.stringify([{ species: 'Onix', level: 14 }]));
    expect(mon.moves).toBeUndefined();
  });
});
