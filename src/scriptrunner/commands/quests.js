import store from '../../store/index.js';
import { getQuest, questRuns, questStage } from '../../quests/registry.js';
import { questsEnabled } from '../../data/gameDef.js';
import { badgeCount } from '../../store/modules/quests.js';
import { NUMERIC_OPS, numericCompare } from '../compare.js';
import { normalize } from '../normalize.js';

/**
 * Quest commands (docs/Quests.md, docs/scriptables.md "Quests"). The store keeps where the player is in each quest;
 * these move it on and queue whatever the quest gives: a stage's `onEnter` commands and, on completion, its
 * `onComplete` commands and `rewards`. Queued commands run next, before the rest of the script.
 *
 * With the game definition's quests switched off only story quests run (silently); for any other quest these do
 * nothing and `if_quest` sees status `none`.
 */

/** A quest's `rewards` as script commands: money, items, flags, then Pokémon. */
export function rewardCommands(rewards = {}) {
  const out = [];
  if (rewards.money) out.push({ cmd: 'give_money', amount: rewards.money });
  for (const it of rewards.items ?? []) out.push({ cmd: 'give_item', item: it.item ?? it.id, qty: it.qty ?? 1 });
  for (const [key, value] of Object.entries(rewards.flags ?? {})) out.push({ cmd: 'set_flag', key, value });
  for (const mon of rewards.pokemon ?? []) out.push({ cmd: 'give_pokemon', ...mon });
  return out;
}

/** The quest a command names, if it runs; warns once per call when it doesn't exist. */
function runningQuest(runner, cmd) {
  const quest = getQuest(cmd.quest);
  if (!quest) { console.warn(`[ScriptRunner] ${cmd.cmd}: unknown quest "${cmd.quest}"`); return null; }
  if (!questRuns(quest, questsEnabled())) {
    if (runner._debug()) console.log(`[ScriptRunner] ${cmd.cmd} — "${cmd.quest}" skipped: quests are off`);
    return null;
  }
  return quest;
}

/** Arm a trainer for a rematch and tell the map, so one standing there looks out for the player again. */
function armTrainer(runner, name) {
  store.commit('quests/ARM_TRAINER', name);
  runner._scene?.game?.events?.emit('trainer-rearmed', name);
}

/**
 * Enter a stage: arm the trainers its `defeat_trainer` objectives want a rematch with (`rematch: n`), and return its
 * `onEnter` commands, normalized, to queue.
 */
function enterStage(runner, quest, index) {
  const stage = questStage(quest, index);
  for (const obj of stage?.objectives ?? []) {
    if (obj.kind === 'defeat_trainer' && obj.rematch && obj.trainer) armTrainer(runner, obj.trainer);
  }
  return Array.isArray(stage?.onEnter) ? normalize(stage.onEnter) : [];
}

/** Finish a quest and return what it gives, to queue. */
function complete(quest) {
  store.commit('quests/COMPLETE', { id: quest.id, stages: quest.stages.length, badges: badgeCount(store.state) });
  return [...normalize(quest.onComplete ?? []), ...rewardCommands(quest.rewards)];
}

/** Queue `cmds` (they run next), or go on. */
function run(runner, cmds) {
  if (cmds.length) runner._branch(cmds);
  else runner._step();
}

/** The current entry's status, as the store reports it. */
const statusOf = (id) => store.getters['quests/status'](id);

