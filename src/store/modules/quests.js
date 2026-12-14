import { getQuest, allQuests, questRuns } from '@/quests/registry.js';
import { requirementMet, stageProgress, monContext } from '@/quests/objectives.js';
import { getGameDef, questsEnabled } from '@Data/gameDef.js';
import { monIsShiny } from '@Utilities/monInfo.js';
import { getMoveDef } from '@spriteworld/data';

/** How many quests the pause-screen tracker shows. */
export const TRACKER_SIZE = 3;

/** The badges the player owns: the game definition's `badgeFlags` that are set. */
export function badgeCount(rootState, def = getGameDef()) {
  const flags = rootState?.game?.gameFlags ?? {};
  return (def?.badgeFlags ?? []).filter(f => flags[f]).length;
}

/**
 * Whether a completed repeatable quest may start again: every condition in `repeatable.cooldown` passed since it
 * was completed (`battles`: that many battles won; `badge`: a new badge). No cooldown: at once.
 */
export function cooldownOver(quest, entry, state, rootState) {
  const cd = quest?.repeatable?.cooldown ?? {};
  const at = entry?.cooldown ?? { battles: 0, badges: 0 };
  if (cd.battles && state.battlesWon - at.battles < cd.battles) return false;
  if (cd.badge && badgeCount(rootState) <= at.badges) return false;
  return true;
}

/** The context the objectives' Pokémon filter needs (shininess and move names aren't stored on a Pokémon). */
export function filterContext(rootState) {
  return monContext(rootState, { isShiny: (m) => monIsShiny(m), moveName: (id) => getMoveDef(id)?.name });
}

/** `{ quest, entry }` pairs for the saved quests whose definitions are still registered. */
function known(state) {
  return Object.entries(state.byId)
    .map(([id, entry]) => ({ quest: getQuest(id), entry }))
    .filter(r => r.quest);
}

/**
 * The player's quest progress (docs/Quests.md "State and saving"). Saved per slot as `sw_quests`. What each quest
 * *is* lives in the registry (src/quests/registry.js); this keeps only where the player is in it. Objective progress
 * isn't stored: it is worked out from the rest of the state when shown (`stage`).
 */
