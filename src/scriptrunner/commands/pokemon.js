import store from '../../store/index.js';
import { getGameDef } from '../../data/gameDef.js';
import { playerOt, giftOt } from '../../utilities/tid.js';
import { getDex } from '@Data/dex.js';
import { matchesMon } from '../../quests/monFilter.js';
import { filterContext } from '../../store/modules/quests.js';

/** The world's dex entry for a species name or national id (gameDef `dex`), or null if the world lacks it. */
function findSpecies(input) {
  const dex = getDex();
  const id  = dex.resolve(/^\d+$/.test(input) ? Number(input) : input);
  return id != null && dex.has(id) ? dex.getEntry(id) : null;
}

function maybeSpawnFollower(runner, partyWasEmpty) {
  if (partyWasEmpty && store.state.game.gameFlags.follower_pokemon) {
    runner._scene.game.events.emit('follower-pokemon-change', true);
  }
}

/** The Pokémon ADD_POKEMON just put at the end of the party, or null if it added none (a full party). */
function addedMon(sizeBefore) {
  const list = store.state.party.list;
  return list.length > sizeBefore ? list[list.length - 1] : null;
}

/** The Pokédex marks a Pokémon the player now owns (a gift or starter) as caught, as a catch in battle does. */
function markOwned(mon) {
  if (mon?.species != null) store.commit('pokedex/CATCH', mon.species);
}

/**
 * Offer to nickname the Pokémon just given (OverworldUI `overworld-nickname`), then go on with the script. Skipped
 * when the command sets `ask_nickname: false`, when nothing was added, or with no UI to ask in.
 */
function offerNickname(runner, cmd, mon) {
  const events = runner._scene.game.events;
  if (!mon || cmd.ask_nickname === false || !events.listenerCount('overworld-nickname')) {
    runner._step();
    return;
  }
  events.once('overworld-nickname-complete', () => runner._step());
  events.emit('overworld-nickname', { pid: mon.pid });
}

/**
 * A script's Pokémon filter (a Tiled `mon-filter`) as monFilter.js takes it: blank members dropped, `species` as
 * national dex ids (a name, a number, or a comma list of either; an unknown one matches nothing).
 */
export function scriptFilter(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (v === '' || v == null) continue;
    out[k] = v;
  }
  if (out.species != null) {
    out.species = String(out.species).split(',').map(s => s.trim()).filter(Boolean)
      .map(s => findSpecies(s)?.nat_dex_id ?? -1);
  }
  return out;
}

/** The first party slot whose Pokémon matches a script filter, or -1. */
export function partySlotMatching(rawFilter) {
  const filter = scriptFilter(rawFilter);
  const ctx    = filterContext(store.state);
  return store.state.party.list.findIndex(m => matchesMon(m, filter, ctx));
}

/** Whether a stored Pokémon can battle (a missing `hp` is full HP). */
const ableToBattle = (m) => !!m && (m.hp == null || m.hp > 0);

/** Set a map variable as `set_var` does. */
function setMapVar(runner, key, value) {
  runner._scene.mapVars[key] = value;
  store.commit('game/SET_MAP_VAR', { map: runner._scene.sys.settings.key, key, value });
}

