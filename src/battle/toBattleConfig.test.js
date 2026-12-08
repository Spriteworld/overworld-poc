import { buildStoredMon } from '@spriteworld/pokemon-data';
import store from '../store/index.js';
import { setGameDef, getGameDef } from '@Data/gameDef.js';
import {
  storeBag, ownedBadges, caughtSpecies, timeOfDay, worldFeatures, trainerSpritePath, nuzlockeFlag,
  wildBattle, trainerBattle, trainerLines, scriptBattle, scriptAction, legacyOutcome,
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

  test('scriptBattle with a stand-in player writes nothing back', () => {
    const p = scriptBattle(scene(), { enemy: { party: [mon(16, 3), mon(19, 3)] }, player: { name: 'TUTOR', party: [mon(19, 5)], bag: { potion: 1 } } });
    expect(p.battle.enemy.party).toHaveLength(1);
    expect(p.battle.player).toMatchObject({ name: 'TUTOR', bag: { potion: 1 } });
    expect(p.meta).toMatchObject({ kind: 'script', writeBack: false });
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
