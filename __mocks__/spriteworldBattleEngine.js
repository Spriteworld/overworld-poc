/**
 * Jest stand-in for `@spriteworld/battle/engine`: the real engine, loaded only when a Battle or ScriptedBattle is built
 * or a trainer item is checked.
 * Suites that stub `@spriteworld/data` can then import the battle adapter (src/battle/toBattleConfig.js)
 * without loading an engine that needs the real data.
 */
const real = () => require('../../battle/src/engine/index.js');

class Battle {
  constructor(...args) {
    return new (real().Battle)(...args);
  }
}

class ScriptedBattle {
  constructor(...args) {
    return new (real().ScriptedBattle)(...args);
  }
}

/** Trainer items (toBattleConfig.js trainerItems): the engine's rules, loaded when an item is checked. */
const aiItemType = (...args) => real().aiItemType(...args);
const MAX_TRAINER_ITEMS = 4;

module.exports = { Battle, ScriptedBattle, aiItemType, MAX_TRAINER_ITEMS };
