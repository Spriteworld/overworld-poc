import { buildStoredMon } from '@spriteworld/data';
import store from '../store/index.js';
import { setGameDef, getGameDef } from '@Data/gameDef.js';
import {
  storeBag, ownedBadges, caughtSpecies, timeOfDay, worldFeatures, trainerSpritePath, nuzlockeFlag,
  wildBattle, trainerBattle, trainerLines, trainerItems, scriptBattle, scriptAction, legacyOutcome,
  sceneVolume, evolutionPayload, commitEvolution, launchPayload,
} from './toBattleConfig.js';

const scene = (time) => ({
  config: { tilemap: { properties: [{ name: 'map-settings', value: { 'battle-theme': 'cave' } }] } },
  game: { scene: { getScene: () => (time ? { time } : null) } },
});
const mon = (species, level, o = {}) => buildStoredMon(species, level, { game: getGameDef().game, rng: () => 0.5, ...o });

beforeEach(() => {
  setGameDef({});
  store.commit('party/RESET');
});

describe('toBattleConfig pieces', () => {
  test('storeBag lists the battle pockets and takes items through bag/USE_ITEM', () => {
    const s = {
      state: { bag: { items: [{ id: 'x_attack', quantity: 2 }], medicine: [{ id: 'potion', quantity: 3 }], pokeballs: [{ id: 'poke_ball', quantity: 5 }], keyItems: [{ id: 'bicycle', quantity: 1 }] } },
      commit: jest.fn(),
    };
    const bag = storeBag(s);
    expect(bag.list()).toEqual([['x_attack', 2], ['potion', 3], ['poke_ball', 5]]);
    bag.remove('potion');
    expect(s.commit).toHaveBeenCalledWith('bag/USE_ITEM', 'potion');
  });

  test('ownedBadges numbers the gameDef badge flags that are set', () => {
    const def = { badgeFlags: ['b1', 'b2', 'b3'] };
    expect(ownedBadges({ b1: true, b3: true }, def)).toEqual([1, 3]);
    expect(ownedBadges({}, {})).toEqual([]);
  });

  test('caughtSpecies keeps the caught entries only', () => {
    expect(caughtSpecies({ 1: { seen: true, caught: true }, 4: { seen: true, caught: false }, 25: { caught: true } })).toEqual([1, 25]);
  });

  test('timeOfDay: evening counts as night', () => {
    expect(timeOfDay({ morning: true })).toBe('morning');
    expect(timeOfDay({ evening: true })).toBe('night');
    expect(timeOfDay({ night: true })).toBe('night');
    expect(timeOfDay({ day: true })).toBe('day');
    expect(timeOfDay(undefined)).toBe('day');
  });

  test('worldFeatures carries the EXP rate', () => {
    expect(worldFeatures({ battleFeatures: { catchExp: true }, expRateMultiplier: 2 })).toMatchObject({ catchExp: true, expMultiplier: 2 });
  });

  test('trainerSpritePath checks the shipped names when given', () => {
    expect(trainerSpritePath('brock')).toBe('characters/trainer/brock.png');
    expect(trainerSpritePath('brock', { brock: () => {} })).toBe('characters/trainer/brock.png');
    expect(trainerSpritePath('ace_trainer', { brock: () => {} })).toBeNull();
    expect(trainerSpritePath('')).toBeNull();
  });

  test('nuzlockeFlag only in nuzlocke mode with a zone', () => {
    expect(nuzlockeFlag({ tableId: 'route1' }, { gameMode: 'nuzlocke' })).toBe('nuzlocke_caught_route1_grass');
    expect(nuzlockeFlag({ tableId: 'route1', section: 'surf' }, { gameMode: 'nuzlocke' })).toBe('nuzlocke_caught_route1_surf');
    expect(nuzlockeFlag({ tableId: 'route1' }, { gameMode: 'normal' })).toBeNull();
    expect(nuzlockeFlag(null, { gameMode: 'nuzlocke' })).toBeNull();
  });

  test('scriptAction maps the script entries', () => {
    expect(scriptAction({ type: 'use_item', itemName: 'Poké Ball' })).toEqual({ type: 'ball', slot: 0, item: 'poke_ball' });
    expect(scriptAction({ type: 'use_item', itemName: 'Potion' })).toEqual({ type: 'item', slot: 0, item: 'potion' });
    expect(scriptAction({ type: 'fight', moveIndex: 1 })).toEqual({ type: 'fight', slot: 0, moveIndex: 1 });
    expect(scriptAction({ type: 'run', slot: 0 })).toEqual({ type: 'run', slot: 0 });
  });

  test('legacyOutcome gives the words scripts compare', () => {
    expect(['win', 'lose', 'draw', 'run', 'fled', 'caught'].map(outcome => legacyOutcome({ outcome })))
      .toEqual(['won', 'lost', 'lost', 'run', 'run', 'caught']);
    expect(legacyOutcome(null)).toBeNull();
  });
});

