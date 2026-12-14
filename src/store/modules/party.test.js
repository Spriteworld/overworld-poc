import { getMoveDef, isShiny, maxPp, GENDERS } from '@spriteworld/data';
import party from './party.js';

const fresh = () => party.state();
const add = (state, payload) => party.mutations.ADD_POKEMON(state, payload);

describe('party store: stored Pokémon shape', () => {
  test('ADD_POKEMON builds a stored Pokémon', () => {
    const state = fresh();
    add(state, { natDexId: 25, level: 10, ot: { tid: 1234, sid: 5678 } });
    const mon = state.list[0];
    expect(mon.species).toBe(25);
    expect(mon.level).toBe(10);
    expect(mon.tid).toBe(1234);
    expect(mon.sid).toBe(5678);
    expect(mon.exp).toBeGreaterThan(0);
    expect(mon).not.toHaveProperty('currentHp');
    expect(mon).not.toHaveProperty('shiny');
    expect(mon).not.toHaveProperty('isShiny');
    expect(mon.hp).toBeUndefined();
    expect([GENDERS.MALE, GENDERS.FEMALE]).toContain(mon.gender);
    expect(mon.pokerus).toBeNull();
    for (const m of mon.moves) {
      expect(typeof m.id).toBe('number');
      expect(m.ppUps).toBe(0);
      expect(m.pp).toBe(maxPp(getMoveDef(m.id, 3).pp, 0, 3));
    }
  });

  test('ADD_POKEMON shiny: true gives a shiny personality', () => {
    const state = fresh();
    add(state, { natDexId: 1, level: 5, shiny: true, ot: { tid: 1, sid: 2 } });
    expect(isShiny(state.list[0], 3)).toBe(true);
  });

  test('ADD_POKEMON does nothing with a full party', () => {
    const state = fresh();
    for (let i = 0; i < 7; i++) add(state, { natDexId: 1, level: 5 });
    expect(state.list).toHaveLength(6);
  });

  test('RESTORE_ALL clears hp and status and fills PP to max with PP Ups', () => {
    const state = fresh();
    add(state, { natDexId: 25, level: 10 });
    const mon = state.list[0];
    mon.hp = 3;
    mon.status = 'PARALYZED';
    mon.moves[0].pp = 0;
    mon.moves[0].ppUps = 3;
    party.mutations.RESTORE_ALL(state);
    expect(mon.hp).toBeUndefined();
    expect(mon.status).toBeNull();
    expect(mon.moves[0].pp).toBe(maxPp(getMoveDef(mon.moves[0].id, 3).pp, 3, 3));
  });

  test('REPLACE_MOVE learns by name with full PP, appending or replacing', () => {
    const state = fresh();
    add(state, { natDexId: 25, level: 5 });
    const mon = state.list[0];
    const before = mon.moves.length;
    party.mutations.REPLACE_MOVE(state, { pid: mon.pid, move: 'thunderbolt', replaceIdx: -1 });
    const tb = getMoveDef('thunderbolt', 3);
    expect(mon.moves).toHaveLength(before + 1);
    expect(mon.moves[before]).toEqual({ id: tb.id, pp: tb.pp, ppUps: 0 });
    party.mutations.REPLACE_MOVE(state, { pid: mon.pid, move: 'surf', replaceIdx: 0 });
    expect(mon.moves[0].id).toBe(getMoveDef('surf', 3).id);
  });

  test('APPLY_RARE_CANDY does not duplicate a known move', () => {
    const state = fresh();
    add(state, { natDexId: 25, level: 5 });
    const mon = state.list[0];
    const known = { ...mon.moves[0] };
    party.mutations.APPLY_RARE_CANDY(state, {
      pid: mon.pid, newLevel: 6, newExp: 200, readyToEvolve: null,
      newMoves: [known], pendingMovesToLearn: [],
    });
    expect(mon.level).toBe(6);
    expect(mon.moves.filter(m => m.id === known.id)).toHaveLength(1);
  });

  test('SYNC_AFTER_BATTLE copies a stored snapshot by pid', () => {
    const state = fresh();
    add(state, { natDexId: 25, level: 5 });
    const mon = state.list[0];
    const moves = mon.moves.map(m => ({ ...m, pp: 1 }));
    party.mutations.SYNC_AFTER_BATTLE(state, [{
      pid: mon.pid, hp: 4, status: 'BURNED', level: 6, exp: 300, moves,
      evs: { ...mon.evs, speed: 2 }, friendship: 80, pokerus: { strain: 1, days: 3 },
    }]);
    expect(mon).toMatchObject({ hp: 4, status: 'BURNED', level: 6, exp: 300, friendship: 80 });
    expect(mon.moves.every(m => m.pp === 1)).toBe(true);
    expect(mon.evs.speed).toBe(2);
    expect(mon.pokerus).toEqual({ strain: 1, days: 3 });

    party.mutations.SYNC_AFTER_BATTLE(state, [{ pid: mon.pid }]);
    expect(mon.hp).toBeUndefined();
  });
});