export default {
  /** Start a quest that is available (or restart a repeatable one off cooldown). */
  quest_start(runner, cmd) {
    const quest = runningQuest(runner, cmd);
    const status = quest ? statusOf(quest.id) : null;
    // A quest is started by the script that offers it, so its `requires` was the script's to check: only an active
    // or finished quest (still on cooldown) is left alone.
    if (!quest || status === 'active' || status === 'done' || status === 'failed') {
      if (quest && runner._debug()) console.log(`[ScriptRunner] quest_start — "${quest.id}" is ${status}: unchanged`);
      runner._step();
      return;
    }
    store.commit('quests/START', { id: quest.id });
    run(runner, enterStage(runner, quest, 0));
  },

  /**
   * Move an active quest to the next stage (or `stage`). Past the last stage it completes. A quest that isn't active
   * is left alone.
   */
  quest_advance(runner, cmd) {
    const quest = runningQuest(runner, cmd);
    const entry = quest && store.state.quests.byId[quest.id];
    if (!quest || entry?.status !== 'active') { runner._step(); return; }
    const next = cmd.stage != null && cmd.stage !== '' ? Number(cmd.stage) : entry.stage + 1;
    if (next >= quest.stages.length) { run(runner, complete(quest)); return; }
    store.commit('quests/ADVANCE', { id: quest.id, stage: next });
    run(runner, enterStage(runner, quest, next));
  },

  /**
   * Complete a quest and queue its rewards. A quest that wasn't started is started and completed at once, so a
   * story beat completes it even when the player skipped the start; one already done is left alone.
   */
  quest_complete(runner, cmd) {
    const quest = runningQuest(runner, cmd);
    if (!quest) { runner._step(); return; }
    const status = statusOf(quest.id);
    if (status === 'done' || status === 'failed') { runner._step(); return; }
    if (status !== 'active') store.commit('quests/START', { id: quest.id });
    run(runner, complete(quest));
  },

  quest_fail(runner, cmd) {
    const quest = runningQuest(runner, cmd);
    if (quest) store.commit('quests/FAIL', { id: quest.id });
    runner._step();
  },

  /**
   * Branch on a quest. Each field given must hold:
   * - `status`: one status or a list (none | available | active | done | failed);
   * - `stage`: the stage it is on, compared with `comparison` (default eq; -1 before it starts);
   * - `ready`: true = the current stage's objectives are all met (false = not all met).
   * With none given it tests "active".
   */
  if_quest(runner, cmd) {
    const id     = cmd.quest;
    const status = getQuest(id) ? statusOf(id) : 'none';
    const entry  = store.state.quests.byId[id];
    const checks = [];
    const has    = (v) => v != null && v !== '' && !(Array.isArray(v) && !v.length);
    if (has(cmd.status)) {
      const wanted = (Array.isArray(cmd.status) ? cmd.status : String(cmd.status).split(',')).map(s => String(s).trim());
      checks.push(wanted.includes(status));
    }
    if (has(cmd.stage)) {
      const stage = status === 'none' || !entry ? -1 : entry.stage;
      const op = cmd.comparison ?? 'eq';
      // eslint-disable-next-line eqeqeq
      checks.push(NUMERIC_OPS.has(op) ? numericCompare(stage, op, cmd.stage) : op === 'neq' ? stage != cmd.stage : stage == cmd.stage);
    }
    if (cmd.ready != null && cmd.ready !== '') {
      const want  = cmd.ready === true || cmd.ready === 'true';
      const ready = status === 'active' && !!store.getters['quests/stage'](id)?.ready;
      checks.push(ready === want);
    }
    if (!checks.length) checks.push(status === 'active');
    const pass = checks.every(Boolean);
    if (runner._debug()) console.log(`[ScriptRunner] if_quest — "${id}" (${status}, stage ${entry?.stage ?? -1}) → ${pass ? 'pass' : 'fail'}`);
    runner._branch(pass ? (cmd.then ?? []) : (cmd.else ?? []));
  },

  /**
   * Arm a map trainer (`trainer`: its object name) for a rematch: it battles again, with its `rematch-teams` team
   * for the rematches won so far. Its `trainer_defeated_<name>` flag stays set (quests/rematch.js).
   */
  rearm_trainer(runner, cmd) {
    if (cmd.trainer) armTrainer(runner, String(cmd.trainer));
    runner._step();
  },

  /** Give the player money (clamped to the game definition's `maxMoney`). */
  give_money(runner, cmd) {
    const amount = Math.max(0, Math.floor(Number(cmd.amount) || 0));
    if (amount) store.commit('game/ADD_MONEY', amount);
    runner._step();
  },

  /** Take money from the player, down to 0. Check first with `if_money` when they must be able to pay. */
  take_money(runner, cmd) {
    const amount = Math.max(0, Math.floor(Number(cmd.amount) || 0));
    if (amount) store.commit('game/ADD_MONEY', -amount);
    runner._step();
  },

  /** Branch on the player's money: `then` when it passes `comparison` (default gte) against `amount`. */
  if_money(runner, cmd) {
    const money  = store.state.game.money ?? 0;
    const op     = cmd.comparison ?? 'gte';
    const amount = Number(cmd.amount ?? 0);
    const pass   = NUMERIC_OPS.has(op) ? numericCompare(money, op, amount) : op === 'neq' ? money !== amount : money === amount;
    if (runner._debug()) console.log(`[ScriptRunner] if_money — money ${money} ${op} ${amount} → ${pass ? 'pass' : 'fail'}`);
    runner._branch(pass ? (cmd.then ?? []) : (cmd.else ?? []));
  },
};
