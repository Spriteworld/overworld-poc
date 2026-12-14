import store from '../../store/index.js';
import { flagMatches } from '../compare.js';
import { readFlag } from '../../utilities/derivedFlags.js';
import { FLAG_GETS, keyGet } from '../../utilities/itemGet.js';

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
    const pass       = flagMatches(flagVal, comparison, cmd.value);
    const targets    = Array.isArray(cmd.value) ? cmd.value : (cmd.value != null ? [cmd.value] : []);
    if (runner._debug()) console.log(`[ScriptRunner] if_flag — key: "${cmd.key}" (=${JSON.stringify(flagVal)}) ${comparison} ${JSON.stringify(targets)} → ${pass ? 'pass' : 'fail'}`);
    runner._branch(pass ? (cmd.then ?? []) : (cmd.else ?? []));
  },
};
