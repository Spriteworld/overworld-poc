import { buildStoredMon, buildMovePool, resolveSpecies, getMoveMaxPP } from '@spriteworld/data';
import { getGameDef, battleFeatures } from '../../data/gameDef.js';
import { dexSpec } from '../../data/dex.js';
import { resolveAiType, DEFAULT_WILD_AI, DEFAULT_TRAINER_AI } from '../../data/aiTypes.js';
import { resolveItemId } from '../../data/itemDefs.js';
import { tiledMonOverrides } from '../../data/tiledMon.js';
import { rng } from '../../utilities/rng.js';
import Tileset from '@Tileset';
import { scriptBattle, scriptAction, trainerSpritePath, legacyOutcome } from '../../battle/toBattleConfig.js';

const unwrapClass = x => (x && x.type === 'class' && 'value' in x) ? x.value : x;
const unwrapList  = xs => Array.isArray(xs) ? xs.map(unwrapClass).filter(v => v != null) : xs;

/**
 * A `player_override.inventory` list (`[{name, qty}]`) as a battle-pr bag: item id → count.
 * @param {Array<{name: string, qty: number}>} entries
 * @returns {Object.<string, number>}
 */
export function overrideBag(entries) {
  const bag = {};
  for (const { name, qty } of (Array.isArray(entries) ? unwrapList(entries) : [])) {
    if (!name || !(qty > 0)) continue;
    const id = resolveItemId(name);
    if (id == null) {
      console.warn(`[ScriptRunner] start_battle.player_override: unknown item "${name}"`);
      continue;
    }
    bag[id] = (bag[id] ?? 0) + qty;
  }
  return bag;
}

function resolveTiledMoves(spec, game) {
  const tiledMoves = [spec.move1, spec.move2, spec.move3, spec.move4]
    .filter(m => typeof m === 'string' && m.trim() !== '');
  const moves = (Array.isArray(spec.moves) && spec.moves.length > 0)
    ? spec.moves
    : (tiledMoves.length > 0 ? tiledMoves : null);
  if (!moves) return null;

  return moves.slice(0, 4).map(m => {
    if (typeof m === 'string') {
      const pp = getMoveMaxPP(m, game) ?? 5;
      return { name: m, pp: { max: pp, current: pp } };
    }
    return m;
  });
}

/**
 * Stored Pokémon (data buildStoredMon) from script team entries.
 * @param {object[]} specs
 * @param {{trainer?: boolean}} [opts] - trainer: a trainer's team (never shiny unless the
 *   `canTrainerMonBeShiny` battle feature is on or the entry says `shiny`)
 */
function buildTeam(specs, { trainer = false } = {}) {
  const game = getGameDef().game;
  const pool = buildMovePool(game);
  return unwrapList(specs).map((spec, i) => {
    const { id } = resolveSpecies(spec.species, game, dexSpec());
    if (id == null) {
      console.warn(`[ScriptRunner] start_battle: unknown species "${spec.species}"`);
      return null;
    }
    const level      = spec.level ?? 5;
    const tiledMoves = resolveTiledMoves(spec, game);
    const overrides = {
      rng,
      game,
      dex:       dexSpec(),
      movesMode: getGameDef().learnsets,
      movePool:  pool,
      maxIvs:    !!getGameDef().maxIvs,
      pid:       spec.pid ?? (i + 1),
      trainer,
      features:  battleFeatures(),
    };
    Object.assign(overrides, tiledMonOverrides(spec));
    if (tiledMoves != null) overrides.moves = tiledMoves;
    return buildStoredMon(id, level, overrides);
  }).filter(Boolean);
}

