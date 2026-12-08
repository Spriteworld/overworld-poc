/**
 * Jest stand-in for `@spriteworld/battle/engine`: the real engine, loaded only when a ScriptedBattle is built.
 * Suites that stub `@spriteworld/pokemon-data` can then import the battle adapter (src/battle/toBattleConfig.js)
 * without loading an engine that needs the real data.
 */
const real = () => require('../../battle-pr/src/engine/index.js');

class ScriptedBattle {
  constructor(...args) {
    return new (real().ScriptedBattle)(...args);
  }
}

module.exports = { ScriptedBattle };
