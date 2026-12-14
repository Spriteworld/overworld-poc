import party from '../store/modules/party.js';
import { setGameDef } from '@Data/gameDef.js';
import { applyBattleResult, caughtMon } from './applyBattleResult.js';

/** A small store: the real party mutations, the rest recorded. */
function fakeStore({ money = 3000, flags = {}, list = [] } = {}) {
  const state = {
    party: { list, box: [] },
    game: { money, gameFlags: { ...flags } },
  };
  const commits = [];
  const commit = (type, payload) => {
    commits.push([type, payload]);
    const [mod, name] = type.split('/');
    if (mod === 'party' && name !== 'RESTORE_ALL') party.mutations[name](state.party, payload);
    if (type === 'game/ADD_MONEY') state.game.money = Math.max(0, state.game.money + payload);
    if (type === 'party/RESTORE_ALL') state.party.list.forEach(m => { delete m.hp; m.status = null; });
  };
  return { state, commit, commits };
}

const member = (pid, o = {}) => ({ pid, species: 1, level: 10, exp: 1000, hp: 20, status: null, moves: [{ id: 33, pp: 35, ppUps: 0 }], ...o });

beforeEach(() => setGameDef({}));

describe('applyBattleResult', () => {
  test('writes nothing for a scripted result or without writeBack', () => {
    const s = fakeStore();
    expect(applyBattleResult({ outcome: 'caught', scripted: true, party: [] }, {}, s)).toEqual({ whiteOut: false, moneyLost: 0, evolutions: [], caught: [] });
    applyBattleResult({ outcome: 'win', party: [], money: 100 }, { writeBack: false }, s);
    expect(s.commits).toEqual([]);
  });

  test('a win: the party is synced, the money paid, the win counted, the evolutions listed by pid', () => {
    const s = fakeStore({ list: [member(11), member(12)] });
    const result = {
      outcome: 'win', money: 240,
      party: [member(11, { level: 11, exp: 1200, hp: 5 }), member(12, { level: 16, hp: undefined })],
      catches: [],
      pendingEvolutions: [{ partyIndex: 1, species: 1, into: 2, method: 'level' }],
    };
    const out = applyBattleResult(result, { writeBack: true }, s);
    expect(s.state.party.list[0]).toMatchObject({ level: 11, exp: 1200, hp: 5 });
    expect(s.state.party.list[1].hp).toBeUndefined();
    expect(s.state.game.money).toBe(3240);
    expect(s.commits.filter(([t]) => t === 'quests/BATTLE_WON')).toHaveLength(1);
    expect(out).toMatchObject({ whiteOut: false, moneyLost: 0, caught: [] });
    expect(out.evolutions).toEqual([{ pid: 12, species: 1, into: 2, mon: s.state.party.list[1] }]);
  });

  test('a catch goes to the party, then the box; the Pokédex and the nuzlocke flag are set', () => {
    const s = fakeStore({ list: [1, 2, 3, 4, 5].map(i => member(i)) });
    const catchOf = pid => ({ outcome: 'caught', party: [], catches: [{ spec: { pid, species: 16, level: 3, shiny: true }, ball: 'great_ball', metLevel: 3 }] });
    expect(applyBattleResult(catchOf(99), { nuzlockeFlag: 'nuzlocke_caught_route1_grass' }, s).caught).toEqual([99]);
    expect(s.state.party.list[5]).toMatchObject({ pid: 99, species: 16, ball: 'great_ball', metLevel: 3 });
    expect(s.state.party.list[5]).not.toHaveProperty('shiny');
    expect(s.commits).toContainEqual(['pokedex/CATCH', 16]);
    expect(s.commits).toContainEqual(['game/PATCH_FLAGS', { nuzlocke_caught_route1_grass: true }]);

    const { caught } = applyBattleResult(catchOf(99), {}, s);
    expect(s.state.party.list).toHaveLength(6);
    expect(s.state.party.box).toHaveLength(1);
    expect(s.state.party.box[0].pid).not.toBe(99); // pid taken: a fresh one
    expect(caught).toEqual([s.state.party.box[0].pid]); // the catch's own pid, for the nickname prompt
  });

  test('a loss blacks out: badge-based money in FRLG, the party healed', () => {
    setGameDef({ battleFeatures: { blackoutMoney: 'badges' }, badgeFlags: ['has_boulderbadge', 'has_cascadebadge'] });
    const s = fakeStore({ money: 5000, flags: { has_boulderbadge: true }, list: [member(1, { level: 20, hp: 0, status: 'FAINT' })] });
    const out = applyBattleResult({ outcome: 'lose', party: [member(1, { level: 20, hp: 0 })] }, {}, s);
    // pokefirered: highest level 20 × 4 × badge multiplier 4 (one badge)
    expect(out).toMatchObject({ whiteOut: true, moneyLost: 320 });
    expect(s.state.game.money).toBe(4680);
    expect(s.state.party.list[0].hp).toBeUndefined();
  });

  test('a can_lose battle lost: the party healed, no money taken, no white-out', () => {
    setGameDef({ battleFeatures: { blackoutMoney: 'badges' } });
    const s = fakeStore({ money: 3000, list: [member(1, { level: 5, hp: 0, status: 'FAINT' })] });
    const out = applyBattleResult({ outcome: 'lose', party: [member(1, { level: 5, hp: 0 })] }, { canLose: true }, s);
    expect(out).toMatchObject({ whiteOut: false, moneyLost: 0 });
    expect(s.state.game.money).toBe(3000);
    expect(s.state.party.list[0].hp).toBeUndefined();
  });

  test('a loss in a half-money world takes half', () => {
    setGameDef({ battleFeatures: { blackoutMoney: 'half' } });
    const s = fakeStore({ money: 1001, list: [member(1)] });
    expect(applyBattleResult({ outcome: 'draw', party: [] }, {}, s).moneyLost).toBe(500);
  });
});

describe('caughtMon', () => {
  test('keeps the spec, adds the ball and level met, and gives a pid when it has none', () => {
    const mon = caughtMon({ species: 16, level: 3 }, { ball: 'poke_ball', metLevel: 3 });
    expect(mon).toMatchObject({ species: 16, level: 3, ball: 'poke_ball', metLevel: 3 });
    expect(typeof mon.pid).toBe('number');
  });
});
