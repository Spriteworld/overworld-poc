import { defaultParty } from '@Data/party.js';
import { EXPERIENCE_TABLES, GROWTH, buildStoredMon, pokerusDayTick } from '@spriteworld/data';
import { getGameDef } from '@Data/gameDef.js';
import { rng } from '@Utilities/rng.js';
import { gameGeneration, movePp, newMoveSlot, sameMove } from '@Utilities/monInfo.js';
import { getDex, dexSpec } from '@Data/dex.js';
import { sanitizeName } from '@Utilities/sanitizeName.js';


/** Party members are stored Pokémon (data `StoredMon`): moves are `{id, pp, ppUps}`. */
function cloneParty(source) {
  return source.map(p => ({
    ...p,
    moves:   (p.moves ?? []).map(m => ({ ...m })),
    ivs:     { ...p.ivs },
    evs:     { ...p.evs },
    pokerus: p.pokerus ? { ...p.pokerus } : null,
  }));
}

export default {
  namespaced: true,

  state: () => ({
    list: cloneParty(defaultParty),
    box:  [], // Pokémon moved off the party; flat array, no slot management yet
  }),

  mutations: {
    LOAD(state, saved) {
      if (Array.isArray(saved.party)) state.list = saved.party;
      if (Array.isArray(saved.box))   state.box  = saved.box;
    },

    SWAP(state, { a, b }) {
      const tmp = state.list[a];
      state.list[a] = state.list[b];
      state.list[b] = tmp;
      // Remove trailing nulls/undefineds
      while (state.list.length && !state.list[state.list.length - 1]) {
        state.list.pop();
      }
    },

    /**
     * Apply the result of a Rare Candy use to a party member. `newMoves` are stored move slots;
     * `pendingMovesToLearn` are move ids waiting for the learn-move prompt.
     */
    APPLY_RARE_CANDY(state, { pid, newLevel, newExp, readyToEvolve, newMoves, pendingMovesToLearn }) {
      const p = state.list.find(p => p.pid === pid);
      if (!p) return;
      p.level = newLevel;
      p.exp   = newExp;
      newMoves.forEach(m => {
        if (!p.moves.some(x => sameMove(x, m))) p.moves.push({ ...m });
      });
      pendingMovesToLearn.forEach(m => {
        p.pendingMovesToLearn = p.pendingMovesToLearn ?? [];
        if (!p.pendingMovesToLearn.some(x => sameMove(x, m))) p.pendingMovesToLearn.push(m);
      });
      if (readyToEvolve != null) p.readyToEvolve = readyToEvolve;
    },

    /**
     * Replace a party member (matched by `pid`) with an updated stored Pokémon, e.g. the result of data's
     * `applyVitamin` / `applyPpUp`, which return a new object rather than changing the old one.
     */
    SET_MON(state, mon) {
      const i = state.list.findIndex(p => p?.pid === mon?.pid);
      if (i >= 0) state.list[i] = mon;
    },

    /**
     * Name a Pokémon in the party or the box (matched by `pid`). The name is sanitized (src/utilities/sanitizeName.js)
     * so it can't break the text boxes or menus; an empty or unusable name clears the nickname.
     */
    SET_NICKNAME(state, { pid, nickname }) {
      const mon = [...state.list, ...state.box].find(m => m?.pid === pid);
      if (mon) mon.nickname = sanitizeName(nickname) || null;
    },

    /**
     * Days passed on the clock: each infected party member's Pokérus counts down (data `pokerusDayTick`,
     * pokeemerald UpdatePartyPokerusTime). The box doesn't count down, as in the games.
     */
    POKERUS_DAY_TICK(state, { days, generation = gameGeneration() }) {
      state.list = state.list.map(p => (p ? pokerusDayTick(p, days, generation) : p));
    },

    /**
     * Apply an overworld evolution: change species and clear readyToEvolve.
     */
    EVOLVE(state, { pid, targetSpecies }) {
      const p = state.list.find(p => p.pid === pid);
      if (!p) return;
      p.species        = targetSpecies;
      p.readyToEvolve  = null;
    },

    CLEAR_READY_TO_EVOLVE(state, pid) {
      const p = state.list.find(p => p.pid === pid);
      if (p) p.readyToEvolve = null;
    },

    /**
     * Restore all party Pokémon to full HP and PP and clear status (white-out / Pokémon Center heal).
     * A stored Pokémon with no `hp` is at full HP.
     */
    RESTORE_ALL(state) {
      const gen = gameGeneration();
      state.list.forEach(p => {
        if (!p) return;
        delete p.hp;
        p.status = null;
        (p.moves ?? []).forEach(m => { m.pp = movePp(m, gen).max; });
      });
    },

    /**
     * Add a gift or caught Pokémon to the party (up to 6 members).
     * Called by ScriptRunner's `give_pokemon` / `give_starter` commands and
     * (eventually) by the post-battle catch handler.
     * `ot` is the original trainer's `{tid, sid}`: the player's for a starter or a
     * catch (`playerOt(store.state.game)`), the gifter's for a gift. A bare `tid`
     * (older callers) is taken as `{tid}` with a random SID.
     * Builds a stored Pokémon (data buildStoredMon): nature, gender, ability and
     * shininess come from the personality; `shiny` forces it. Does nothing if the
     * party is already full.
     */
    ADD_POKEMON(state, { natDexId, level, nickname, shiny, ot, tid }) {
      if (state.list.length >= 6) return;
      const lvl         = level ?? 5;
      const speciesData = getDex().getPokemonById(natDexId);
      const growth      = speciesData?.growth ?? GROWTH.MEDIUM_FAST;
      const exp         = (EXPERIENCE_TABLES[growth] ?? EXPERIENCE_TABLES[GROWTH.MEDIUM_FAST])[lvl - 1] ?? 0;

      const mon = buildStoredMon(natDexId, lvl, {
        rng,
        game:    getGameDef().game,
        dex:     dexSpec(),
        maxIvs:  !!getGameDef().maxIvs,
        pid:     Date.now() + Math.floor(rng() * 1000),
        shiny:   shiny ?? false,
        pokerus: false,
        generation: gameGeneration(),
        ...(ot ? { ot: { tid: ot.tid & 0xffff, sid: ot.sid & 0xffff } } : tid == null ? {} : { tid: (tid | 0) & 0xffff }),
      });
      if (!mon) return;

      state.list.push({
        ...mon,
        exp,
        nickname: nickname ?? mon.nickname ?? null,
      });
    },

    /**
     * Add a caught Pokémon (a stored Pokémon, from a battle result's `catches`) to the party, or to the box when
     * the party is full.
     */
    ADD_CAUGHT(state, mon) {
      if (!mon) return;
      if (state.list.length < 6) state.list.push(mon);
      else state.box.push(mon);
    },

    /**
     * Move a party Pokémon to the box by party slot index (0-5).
     * Called by ScriptRunner's `move_to_box` command.
     */
    MOVE_TO_BOX(state, { slot }) {
      if (slot < 0 || slot >= state.list.length) return;
      const [mon] = state.list.splice(slot, 1);
      state.box.push(mon);
    },

    /** Take a party Pokémon away by slot (`take_pokemon`, a trade). The caller keeps one able to battle. */
    REMOVE(state, { slot }) {
      if (slot < 0 || slot >= state.list.length) return;
      state.list.splice(slot, 1);
    },

    /**
     * Move a boxed Pokémon to the end of the party by box index (PC WITHDRAW). Does nothing with a full party.
     */
    WITHDRAW_FROM_BOX(state, { index }) {
      if (state.list.length >= 6 || index < 0 || index >= state.box.length) return;
      const [mon] = state.box.splice(index, 1);
      state.list.push(mon);
    },

    /**
     * Apply the result of the teach-move interactive UI.
     * Adds or replaces a move on the party Pokémon identified by pid.
     * `move` is a move name or id; it is learned with full PP and no PP Ups.
     * replaceIdx = -1 means append (only called when < 4 moves).
     */
    REPLACE_MOVE(state, { pid, move, replaceIdx }) {
      const mon = state.list.find(m => m.pid === pid);
      if (!mon) return;
      const newMove = newMoveSlot(move);
      if (replaceIdx >= 0) {
        mon.moves[replaceIdx] = newMove;
      } else {
        mon.moves.push(newMove);
      }
    },

    RESET(state) {
      state.list = cloneParty(defaultParty);
      state.box  = [];
    },

    /**
     * Copy the battle's results onto the party, matched by `pid`. Each snapshot is a stored Pokémon (the battle
     * result's `party` entry with the party member's `pid`): HP, status, level, EXP, moves, EVs, friendship,
     * held item and Pokérus as the battle left them. `hp` unset means full.
     */
    SYNC_AFTER_BATTLE(state, team) {
      const FIELDS = ['species', 'level', 'exp', 'status', 'item', 'friendship', 'pokerus', 'readyToEvolve'];
      team.forEach(snapshot => {
        const entry = state.list.find(p => p.pid === snapshot.pid);
        if (!entry) return;
        if (snapshot.hp == null) delete entry.hp; else entry.hp = snapshot.hp;
        for (const k of FIELDS) if (snapshot[k] !== undefined) entry[k] = snapshot[k];
        if (snapshot.statusTurns == null) delete entry.statusTurns; else entry.statusTurns = snapshot.statusTurns;
        if (snapshot.moves) entry.moves = snapshot.moves.map(m => ({ ...m }));
        if (snapshot.evs)   entry.evs   = { ...snapshot.evs };
        if (snapshot.pendingMovesToLearn?.length) entry.pendingMovesToLearn = snapshot.pendingMovesToLearn;
      });
    },
  },
};