export default {
  /**
   * Start a battle from a script (docs/BattleWiring.md). `player_override` plays it with a stand-in party and
   * bag, and nothing is written back to the save. `tutorial` plays it by itself from `scripted_actions`
   * (the Old Man: his Rattata, one Poké Ball; `force_catch` makes the ball catch). `can_lose` is a battle the
   * story carries on from (pokefirered's first rival battle): a loss heals the party and the script goes on, with
   * no white-out. The outcome is left in the map var `battle_result` ('won' | 'lost' | 'run' | 'caught').
   */
  start_battle(runner, cmd) {
    const type      = (cmd.type ?? 'wild').toLowerCase();
    const isTrainer = type === 'trainer';
    const specs     = Array.isArray(cmd.team) ? cmd.team : [];

    if (specs.length === 0) {
      console.warn('[ScriptRunner] start_battle: no team specified — skipping');
      runner._step();
      return;
    }

    const team   = buildTeam(specs, { trainer: isTrainer });
    if (team.length === 0) {
      console.warn('[ScriptRunner] start_battle: no valid species in team — skipping');
      runner._step();
      return;
    }
    const aiType = resolveAiType(cmd['use-ai'], isTrainer ? DEFAULT_TRAINER_AI : DEFAULT_WILD_AI);
    const def    = getGameDef();

    const enemy = isTrainer
      ? {
          name:       cmd.name ?? 'Rival',
          party:      team,
          ai:         aiType,
          prizeMoney: team.reduce((m, p) => Math.max(m, p.level ?? 1), 1) * 50 * (def.prizeMoneyMultiplier ?? 1),
          sprite:     trainerSpritePath(cmd.battle_texture ?? cmd['battle-texture'] ?? null, Tileset?.trainer),
          // The trainer's lines in battle (toBattleConfig.js trainerLines; docs/scriptables.md start_battle).
          text: {
            start:        cmd.pre_fight_text,
            midFight:     cmd.mid_fight_text,
            firstDown:    cmd.first_down_text,
            lastSwitchIn: cmd.last_switch_in_text,
            lastLowHp:    cmd.last_low_hp_text,
            defeat:       cmd.post_defeat_text,
            victory:      cmd.won_fight_text,
          },
          // Items the trainer's AI may use, e.g. the Champion's 4 Full Restores (toBattleConfig.js trainerItems).
          items: Array.isArray(cmd.items) ? unwrapList(cmd.items) : [],
        }
      : { party: team, ...(cmd['use-ai'] ? { ai: aiType } : {}) };

    const override          = unwrapClass(cmd.player_override);
    const overrideTeamSpecs = Array.isArray(override?.team) ? unwrapList(override.team) : [];
    const overrideTeam      = overrideTeamSpecs.length > 0 ? buildTeam(overrideTeamSpecs) : [];
    const hasOverride       = override && (overrideTeam.length > 0 || Array.isArray(override.inventory));

    const player = hasOverride
      ? { name: override.name ?? 'Tutor', party: overrideTeam, bag: overrideBag(override.inventory) }
      : null;

    const tutorial    = cmd.tutorial === true;
    const forceCatch  = cmd.force_catch === true;
    const canLose     = cmd.can_lose === true;
    let actions = Array.isArray(cmd.scripted_actions) ? unwrapList(cmd.scripted_actions) : [];

    if (tutorial && forceCatch && player) {
      if (player.party.length === 0) {
        player.party = buildTeam([{ species: 'Rattata', level: team[0]?.level ?? 5 }]);
      }
      if (actions.length === 0) actions = [{ type: 'use_item', itemName: 'Poké Ball' }];
      if (Object.keys(player.bag).length === 0) player.bag = { poke_ball: 1 };
    }

    const battle = scriptBattle(runner._scene, {
      type: isTrainer ? 'trainer' : 'wild',
      enemy,
      player,
      tutorial,
      alwaysCatch: forceCatch,
      canLose,
      script: actions.map(scriptAction),
    });

    // Record how the battle ended ('won' | 'run' | 'lost' | 'caught') in the
    // map var `battle_result`, so scripts can branch with if_var — e.g. a
    // static Pokémon only disappears when the player didn't black out.
    // The script goes on once the battle scene is gone and the map is back
    // (OverworldUI `post-battle-overworld-ready`), so its next text box isn't
    // drawn over the battle's last screen. After a white-out the player is on
    // another map, so the rest of the script is dropped.
    const events = runner._scene.game.events;
    events.once('battle-complete', (result) => {
      if (runner._scene.mapVars) runner._scene.mapVars.battle_result = legacyOutcome(result);
      events.once('post-battle-overworld-ready', ({ whiteOut = false } = {}) => {
        if (whiteOut) runner._abort();
        else runner._step();
      });
    });
    runner._scene.game.events.emit('battle-start', battle);
  },
};
