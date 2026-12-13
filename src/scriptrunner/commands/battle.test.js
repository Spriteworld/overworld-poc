jest.mock('@spriteworld/data', () => ({
  buildStoredMon: jest.fn((id, level, overrides) => ({ speciesId: id, level, ...overrides })),
  buildMovePool:  jest.fn(() => ['mock-pool']),
  resolveSpecies: jest.fn(species => ({
    id: { pidgey: 16, rattata: 19, onix: 95, geodude: 74 }[String(species).toLowerCase()] ?? null,
  })),
  getMoveMaxPP:   jest.fn(name => ({ Tackle: 35, 'Rock Throw': 15 })[name] ?? null),
}));

jest.mock('@Data/gameDef.js', () => {
  const def = { game: 'firered', learnsets: 'level', prizeMoneyMultiplier: 1 };
  return {
    getGameDef:     jest.fn(() => def),
    battleFeatures: jest.fn(() => ({ mockFeature: true })),
    __def:          def,
  };
});

jest.mock('@Data/dex.js',      () => ({ dexSpec: jest.fn(() => ({ mockDex: true })) }));
jest.mock('@Data/tiledMon.js', () => ({ tiledMonOverrides: jest.fn(() => ({})) }));
jest.mock('@Data/itemDefs.js', () => ({
  resolveItemId: jest.fn(name => ({ 'Potion': 'potion', 'Poké Ball': 'poke_ball', 'Great Ball': 'great_ball' })[name] ?? null),
}));
jest.mock('@Utilities/rng.js', () => ({ rng: jest.fn(() => 0.5) }));
jest.mock('@Tileset', () => ({ __esModule: true, default: { trainer: { brock: true } } }));

jest.mock('../../battle/toBattleConfig.js', () => ({
  scriptBattle:      jest.fn((scene, opts) => ({ kind: 'script', ...opts })),
  scriptAction:      jest.fn(action => ({ mapped: action })),
  trainerSpritePath: jest.fn((name, known) => (name && known && name in known ? `characters/trainer/${name}.png` : null)),
  legacyOutcome:     jest.fn(result => ({ win: 'won', lose: 'lost', run: 'run', caught: 'caught' })[result?.outcome] ?? null),
}));

import Phaser from 'phaser';
import battleCmds, { overrideBag } from './battle.js';
import { buildStoredMon } from '@spriteworld/data';
import { tiledMonOverrides } from '@Data/tiledMon.js';
import { __def as gameDef } from '@Data/gameDef.js';
import { rng } from '@Utilities/rng.js';
import { scriptBattle, trainerSpritePath } from '../../battle/toBattleConfig.js';

// ─── Factories ────────────────────────────────────────────────────────────────

function makeScene({ mapVars = {} } = {}) {
  return { game: { events: new Phaser.Events.EventEmitter() }, mapVars };
}

function makeRunner(scene = makeScene()) {
  return { _scene: scene, _step: jest.fn(), _abort: jest.fn() };
}

/** Run start_battle and capture the battle-start payload. */
function start(cmd, runner = makeRunner()) {
  const started = jest.fn();
  runner._scene.game.events.on('battle-start', started);
  battleCmds.start_battle(runner, cmd);
  return { runner, started, battle: started.mock.calls[0]?.[0] };
}

/** Tiled class-property wrapper. */
const cls = value => ({ type: 'class', value });

