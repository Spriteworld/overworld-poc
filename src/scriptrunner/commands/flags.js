import store from '../../store/index.js';
import { playerGender } from '../../data/gameDef.js';
import { NUMERIC_OPS, numericCompare } from '../compare.js';
import { FLAG_GETS, keyGet } from '../../utilities/itemGet.js';

// Read-only flags computed from game state rather than stored in gameFlags.
const DERIVED_FLAGS = {
  player_gender: () => playerGender(store.state.game.playerSprite), // from gameDef.playerSprites
};

export function readFlag(key) {
  return DERIVED_FLAGS[key] ? DERIVED_FLAGS[key]() : store.state.game.gameFlags[key];
}

export default {
  set_flag(runner, cmd) {
    const had = !!store.state.game.gameFlags[cmd.key];
    store.commit('game/PATCH_FLAGS', { [cmd.key]: !!cmd.value });
    // Getting something that isn't a bag item (the Pokédex): its fanfare and box; the script goes on once it has gone.
    if (FLAG_GETS[cmd.key] && cmd.value && !had) {
      keyGet(runner._scene?.game, FLAG_GETS[cmd.key], { done: () => runner._step() });
      return;
    }
    runner._step();
  },

  if_flag(runner, cmd) {
    const flagVal    = readFlag(cmd.key);
    const comparison = cmd.comparison ?? 'eq';
    const targets    = Array.isArray(cmd.value) ? cmd.value : (cmd.value != null ? [cmd.value] : []);
    const coerce     = v => { if (v === 'true') return true; if (v === 'false') return false; return v; };
    let pass;
    if (NUMERIC_OPS.has(comparison)) pass = numericCompare(flagVal, comparison, coerce(targets[0]));
    else if (comparison === 'in')  pass = targets.some(t  => flagVal == coerce(t));  // eslint-disable-line eqeqeq
    else if (comparison === 'nin') pass = targets.every(t => flagVal != coerce(t));  // eslint-disable-line eqeqeq
    else {
      const target = coerce(targets[0] ?? true);
      // eslint-disable-next-line eqeqeq
      pass = comparison === 'neq' ? flagVal != target : flagVal == target;
    }
    if (runner._debug()) console.log(`[ScriptRunner] if_flag — key: "${cmd.key}" (=${JSON.stringify(flagVal)}) ${comparison} ${JSON.stringify(targets)} → ${pass ? 'pass' : 'fail'}`);
    runner._branch(pass ? (cmd.then ?? []) : (cmd.else ?? []));
  },
};