describe('toBattleConfig builders', () => {
  test('wildBattle: the live party, the scene background, the time of day', () => {
    const wild = mon(16, 3);
    const p = wildBattle(scene({ night: true }), wild);
    expect(p.battle).toMatchObject({ type: 'wild', generation: 3, enemy: { party: [wild] }, field: { timeOfDay: 'night' } });
    expect(p.battle.player.party).toBe(store.state.party.list);
    expect(typeof p.battle.player.bag.list).toBe('function');
    expect(p.battle.seed).toBeGreaterThanOrEqual(0);
    expect(p.assets).toEqual({ basePath: '/', background: 'cave' });
    expect(p.meta).toEqual({ writeBack: true, nuzlockeFlag: null, kind: 'wild', isTrainer: false });
  });

  test('wildBattle in a nuzlocke: a used zone cannot catch, a fresh one carries its flag', () => {
    setGameDef({ gameMode: 'nuzlocke' });
    const zone = { tableId: 'route1', section: 'grass' };
    expect(wildBattle(scene(), mon(16, 3), { zone }).meta.nuzlockeFlag).toBe('nuzlocke_caught_route1_grass');
    store.commit('game/PATCH_FLAGS', { nuzlocke_caught_route1_grass: true });
    const used = wildBattle(scene(), mon(16, 3), { zone });
    expect(used.battle.options).toEqual({ canCatch: false });
    expect(used.meta.nuzlockeFlag).toBeNull();
    store.commit('game/PATCH_FLAGS', { nuzlocke_caught_route1_grass: false });
  });

  test('trainerBattle: name, AI, prize money, sprite and the defeat / victory text', () => {
    const p = trainerBattle(scene(), {
      name: 'BROCK', party: [mon(74, 12)], ai: 'leader', prizeMoney: 1386,
      sprite: 'characters/trainer/brock.png', text: { defeat: 'I took you for granted.', victory: '  ' },
    });
    expect(p.battle.enemy).toMatchObject({ name: 'BROCK', ai: 'leader', trainerClass: 'leader', prizeMoney: 1386, sprite: 'characters/trainer/brock.png', text: { defeat: 'I took you for granted.' } });
    expect(p.battle.enemy.text).not.toHaveProperty('victory');
    expect(p.meta).toMatchObject({ kind: 'trainer', isTrainer: true, writeBack: true });
  });

  test('trainerItems: inventory entries expand by qty; names, ids and Tiled class wrappers all resolve', () => {
    expect(trainerItems([{ name: 'full_restore', qty: 2 }, 'Hyper Potion',
      { type: 'class', value: { name: 'FULL_HEAL' } }], 3)).toEqual(['full_restore', 'full_restore', 'hyper_potion', 'full_heal']);
    expect(trainerItems(undefined, 3)).toEqual([]);
    expect(trainerItems([{ name: '', qty: 1 }, { name: 'potion', qty: 0 }], 3)).toEqual([]);
  });

  test('trainerItems drops what a trainer cannot use and anything past four, with a warning', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(trainerItems(['poke_ball', 'revive', 'not_an_item', 'x_attack'], 3)).toEqual(['x_attack']);
    expect(trainerItems([{ name: 'full_restore', qty: 6 }], 3)).toEqual(Array(4).fill('full_restore'));
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });

  test('trainerBattle: items become enemy.items; none leaves it out', () => {
    const p = trainerBattle(scene(), { name: 'TERRY', party: [mon(18, 59)], ai: 'champions',
      items: [{ name: 'full_restore', qty: 4 }] });
    expect(p.battle.enemy.items).toEqual(Array(4).fill('full_restore'));
    expect(trainerBattle(scene(), { name: 'JOEY', party: [mon(19, 5)] }).battle.enemy).not.toHaveProperty('items');
  });

  test('trainerLines: every in-battle line, blanks left out', () => {
    const text = { start: 'Go!', firstDown: ['Hm.', 'Not bad.'], lastSwitchIn: 'Last one!', lastLowHp: 'Hang on!',
      defeat: 'Aww.', victory: 'Ha!', midFight: '' };
    expect(trainerLines(text, 3)).toEqual({ start: 'Go!', firstDown: ['Hm.', 'Not bad.'], lastSwitchIn: 'Last one!',
      lastLowHp: 'Hang on!', defeat: 'Aww.', victory: 'Ha!' });
    expect(trainerLines({ start: ' ', firstDown: [] })).toEqual({});
  });

  test('trainerLines: midFight is the last-Pokémon line, at low HP for a trainer with one Pokémon', () => {
    expect(trainerLines({ midFight: 'Last one!' }, 2)).toEqual({ lastSwitchIn: 'Last one!' });
    expect(trainerLines({ midFight: 'Hang on!' }, 1)).toEqual({ lastLowHp: 'Hang on!' });
    expect(trainerLines({ midFight: 'x', lastSwitchIn: 'y' }, 2)).toEqual({ lastSwitchIn: 'y' });
  });

  test('trainerBattle passes the mid-battle lines on as enemy.text', () => {
    const p = trainerBattle(scene(), { name: 'MISTY', party: [mon(120, 18), mon(121, 21)],
      text: { start: 'Ready?', midFight: 'You\'re tougher than you look!' } });
    expect(p.battle.enemy.text).toEqual({ start: 'Ready?', lastSwitchIn: 'You\'re tougher than you look!' });
  });

  test('trainerBattle follows the Battle Style option (SHIFT by default)', () => {
    expect(trainerBattle(scene(), { name: 'JOEY', party: [mon(19, 5)] }).battle.options).toEqual({ battleStyle: 'shift' });
    store.commit('game/SET_BATTLE_STYLE', 'set');
    expect(trainerBattle(scene(), { name: 'JOEY', party: [mon(19, 5)] }).battle.options).toEqual({ battleStyle: 'set' });
    store.commit('game/SET_BATTLE_STYLE', 'shift');
  });

  test('every battle payload hands the battle message box the text placeholders', () => {
    store.state.game.rivalName = 'Gary';
    const p = wildBattle(scene(), mon(16, 3));
    expect(typeof p.formatText).toBe('function');
    expect(p.formatText('{rival} and POK{e}MON')).toBe('Gary and POKéMON');
  });

  test('trainerBattle fills placeholders in the name and lines (the saved rival name)', () => {
    store.state.game.rivalName = 'Gary';
    const p = trainerBattle(scene(), { name: '{rival}', party: [mon(4, 5)],
      text: { defeat: 'WHAT?\nI picked the wrong POK{e}MON!', victory: ['Yeah!', '{rival} is great!'] } });
    expect(p.battle.enemy.name).toBe('Gary');
    expect(p.battle.enemy.text).toEqual({ defeat: 'WHAT?\nI picked the wrong POKéMON!', victory: ['Yeah!', 'Gary is great!'] });
  });

  test('scriptBattle with a stand-in player writes nothing back', () => {
    const p = scriptBattle(scene(), { enemy: { party: [mon(16, 3), mon(19, 3)] }, player: { name: 'TUTOR', party: [mon(19, 5)], bag: { potion: 1 } } });
    expect(p.battle.enemy.party).toHaveLength(1);
    expect(p.battle.player).toMatchObject({ name: 'TUTOR', bag: { potion: 1 } });
    expect(p.meta).toMatchObject({ kind: 'script', writeBack: false });
  });

  test('scriptBattle canLose: no white-out text, and the result is flagged for applyBattleResult', () => {
    const p = scriptBattle(scene(), { type: 'trainer', enemy: { name: 'GARY', party: [mon(7, 5)] }, canLose: true });
    expect(p.battle.options.whiteOut).toBe(false);
    expect(p.meta).toMatchObject({ kind: 'script', writeBack: true, canLose: true });
    expect(scriptBattle(scene(), { type: 'trainer', enemy: { name: 'GARY', party: [mon(7, 5)] } }).meta.canLose).toBeUndefined();
  });

  test('scriptBattle tutorial: the Old Man catches the Weedle with his one ball', () => {
    const p = scriptBattle(scene(), {
      enemy: { party: [mon(13, 5)] },
      player: { name: 'OLD MAN', party: [mon(19, 5)], bag: { poke_ball: 1 } },
      tutorial: true,
      alwaysCatch: true,
      script: [scriptAction({ type: 'use_item', itemName: 'Poké Ball' })],
    });
    const out = p.battle.start();
    expect(out.request.kind).toBe('end');
    expect(out.request.result).toMatchObject({ outcome: 'caught', scripted: true });
    expect(p.meta.writeBack).toBe(false);
  });
});