describe('party store: PC box', () => {
  test('WITHDRAW_FROM_BOX moves a boxed Pokémon to the end of the party', () => {
    const state = fresh();
    state.list = [];
    add(state, { natDexId: 1, level: 5 });
    add(state, { natDexId: 4, level: 5 });
    party.mutations.MOVE_TO_BOX(state, { slot: 0 });
    expect(state.list.map(m => m.species)).toEqual([4]);
    expect(state.box.map(m => m.species)).toEqual([1]);

    party.mutations.WITHDRAW_FROM_BOX(state, { index: 0 });
    expect(state.list.map(m => m.species)).toEqual([4, 1]);
    expect(state.box).toHaveLength(0);
  });

  test('REMOVE takes a party Pokémon away by slot; a bad slot does nothing', () => {
    const state = fresh();
    state.list = [];
    add(state, { natDexId: 1, level: 5 });
    add(state, { natDexId: 4, level: 5 });
    party.mutations.REMOVE(state, { slot: 5 });
    party.mutations.REMOVE(state, { slot: -1 });
    party.mutations.REMOVE(state, { slot: 0 });
    expect(state.list.map(m => m.species)).toEqual([4]);
    expect(state.box).toHaveLength(0);
  });

  test('WITHDRAW_FROM_BOX does nothing with a full party or a bad index', () => {
    const state = fresh();
    state.list = [];
    for (let i = 0; i < 6; i++) add(state, { natDexId: 1, level: 5 });
    state.box = [{ species: 7, level: 5 }];
    party.mutations.WITHDRAW_FROM_BOX(state, { index: 0 });
    expect(state.list).toHaveLength(6);
    expect(state.box).toHaveLength(1);

    state.list.pop();
    party.mutations.WITHDRAW_FROM_BOX(state, { index: 3 });
    expect(state.box).toHaveLength(1);
  });

  test('LOAD restores the box when given one, and keeps it otherwise', () => {
    const state = fresh();
    party.mutations.LOAD(state, { box: [{ species: 7, level: 5 }] });
    expect(state.box).toEqual([{ species: 7, level: 5 }]);
    party.mutations.LOAD(state, { party: [] });
    expect(state.box).toHaveLength(1);
  });
});

describe('party store: nicknames', () => {
  test('SET_NICKNAME names a party or boxed Pokémon by pid, sanitized', () => {
    const state = fresh();
    state.list = [{ pid: 1, nickname: null }];
    state.box  = [{ pid: 2, nickname: null }];
    party.mutations.SET_NICKNAME(state, { pid: 1, nickname: '  {rival}\nSparky  ' });
    party.mutations.SET_NICKNAME(state, { pid: 2, nickname: 'Boxy' });
    expect(state.list[0].nickname).toBe('rival Spar');
    expect(state.box[0].nickname).toBe('Boxy');
  });

  test('SET_NICKNAME clears the nickname for an empty or unusable name, and ignores an unknown pid', () => {
    const state = fresh();
    state.list = [{ pid: 1, nickname: 'Old' }];
    party.mutations.SET_NICKNAME(state, { pid: 1, nickname: '🔥' });
    expect(state.list[0].nickname).toBeNull();
    party.mutations.SET_NICKNAME(state, { pid: 99, nickname: 'Ghost' });
    expect(state.list).toEqual([{ pid: 1, nickname: null }]);
  });
});