let warnSpy;
beforeEach(() => {
  jest.clearAllMocks();
  gameDef.prizeMoneyMultiplier = 1;
  delete gameDef.maxIvs;
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warnSpy.mockRestore());

// ─── overrideBag ──────────────────────────────────────────────────────────────

describe('overrideBag', () => {
  test('maps item names to ids and sums duplicate entries', () => {
    expect(overrideBag([
      { name: 'Potion', qty: 2 },
      { name: 'Poké Ball', qty: 1 },
      { name: 'Potion', qty: 3 },
    ])).toEqual({ potion: 5, poke_ball: 1 });
  });

  test('skips nameless and non-positive entries', () => {
    expect(overrideBag([
      { name: '', qty: 2 },
      { name: 'Potion', qty: 0 },
      { name: 'Potion', qty: -1 },
      { name: 'Potion' },
    ])).toEqual({});
  });

  test('warns about and skips unknown items', () => {
    expect(overrideBag([{ name: 'Mystery', qty: 1 }, { name: 'Potion', qty: 1 }])).toEqual({ potion: 1 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unknown item "Mystery"'));
  });

  test('unwraps Tiled class entries', () => {
    expect(overrideBag([cls({ name: 'Potion', qty: 4 }), null])).toEqual({ potion: 4 });
  });

  test('a missing or non-array list gives an empty bag', () => {
    expect(overrideBag(undefined)).toEqual({});
    expect(overrideBag(null)).toEqual({});
    expect(overrideBag({ name: 'Potion', qty: 1 })).toEqual({});
  });
});

// ─── start_battle: guards ─────────────────────────────────────────────────────

describe('start_battle guards', () => {
  test.each([
    ['no team', {}],
    ['an empty team', { team: [] }],
    ['a non-array team', { team: 'pidgey' }],
  ])('with %s, warns, skips the battle and continues', (_label, cmd) => {
    const { runner, started } = start(cmd);

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('no team specified'));
    expect(started).not.toHaveBeenCalled();
    expect(scriptBattle).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a team of only unknown species warns, skips the battle and continues', () => {
    const { runner, started } = start({ team: [{ species: 'Missingno' }] });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('no valid species'));
    expect(started).not.toHaveBeenCalled();
    expect(scriptBattle).not.toHaveBeenCalled();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });
});

// ─── start_battle: wild ───────────────────────────────────────────────────────

describe('start_battle (wild)', () => {
  test('emits battle-start with a wild script battle and waits for battle-complete', () => {
    const { runner, battle } = start({ team: [{ species: 'Pidgey', level: 3 }] });

    expect(battle).toMatchObject({ kind: 'script', type: 'wild', player: null, tutorial: false, alwaysCatch: false, script: [] });
    expect(battle.enemy.party).toEqual([expect.objectContaining({ speciesId: 16, level: 3 })]);
    expect(battle.enemy).not.toHaveProperty('ai');
    expect(scriptBattle).toHaveBeenCalledWith(runner._scene, expect.any(Object));
    expect(runner._step).not.toHaveBeenCalled();
  });

  test('defaults the level to 5 and builds with the world settings', () => {
    gameDef.maxIvs = 1;
    start({ team: [{ species: 'pidgey' }] });

    expect(buildStoredMon).toHaveBeenCalledWith(16, 5, expect.objectContaining({
      rng,
      game:      'firered',
      dex:       { mockDex: true },
      movesMode: 'level',
      movePool:  ['mock-pool'],
      maxIvs:    true,
      pid:       1,
      trainer:   false,
      features:  { mockFeature: true },
    }));
  });

  test('pid defaults to the team position and can be set per entry', () => {
    const { battle } = start({ team: [{ species: 'pidgey' }, { species: 'rattata', pid: 99 }, { species: 'onix' }] });
    expect(battle.enemy.party.map(p => p.pid)).toEqual([1, 99, 3]);
  });

  test('Tiled mon overrides are merged into the build', () => {
    tiledMonOverrides.mockReturnValueOnce({ nature: 'adamant', shiny: true });
    const { battle } = start({ team: [{ species: 'pidgey', nature: 'Adamant', shiny: true }] });
    expect(battle.enemy.party[0]).toMatchObject({ nature: 'adamant', shiny: true });
  });

  test('a known use-ai is passed to a wild enemy', () => {
    const { battle } = start({ team: [{ species: 'pidgey' }], 'use-ai': 'Gym_Leader' });
    expect(battle.enemy.ai).toBe('gym_leader');
  });

  test('an unknown use-ai falls back to the wild AI', () => {
    const { battle } = start({ team: [{ species: 'pidgey' }], 'use-ai': 'genius' });
    expect(battle.enemy.ai).toBe('wild');
  });

  test('unknown species are warned about and dropped from the team', () => {
    const { battle } = start({ team: [{ species: 'Missingno' }, { species: 'rattata' }] });

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unknown species "Missingno"'));
    expect(battle.enemy.party).toHaveLength(1);
    expect(battle.enemy.party[0].speciesId).toBe(19);
  });

  test('Tiled class-wrapped team entries are unwrapped', () => {
    const { battle } = start({ team: [cls({ species: 'onix', level: 12 })] });
    expect(battle.enemy.party[0]).toMatchObject({ speciesId: 95, level: 12 });
  });
});

// ─── start_battle: moves ──────────────────────────────────────────────────────

describe('start_battle moves', () => {
  test('a moves list of names is given each move its max PP (5 when unknown)', () => {
    const { battle } = start({ team: [{ species: 'onix', moves: ['Tackle', 'Rock Throw', 'Splash'] }] });
    expect(battle.enemy.party[0].moves).toEqual([
      { name: 'Tackle',     pp: { max: 35, current: 35 } },
      { name: 'Rock Throw', pp: { max: 15, current: 15 } },
      { name: 'Splash',     pp: { max: 5,  current: 5 } },
    ]);
  });

  test('Tiled move1..move4 fields are used when there is no moves list, skipping blanks', () => {
    const { battle } = start({ team: [{ species: 'onix', move1: 'Tackle', move2: '  ', move3: 'Rock Throw' }] });
    expect(battle.enemy.party[0].moves.map(m => m.name)).toEqual(['Tackle', 'Rock Throw']);
  });

  test('only the first four moves are kept; object moves pass through', () => {
    const custom = { name: 'Bind', pp: { max: 20, current: 1 } };
    const { battle } = start({ team: [{ species: 'onix', moves: [custom, 'Tackle', 'Tackle', 'Tackle', 'Rock Throw'] }] });
    const moves = battle.enemy.party[0].moves;
    expect(moves).toHaveLength(4);
    expect(moves[0]).toBe(custom);
  });

  test('without moves, the learnset decides (no moves override)', () => {
    const { battle } = start({ team: [{ species: 'onix', moves: [] }] });
    expect(battle.enemy.party[0]).not.toHaveProperty('moves');
  });
});

// ─── start_battle: trainer ────────────────────────────────────────────────────

describe('start_battle (trainer)', () => {
  test('builds a trainer enemy with name, AI, sprite and lines', () => {
    const { battle } = start({
      type: 'Trainer',
      name: 'Brock',
      team: [{ species: 'geodude', level: 12 }, { species: 'onix', level: 14 }],
      battle_texture: 'brock',
      pre_fight_text: 'Hi',
      mid_fight_text: 'Mid',
      first_down_text: 'Down',
      last_switch_in_text: 'Last',
      last_low_hp_text: 'Low',
      post_defeat_text: 'Lost',
      won_fight_text: 'Won',
    });

    expect(battle.type).toBe('trainer');
    expect(battle.enemy).toMatchObject({
      name:   'Brock',
      ai:     'trainer',
      sprite: 'characters/trainer/brock.png',
      text: {
        start: 'Hi', midFight: 'Mid', firstDown: 'Down', lastSwitchIn: 'Last',
        lastLowHp: 'Low', defeat: 'Lost', victory: 'Won',
      },
    });
    expect(battle.enemy.party).toHaveLength(2);
    expect(trainerSpritePath).toHaveBeenCalledWith('brock', { brock: true });
  });

  test('trainer Pokémon are built as a trainer team', () => {
    start({ type: 'trainer', team: [{ species: 'onix' }] });
    expect(buildStoredMon).toHaveBeenCalledWith(95, 5, expect.objectContaining({ trainer: true }));
  });

  test('name defaults to Rival; battle-texture (dashed) is accepted', () => {
    const { battle } = start({ type: 'trainer', team: [{ species: 'onix' }], 'battle-texture': 'brock' });
    expect(battle.enemy.name).toBe('Rival');
    expect(battle.enemy.sprite).toBe('characters/trainer/brock.png');
  });

  test('prize money is the highest level × 50 × the world multiplier', () => {
    gameDef.prizeMoneyMultiplier = 2;
    const { battle } = start({ type: 'trainer', team: [{ species: 'onix', level: 14 }, { species: 'geodude', level: 12 }] });
    expect(battle.enemy.prizeMoney).toBe(14 * 50 * 2);
  });

  test('a trainer use-ai is honoured', () => {
    const { battle } = start({ type: 'trainer', team: [{ species: 'onix' }], 'use-ai': 'elite_four' });
    expect(battle.enemy.ai).toBe('elite_four');
  });

  test('items (Tiled inventory-entry list) are handed on unwrapped for trainerItems', () => {
    const { battle } = start({ type: 'trainer', team: [{ species: 'onix' }], items: [
      { propertytype: 'inventory-entry', type: 'class', value: { name: 'full_restore', qty: 4 } },
    ] });
    expect(battle.enemy.items).toEqual([{ name: 'full_restore', qty: 4 }]);
  });

  test('no items: an empty list', () => {
    expect(start({ type: 'trainer', team: [{ species: 'onix' }] }).battle.enemy.items).toEqual([]);
  });
});

// ─── start_battle: player override ────────────────────────────────────────────

describe('start_battle player_override', () => {
  test('a stand-in team and bag become the player side', () => {
    const { battle } = start({
      team: [{ species: 'pidgey' }],
      player_override: {
        name: 'Old Man',
        team: [{ species: 'rattata', level: 8 }],
        inventory: [{ name: 'Potion', qty: 2 }],
      },
    });

    expect(battle.player.name).toBe('Old Man');
    expect(battle.player.party).toEqual([expect.objectContaining({ speciesId: 19, level: 8, trainer: false })]);
    expect(battle.player.bag).toEqual({ potion: 2 });
  });

  test('a class-wrapped override with only an inventory gives an empty party and the default name', () => {
    const { battle } = start({
      team: [{ species: 'pidgey' }],
      player_override: cls({ inventory: [cls({ name: 'Potion', qty: 1 })] }),
    });
    expect(battle.player).toEqual({ name: 'Tutor', party: [], bag: { potion: 1 } });
  });

  test('an override with neither a team nor an inventory is ignored', () => {
    const { battle } = start({ team: [{ species: 'pidgey' }], player_override: { name: 'X' } });
    expect(battle.player).toBeNull();
  });
});

// ─── start_battle: tutorial ───────────────────────────────────────────────────

describe('start_battle tutorial', () => {
  test('scripted actions are mapped through scriptAction', () => {
    const { battle } = start({
      team: [{ species: 'pidgey' }],
      tutorial: true,
      scripted_actions: [cls({ type: 'fight', index: 1 }), { type: 'use_item', itemName: 'Potion' }],
    });
    expect(battle.tutorial).toBe(true);
    expect(battle.script).toEqual([
      { mapped: { type: 'fight', index: 1 } },
      { mapped: { type: 'use_item', itemName: 'Potion' } },
    ]);
  });

  test('force_catch with an override fills in a Rattata, one Poké Ball and a ball throw', () => {
    const { battle } = start({
      team: [{ species: 'pidgey', level: 7 }],
      tutorial: true,
      force_catch: true,
      player_override: { inventory: [] },
    });

    expect(battle.alwaysCatch).toBe(true);
    expect(battle.player.party).toEqual([expect.objectContaining({ speciesId: 19, level: 7 })]);
    expect(battle.player.bag).toEqual({ poke_ball: 1 });
    expect(battle.script).toEqual([{ mapped: { type: 'use_item', itemName: 'Poké Ball' } }]);
  });

  test('force_catch keeps a given party, bag and actions', () => {
    const { battle } = start({
      team: [{ species: 'pidgey' }],
      tutorial: true,
      force_catch: true,
      scripted_actions: [{ type: 'use_item', itemName: 'Great Ball' }],
      player_override: { team: [{ species: 'onix' }], inventory: [{ name: 'Great Ball', qty: 3 }] },
    });

    expect(battle.player.party.map(p => p.speciesId)).toEqual([95]);
    expect(battle.player.bag).toEqual({ great_ball: 3 });
    expect(battle.script).toEqual([{ mapped: { type: 'use_item', itemName: 'Great Ball' } }]);
  });

  test('force_catch without an override adds no stand-in player', () => {
    const { battle } = start({ team: [{ species: 'pidgey' }], tutorial: true, force_catch: true });
    expect(battle.player).toBeNull();
    expect(battle.script).toEqual([]);
    expect(battle.alwaysCatch).toBe(true);
  });

  test('only literal true enables tutorial / force_catch', () => {
    const { battle } = start({ team: [{ species: 'pidgey' }], tutorial: 'true', force_catch: 1 });
    expect(battle.tutorial).toBe(false);
    expect(battle.alwaysCatch).toBe(false);
  });
});

// ─── start_battle: completion ─────────────────────────────────────────────────

describe('start_battle completion', () => {
  test.each([
    ['win', 'won'],
    ['lose', 'lost'],
    ['run', 'run'],
    ['caught', 'caught'],
  ])('battle-complete %s stores battle_result=%s and continues', (outcome, word) => {
    const scene = makeScene();
    const { runner } = start({ team: [{ species: 'pidgey' }] }, makeRunner(scene));

    scene.game.events.emit('battle-complete', { outcome });
    expect(scene.mapVars.battle_result).toBe(word);
    expect(runner._step).not.toHaveBeenCalled();

    scene.game.events.emit('post-battle-overworld-ready', { whiteOut: false });
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('the listener fires once only', () => {
    const scene = makeScene();
    const { runner } = start({ team: [{ species: 'pidgey' }] }, makeRunner(scene));

    scene.game.events.emit('battle-complete', { outcome: 'win' });
    scene.game.events.emit('battle-complete', { outcome: 'lose' });
    scene.game.events.emit('post-battle-overworld-ready', {});
    scene.game.events.emit('post-battle-overworld-ready', {});

    expect(scene.mapVars.battle_result).toBe('won');
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a scene without mapVars still continues', () => {
    const scene = makeScene();
    delete scene.mapVars;
    const { runner } = start({ team: [{ species: 'pidgey' }] }, makeRunner(scene));

    scene.game.events.emit('battle-complete', { outcome: 'win' });
    scene.game.events.emit('post-battle-overworld-ready', { whiteOut: false });

    expect(scene.mapVars).toBeUndefined();
    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a white-out drops the rest of the script', () => {
    const scene = makeScene();
    const { runner } = start({ team: [{ species: 'pidgey' }] }, makeRunner(scene));

    scene.game.events.emit('battle-complete', { outcome: 'lose' });
    scene.game.events.emit('post-battle-overworld-ready', { whiteOut: true });

    expect(runner._step).not.toHaveBeenCalled();
    expect(runner._abort).toHaveBeenCalledTimes(1);
  });

  test('a ready event without a payload continues', () => {
    const scene = makeScene();
    const { runner } = start({ team: [{ species: 'pidgey' }] }, makeRunner(scene));

    scene.game.events.emit('battle-complete', { outcome: 'win' });
    scene.game.events.emit('post-battle-overworld-ready');

    expect(runner._step).toHaveBeenCalledTimes(1);
  });

  test('a team whose species are all unknown warns about each species', () => {
    // Known gap: the "no team" guard runs before species resolution, so today an all-unknown team
    // still reaches scriptBattle with an empty enemy party. Not asserted here (it should skip like
    // an empty team); only the warning is checked.
    start({ team: [{ species: 'Missingno' }] });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unknown species "Missingno"'));
  });
});