describe('scene launch data', () => {
  let saved;
  beforeEach(() => { saved = [store.state.game.bgmVolume, store.state.game.sfxVolume]; });
  afterEach(() => {
    store.commit('game/SET_BGM_VOLUME', saved[0]);
    store.commit('game/SET_SFX_VOLUME', saved[1]);
  });

  test('sceneVolume maps the 0–20 options onto 0–1, and the battle uses it', () => {
    store.commit('game/SET_BGM_VOLUME', 5);
    store.commit('game/SET_SFX_VOLUME', 10);
    expect(sceneVolume()).toEqual({ music: 0.25, sfx: 0.5 });
    expect(launchPayload(scene(), {}, {}).volume).toEqual({ music: 0.25, sfx: 0.5 });
  });

  test('the Damage Numbers option turns the battle\'s damage numbers on and off', () => {
    expect(launchPayload(scene(), {}, {}).damageNumbers).toBe(true);
    store.commit('game/SET_DAMAGE_NUMBERS', false);
    try {
      expect(launchPayload(scene(), {}, {}).damageNumbers).toBe(false);
    } finally {
      store.commit('game/SET_DAMAGE_NUMBERS', true);
    }
  });

  test('evolutionPayload carries the options volume, the nickname and the asset base', () => {
    store.commit('game/SET_BGM_VOLUME', 4);
    store.commit('game/SET_SFX_VOLUME', 20);
    const done = jest.fn();
    const p = evolutionPayload(mon(1, 16, { nickname: 'BUDDY' }), 2, done);
    expect(p.volume).toEqual({ music: 0.2, sfx: 1 });
    expect(p).toMatchObject({ fromSpecies: 1, toSpecies: 2, fromName: 'BUDDY', canCancel: true, onComplete: done });
    expect(p.toName).toMatch(/ivysaur/i);
    expect(p.assets).toEqual({ basePath: expect.any(String) });
    expect(p).not.toHaveProperty('tilesetBaseUrl');
  });

  test('commitEvolution changes the species and marks the evolved form caught', () => {
    store.commit('pokedex/RESET');
    const m = mon(1, 16);
    store.state.party.list.push(m);
    commitEvolution(m.pid, 2);
    expect(store.state.party.list[0].species).toBe(2);
    expect(store.state.pokedex.entries[2]).toEqual({ seen: true, caught: true });
  });

  test('evolutionPayload names an un-nicknamed Pokémon by species', () => {
    expect(evolutionPayload(mon(1, 16), 2, () => {}).fromName).toMatch(/bulbasaur/i);
  });
});