export default {
  give_pokemon(runner, cmd) {
    const specInput = String(cmd.species ?? '');
    const entry     = findSpecies(specInput);
    if (!entry) {
      console.warn(`[ScriptRunner] Unknown species: "${cmd.species}"`);
      runner._step();
      return;
    }
    // A gift carries its gifter's OT, not the player's: `tid` / `sid` on the command, else fixed by the
    // gifter's name (`from`, else the NPC running the script, else the map). A blank `from` (Tiled) counts as unset.
    const gifter = cmd.from || runner._owner || runner._scene?.sys?.settings?.key || 'gift';
    const fixed  = giftOt(gifter);
    const sizeBefore    = store.state.party.list.length;
    const partyWasEmpty = sizeBefore === 0;
    store.commit('party/ADD_POKEMON', {
      natDexId: entry.nat_dex_id,
      level:    cmd.level    ?? 5,
      nickname: cmd.nickname ?? null,
      shiny:    cmd.shiny    ?? false,
      ot:       { tid: cmd.tid ?? fixed.tid, sid: cmd.sid ?? fixed.sid },
    });
    const mon = addedMon(sizeBefore);
    markOwned(mon);
    maybeSpawnFollower(runner, partyWasEmpty);
    // A gift that comes already named (`nickname`) isn't offered a nickname.
    if (cmd.nickname) runner._step();
    else offerNickname(runner, cmd, mon);
  },

  give_starter(runner, cmd) {
    const starterMon = getGameDef().starterMon;
    if (!Array.isArray(starterMon) || !starterMon.length) {
      console.warn('[ScriptRunner] give_starter: no starterMon defined in gameDef');
      runner._step();
      return;
    }
    const idx      = cmd.index ?? 1;
    const natDexId = starterMon[idx - 1];
    if (natDexId == null) {
      console.warn(`[ScriptRunner] give_starter: no starter at index ${idx}`);
      runner._step();
      return;
    }
    const sizeBefore    = store.state.party.list.length;
    const partyWasEmpty = sizeBefore === 0;
    store.commit('party/ADD_POKEMON', {
      natDexId,
      level: cmd.level ?? 5,
      // The starter is the player's own, as in the games.
      ot:    playerOt(store.state.game),
    });
    const mon = addedMon(sizeBefore);
    markOwned(mon);
    maybeSpawnFollower(runner, partyWasEmpty);
    offerNickname(runner, cmd, mon);
  },

  move_to_box(runner, cmd) {
    store.commit('party/MOVE_TO_BOX', { slot: cmd.slot ?? 0 });
    runner._step();
  },

  if_party_count(runner, cmd) {
    const len  = store.state.party.list.length;
    const n    = cmd.count ?? 1;
    const ops  = { lt: len < n, lte: len <= n, eq: len === n, neq: len !== n, gte: len >= n, gt: len > n };
    const comparison = cmd.comparison ?? 'eq';
    const pass = Object.hasOwn(ops, comparison) ? ops[comparison] : false;
    if (runner._debug()) console.log(`[ScriptRunner] if_party_count — count: ${len}, comparison: "${comparison}", target: ${n} → ${pass ? 'pass' : 'fail'}`);
    runner._branch(pass ? (cmd.then ?? []) : (cmd.else ?? []));
  },

  /**
   * `then` when a party Pokémon matches `filter` (Quests "show me a Pokémon"), else `else`. With `var`, that map
   * variable is set to the first matching slot, or -1, for `take_pokemon`.
   */
  if_party_has(runner, cmd) {
    const slot = partySlotMatching(cmd.filter);
    if (cmd.var) setMapVar(runner, cmd.var, slot);
    if (runner._debug()) console.log(`[ScriptRunner] if_party_has — ${JSON.stringify(cmd.filter ?? {})} → slot ${slot}`);
    runner._branch(slot >= 0 ? (cmd.then ?? []) : (cmd.else ?? []));
  },

  /**
   * Take away the party Pokémon in `slot`, or in the slot the map variable `slot_var` holds. Refused (and `else`
   * run) for an empty slot or when no other party Pokémon could battle.
   */
  take_pokemon(runner, cmd) {
    const list = store.state.party.list;
    const raw  = cmd.slot_var ? runner._scene.mapVars?.[cmd.slot_var] : cmd.slot;
    const slot = Number.isInteger(Number(raw)) && raw !== '' && raw != null ? Number(raw) : -1;
    const ok   = slot >= 0 && slot < list.length && list.some((m, i) => i !== slot && ableToBattle(m));
    if (runner._debug()) console.log(`[ScriptRunner] take_pokemon — slot ${slot} → ${ok ? 'taken' : 'refused'}`);
    if (!ok) { runner._branch(cmd.else ?? []); return; }
    store.commit('party/REMOVE', { slot });
    runner._step();
  },

  teach_move(runner, cmd) {
    const partyMon = store.state.party.list[cmd.slot ?? 0];
    if (!partyMon) { runner._step(); return; }
    runner._scene.game.events.once('overworld-teach-move-complete', () => runner._step());
    // The move is learned with its own max PP (data move table); the command's old `pp` field is ignored.
    runner._scene.game.events.emit('overworld-teach-move', {
      pid:  partyMon.pid,
      move: cmd.move ?? '',
    });
  },

  heal_party(runner) {
    store.commit('party/RESTORE_ALL');
    runner._step();
  },
};