export default {
  namespaced: true,

  state: () => ({
    /** questId → `{ status: 'active'|'done'|'failed', stage, times, startedAt, updatedAt, doneAt, cooldown }`. */
    byId:       {},
    /** Up to TRACKER_SIZE quest ids the player pinned to the pause-screen tracker. */
    tracked:    [],
    /** trainer name → `{ armed, wins }`: rematch state. The `trainer_defeated_<name>` flag keeps meaning "first beaten". */
    trainers:   {},
    /** Battles the player has won, for `repeatable.cooldown.battles`. */
    battlesWon: 0,
    /** A counter stamped on every change, so "newest first" needs no clock. */
    seq:        0,
  }),

  getters: {
    /**
     * A quest's status: 'none' (not started, requirement unmet, or a quest that doesn't run with quests switched off),
     * 'available', 'active', 'done' or 'failed'. A repeatable quest whose cooldown is over is 'available' again.
     */
    status: (state, _getters, rootState) => (id) => {
      const quest = getQuest(id);
      if (!questRuns(quest, questsEnabled())) return 'none';
      const entry = state.byId[id];
      if (entry?.status === 'active' || entry?.status === 'failed') return entry.status;
      if (entry?.status === 'done') {
        return quest.repeatable && cooldownOver(quest, entry, state, rootState) ? 'available' : 'done';
      }
      return requirementMet(quest, rootState, filterContext(rootState)) ? 'available' : 'none';
    },

    /** The saved entry for a quest, or null. */
    entry: (state) => (id) => state.byId[id] ?? null,

    /** The current stage's objectives with their progress, and whether all are met (`ready`). Null if not active. */
    stage: (state, _getters, rootState) => (id) => {
      const entry = state.byId[id];
      const quest = getQuest(id);
      if (!quest || entry?.status !== 'active') return null;
      return { index: entry.stage, ...stageProgress(quest, entry.stage, rootState, filterContext(rootState)) };
    },

    /** Active quests, newest change first. */
    active: (state) => known(state)
      .filter(r => r.entry.status === 'active')
      .sort((a, b) => b.entry.updatedAt - a.entry.updatedAt),

    /** Finished quests (done or failed), most recently finished first. */
    completed: (state) => known(state)
      .filter(r => r.entry.status === 'done' || r.entry.status === 'failed')
      .sort((a, b) => (b.entry.doneAt ?? 0) - (a.entry.doneAt ?? 0)),

    /** Quests that could be started now, in registration order. Hidden ones aren't listed. */
    available: (_state, getters) => allQuests()
      .filter(q => !q.hidden && getters.status(q.id) === 'available'),

    /** Whether the player has ever accepted a quest (the QUEST LOG menu entry shows from then on). */
    anyAccepted: (state) => known(state).length > 0,

    /** The tracker's quests: the pinned ones still active, then the most recently changed active ones, up to three. */
    trackerQuests: (state, getters) => {
      const active = getters.active;
      const pinned = state.tracked.map(id => active.find(r => r.quest.id === id)).filter(Boolean);
      const rest   = active.filter(r => !state.tracked.includes(r.quest.id));
      return [...pinned, ...rest].slice(0, TRACKER_SIZE);
    },
  },

  mutations: {
    /** Start (or restart, for a repeatable quest) at stage 0. */
    START(state, { id }) {
      const prev = state.byId[id];
      state.seq++;
      state.byId[id] = {
        times:     prev?.times ?? 0,
        cooldown:  prev?.cooldown ?? null,
        status:    'active',
        stage:     0,
        startedAt: state.seq,
        updatedAt: state.seq,
        doneAt:    null,
      };
    },

    /** Move an active quest to `stage`, or to the next stage. */
    ADVANCE(state, { id, stage }) {
      const entry = state.byId[id];
      if (entry?.status !== 'active') return;
      state.seq++;
      entry.stage = stage ?? entry.stage + 1;
      entry.updatedAt = state.seq;
    },

    /**
     * Finish an active quest. `stages` (the quest's stage count) puts `stage` past the last one; `badges` is the
     * badge count now, for a badge cooldown.
     */
    COMPLETE(state, { id, stages, badges = 0 }) {
      const entry = state.byId[id];
      if (entry?.status !== 'active') return;
      state.seq++;
      entry.status    = 'done';
      entry.stage     = stages ?? entry.stage + 1;
      entry.times     = (entry.times ?? 0) + 1;
      entry.doneAt    = state.seq;
      entry.updatedAt = state.seq;
      entry.cooldown  = { battles: state.battlesWon, badges };
      state.tracked   = state.tracked.filter(t => t !== id);
    },

    FAIL(state, { id }) {
      const entry = state.byId[id];
      if (entry?.status !== 'active') return;
      state.seq++;
      entry.status    = 'failed';
      entry.doneAt    = state.seq;
      entry.updatedAt = state.seq;
      state.tracked   = state.tracked.filter(t => t !== id);
    },

    /** Pin a quest to the tracker. Does nothing when it is already pinned or three are. */
    TRACK(state, id) {
      if (state.tracked.includes(id) || state.tracked.length >= TRACKER_SIZE) return;
      state.tracked.push(id);
    },

    UNTRACK(state, id) {
      state.tracked = state.tracked.filter(t => t !== id);
    },

    BATTLE_WON(state) {
      state.battlesWon++;
    },

    /** Arm a trainer for a rematch: they count as undefeated until beaten again. */
    ARM_TRAINER(state, name) {
      const t = state.trainers[name] ?? { armed: false, wins: 0 };
      state.trainers[name] = { ...t, armed: true };
    },

    /** An armed trainer was beaten again. */
    TRAINER_WON(state, name) {
      const t = state.trainers[name] ?? { armed: false, wins: 0 };
      state.trainers[name] = { armed: false, wins: t.wins + 1 };
    },

    LOAD(state, saved) {
      if (!saved || typeof saved !== 'object') return;
      state.byId       = saved.byId && typeof saved.byId === 'object' ? saved.byId : {};
      state.tracked    = Array.isArray(saved.tracked) ? saved.tracked.slice(0, TRACKER_SIZE) : [];
      state.trainers   = saved.trainers && typeof saved.trainers === 'object' ? saved.trainers : {};
      state.battlesWon = Number(saved.battlesWon) || 0;
      state.seq        = Number(saved.seq) || 0;
    },

    RESET(state) {
      state.byId       = {};
      state.tracked    = [];
      state.trainers   = {};
      state.battlesWon = 0;
      state.seq        = 0;
    },
  },
};
