import Phaser from 'phaser';
import * as Tile from '@Objects/Tile.js';
import { buildStoredMon, buildMovePool, resolveSpecies, getMoveMaxPP } from '@spriteworld/data';
import { getPropertyValue, remapProps, Vector2, checkOnlyIf, assertNotReservedId, loadOverworldSpritesheet } from '@Utilities';
import { getGameDef, battleFeatures } from '@Data/gameDef.js';
import { dexSpec } from '@Data/dex.js';
import { resolveAiType, DEFAULT_TRAINER_AI } from '@Data/aiTypes.js';
import { rng } from '@Utilities/rng.js';
import Tileset from '@Tileset';
import Trainer from '@Objects/characters/Trainer.js';
import ScriptRunner from '../../utilities/ScriptRunner.js';
import store from '../../store/index.js';
import { trainerBattle, trainerSpritePath, legacyOutcome } from '../../battle/toBattleConfig.js';
import { tiledMonOverrides } from '@Data/tiledMon.js';
import { defeatedFlag, trainerBeaten, trainerArmed, rematchTeam } from '../../quests/rematch.js';

// ─────────────────────────────────────────────────────────────────────────────

const EXCLAIM_ANIM_KEY  = 'trainer-spotted';
const EXCLAIM_FRAMES    = { start: 21, end: 24 };
const EXCLAIM_FRAME_RATE = 10;
// Delay (ms) before the trainer starts walking after the exclamation plays.
const EXCLAIM_DURATION  = 700;

export default class {
  constructor(scene) {
    this.scene    = scene;
    this.trainers = []; // [{ obj, char, defeatedFlag, moveSub }]
  }

  /** Beaten and not armed for a rematch (quests/rematch.js): such a trainer doesn't battle. */
  _isBeaten(entry) {
    return trainerBeaten(store.state.game.gameFlags, store.state.quests?.trainers, entry.obj.name);
  }

  /** Armed for a rematch: battles with its `rematch-teams` team and `text-rematch-intro`. */
  _isArmed(entry) {
    return trainerArmed(store.state.quests?.trainers, entry.obj.name);
  }

  init() {
    this.scene.trainers = this.scene.add.group();
    // Updates are driven by GameMap.updateCharacters with camera culling.
    this.scene.trainers.runChildUpdate = false;

    const trainerObjs = this.scene.findInteractions('trainer');
    if (trainerObjs.length === 0) return;

    trainerObjs.forEach(obj => {
      if (!checkOnlyIf(getPropertyValue(obj.properties, 'only_if'), store.state.game.gameFlags, this.scene.config.variant ?? null, this.scene.mapVars ?? {})) return;
      assertNotReservedId(obj.name, 'Interactables::trainer');
      const entry = { obj, char: null, defeatedFlag: defeatedFlag(obj.name), moveSub: null };
      entry.char  = this._addToScene(obj, entry, this._isBeaten(entry));
      this.trainers.push(entry);
    });

    // Register the exclamation animation once per scene.
    if (!this.scene.anims.exists(EXCLAIM_ANIM_KEY)) {
      this.scene.anims.create({
        key:       EXCLAIM_ANIM_KEY,
        frames:    this.scene.anims.generateFrameNumbers('animation', EXCLAIM_FRAMES),
        frameRate: EXCLAIM_FRAME_RATE,
        repeat:    0,
      });
    }
  }

  /**
   * Create a Trainer character for the given Tiled object and register it with
   * the scene's interaction system.
   */
  _addToScene(obj, entry, isDefeated) {
    const texture  = getPropertyValue(obj.properties, 'overworld-texture');
    const x        = obj.x / Tile.WIDTH;
    const y        = obj.y / Tile.HEIGHT;

    const trainerDef = {
      id:              'trainer_' + obj.name,
      type:            'trainer',
      texture:         texture,
      x,
      y,
      scene:           this.scene,
      properties:      obj.properties,
      collides:        { enabled: true },
      'seen-character': 'player',
      'seen-radius':    5,
      'move':           false,
      'event-can-see-character': (charId) => this._onSpotPlayer(charId),
      ...(obj.properties ? remapProps(obj.properties) : {}),
      // remapProps may overwrite the above; restore forced values:
      'seen-character': 'player',
      'move':           false,
    };
    // Sight range is per trainer (FRLG ranges run 0-6; 0 = only battles when
    // talked to). Fall back to 5 when the map doesn't set it.
    const radius = parseInt(trainerDef['seen-radius'], 10);
    trainerDef['seen-radius'] = Number.isNaN(radius) ? 5 : radius;

    if (trainerDef['movement-behavior'] === 'spinner') {
      trainerDef.spin = true;
    }

    const trainerChar = new Trainer(trainerDef);
    this.scene.trainers.add(trainerChar);

    if (this.scene.textures.exists(texture)) {
      this._ensureAnim(texture);
      if (this.scene.ge_init) {
        this.scene.gridEngine.addCharacter(trainerChar.characterDef());
        this.scene._indexCharacter?.(trainerChar.config.id);
      }
    } else {
      const pathFactory = texture ? Tileset.sprites[texture] : null;
      if (!pathFactory) {
        if (texture) console.warn('[Trainer] no sprite path for texture:', texture);
        trainerChar.setTexture('red');
        if (this.scene.ge_init) {
          this.scene.gridEngine.addCharacter(trainerChar.characterDef());
          this.scene._indexCharacter?.(trainerChar.config.id);
        }
      } else {
        trainerChar.setTexture('red');
        if (this.scene.ge_init) {
          this.scene.gridEngine.addCharacter(trainerChar.characterDef());
          this.scene._indexCharacter?.(trainerChar.config.id);
        }
        pathFactory().then(path => {
          if (!this.scene.sys) return;
          loadOverworldSpritesheet(this.scene, texture, path).then(() => {
            this._ensureAnim(texture);
            // Update ALL trainers sharing this texture, not just the one that triggered the load.
            this.scene.trainers.getChildren()
              .filter(t => t.config?.texture === texture)
              .forEach(t => {
                t.setTexture(texture);
                if (this.scene.gridEngine?.hasCharacter(t.config.id)) {
                  this.scene.gridEngine.setWalkingAnimationMapping(t.config.id, t.characterFramesDef());
                  const dir = this.scene.gridEngine.getFacingDirection(t.config.id);
                  this.scene.gridEngine.turnTowards(t.config.id, dir);
                }
              });
          });
        });
      }
    }

    if (isDefeated) trainerChar._spotted = true;

    this.scene.interactTile(this.scene.game.config.tilemap, {
      ...trainerDef,
      id:   trainerDef.id,
      type: 'trainer',
      x:    obj.x,
      y:    obj.y,
    }, 0xff8800);

    return trainerChar;
  }

  _ensureAnim(texture) {
    if (!this.scene.anims.exists(texture + '-spin')) {
      this.scene.anims.create({
        key:       texture + '-spin',
        frames:    this.scene.anims.generateFrameNumbers(texture, { frames: [0, 4, 12, 8] }),
        frameRate: 7,
        repeat:    -1,
      });
    }
  }

  update() {}

  event() {
    this._onInteract = (tile) => {
      if (tile.obj.type !== 'trainer') return;

      const entry = this.trainers.find(t => t.char?.config.id === tile.obj.id);
      if (!entry) return;

      const player      = this.scene.characters.get('player');
      const originalDir = entry.char.getFacingDirection();
      entry.char.look(player.getOppositeFacingDirection());

      if (this._isBeaten(entry)) {
        const text = this.scene.getPropertyFromTile(entry.obj, 'text-post-defeat');
        if (!text) {
          entry.char.look(originalDir);
          return;
        }
        this.scene.game.events.emit('textbox-changedata', text);
        this.scene.game.events.once('textbox-disable', () => entry.char.look(originalDir));
        return;
      }

      // Undefeated trainer — trigger the full spot sequence (exclaim + intro text → walk → battle).
      this._onSpotPlayer(entry.char.config.id);
    };
    this.scene.game.events.on('interact-with-obj', this._onInteract);

    this._onOverworldReady = () => {
      if (!this._pendingPostDefeatScript) return;
      const { entry, script } = this._pendingPostDefeatScript;
      this._pendingPostDefeatScript = null;
      const player = this.scene.characters?.get('player');
      if (player) entry.char.look(player.getOppositeFacingDirection());
      new ScriptRunner(this.scene, [...script], { owner: entry.obj?.name ?? null }).run();
    };
    this.scene.game.events.on('post-battle-overworld-ready', this._onOverworldReady);

    // rearm_trainer on this map: the trainer looks out for the player again.
    this._onRearmed = (name) => {
      const entry = this.trainers.find(t => t.obj.name === name);
      if (entry?.char) entry.char._spotted = false;
    };
    this.scene.game.events.on('trainer-rearmed', this._onRearmed);
  }

  destroy() {
    this.scene.game.events.off('interact-with-obj', this._onInteract);
    this.scene.game.events.off('post-battle-overworld-ready', this._onOverworldReady);
    this.scene.game.events.off('trainer-rearmed', this._onRearmed);
    this.trainers.forEach(t => t.moveSub?.unsubscribe());
  }

  // ── Trainer sequence ───────────────────────────────────────────────────────

  _onSpotPlayer(charId) {
    if (this.scene.game.config.debug.console.interactableShout) console.log('Trainer::_onSpotPlayer', charId);
    const entry = this.trainers.find(t => t.char?.config.id === charId);
    if (!entry) return;
    if (entry.char._spotted) return; // already handling

    if (this._isBeaten(entry)) return;

    // Lock the trainer and disable player input immediately.
    entry.char._spotted = true;
    this.scene.registry.set('player_input', false);

    // Show exclamation animation above the trainer's head.
    const exclaim = this._showExclamation(entry.char);

    // Show the trainer's dialogue alongside the exclamation; walk when dismissed.
    const text = (this._isArmed(entry) && this.scene.getPropertyFromTile(entry.obj, 'text-rematch-intro'))
      || this.scene.getPropertyFromTile(entry.obj, 'text-intro');
    if (text) {
      this.scene.game.events.emit('textbox-changedata', text);
      this.scene.game.events.once('textbox-disable', () => {
        exclaim.destroy();
        this._walkToPlayer(entry);
      });
    } else {
      // No text — fall back to timed delay before walking.
      this.scene.time.delayedCall(EXCLAIM_DURATION, () => {
        exclaim.destroy();
        this._walkToPlayer(entry);
      });
    }
  }

  _showExclamation(trainerChar) {
    // Trainer sprites have origin (0, 0) so x/y is the top-left corner.
    // Center X = x + width/2; top of head = y. The exclamation has origin
    // (0.5, 1) so its bottom sits flush above the head with a small gap.
    const ex = this.scene.add.sprite(
      trainerChar.x + trainerChar.width / 2,
      trainerChar.y - 2,
      'animation',
      EXCLAIM_FRAMES.start,
    ).setDepth(9999).setOrigin(0.5, 1);
    ex.play(EXCLAIM_ANIM_KEY);
    return ex;
  }

  _walkToPlayer(entry) {
    const player = this.scene.characters.get('player');
    if (!player) { this._initiateConfrontation(entry); return; }

    entry.char.moveTo(player.getPosition(), {
      noPathFoundStrategy:  'CLOSEST_REACHABLE',
      pathBlockedStrategy:  'WAIT',
    });

    const checkArrival = ({ charId }) => {
      if (charId !== entry.char.config.id) return;
      const dist = Math.abs(entry.char.getPosition().x - player.getPosition().x)
                 + Math.abs(entry.char.getPosition().y - player.getPosition().y);
      if (dist <= 1) {
        entry.moveSub.unsubscribe();
        entry.moveSub = null;
        this._initiateConfrontation(entry);
      }
    };

    entry.moveSub = this.scene.gridEngine.positionChangeFinished().subscribe(checkArrival);
  }

  _initiateConfrontation(entry) {
    entry.char.stopMove(true);
    const player = this.scene.characters.get('player');
    if (player) entry.char.look(player.getOppositeFacingDirection());
    this.scene.registry.set('player_input', false);
    this._startBattle(entry);
  }

  _startBattle(entry) {
    const rematch = this._isArmed(entry);
    const team    = rematch ? rematchTeam(this.scene.getPropertyFromTile(entry.obj, 'rematch-teams'), store.state.quests.trainers[entry.obj.name]?.wins) : null;
    const battle  = this._buildTrainerBattle(entry.obj, team ?? undefined);
    this.scene.game.events.emit('battle-start', battle);
    this.scene.game.events.once('battle-complete', (result) => {
      this._onBattleComplete(entry, legacyOutcome(result), rematch);
    });
  }

  /**
   * The `battle-start` payload for a map trainer (toBattleConfig.js trainerBattle). The trainer's lines in battle
   * (docs/map_building.md): `text-battle-start` before the first turn; `text-mid-fight` as they send out their
   * last Pokémon (at low HP when they have only one); `text-first-down`, `text-last-switch-in`, `text-last-low-hp`
   * for those moments; `text-post-defeat` after "Player defeated X!"; `text-won-fight` when the player whites out.
   * `team` replaces `trainer-pokemon` (a rematch team, quests/rematch.js `rematchTeam`).
   */
  _buildTrainerBattle(obj, team) {
    const party           = this._parseTrainerTeam(obj, team);
    const overworldSprite = getPropertyValue(obj.properties, 'overworld-texture');
    const battleSprite    = getPropertyValue(obj.properties, 'battle-texture') || overworldSprite;
    return trainerBattle(this.scene, {
      name:       this.scene.getPropertyFromTile(obj, 'trainer-name') || obj.name,
      party,
      ai:         resolveAiType(getPropertyValue(obj.properties, 'use-ai'), DEFAULT_TRAINER_AI),
      prizeMoney: this._calcPrizeMoney(obj, party),
      sprite:     trainerSpritePath(battleSprite, Tileset?.trainer),
      text: {
        start:        getPropertyValue(obj.properties, 'text-battle-start'),
        midFight:     getPropertyValue(obj.properties, 'text-mid-fight'),
        firstDown:    getPropertyValue(obj.properties, 'text-first-down'),
        lastSwitchIn: getPropertyValue(obj.properties, 'text-last-switch-in'),
        lastLowHp:    getPropertyValue(obj.properties, 'text-last-low-hp'),
        defeat:       getPropertyValue(obj.properties, 'text-post-defeat'),
        victory:      getPropertyValue(obj.properties, 'text-won-fight'),
      },
      // Items the trainer's AI may use (`trainer-items`: inventory-entry list; toBattleConfig.js trainerItems).
      items:      this.scene.getPropertyFromTile(obj, 'trainer-items') ?? [],
    });
  }

  /**
   * Returns the prize money for winning against this trainer.
   * Uses the Tiled `prize-money` property if set, otherwise falls back to
   * the Gen 3 formula: highest party level × 50.
   * @param {object} obj - Tiled object.
   * @param {Array}  team - Parsed trainer team specs.
   * @returns {number}
   */
  _calcPrizeMoney(obj, team) {
    const explicit = getPropertyValue(obj.properties, 'prize-money');
    if (explicit != null) { return Math.max(0, parseInt(explicit, 10) || 0); }
    const highestLevel = team.reduce((max, p) => Math.max(max, p.level ?? 1), 1);
    return highestLevel * 50 * (getGameDef().prizeMoneyMultiplier ?? 1);
  }

  _parseTrainerTeam(obj, raw = this.scene.getPropertyFromTile(obj, 'trainer-pokemon')) {
    let specs;

    if (Array.isArray(raw)) {
      // New Tiled list format: each entry is { propertytype, type, value: { species, level, move1-4, item } }
      specs = raw
        .slice(0, 6)
        .map(entry => entry.value ?? entry)
        .filter(v => v.species);
    } else {
      try { specs = JSON.parse(raw || '[]'); } catch { return []; }
    }

    const game     = getGameDef().game;
    const movePool = buildMovePool(game);

    return specs.map(spec => {
      const { id: speciesId } = spec.species != null
        ? resolveSpecies(spec.species, game, dexSpec())
        : { id: null };
      if (speciesId == null) return null;

      // Resolve Tiled move1-4 / legacy moves[] into a fully-formed moves array.
      // If neither is provided, leave `moves` undefined and let buildMon roll it.
      const moveNames = [spec.move1, spec.move2, spec.move3, spec.move4]
        .filter(m => typeof m === 'string' && m.trim() !== '');
      let moves;
      if (moveNames.length > 0) {
        moves = moveNames.map(name => {
          const pp = getMoveMaxPP(name, game) ?? 5;
          return { name, pp: { max: pp, current: pp } };
        });
      } else if (spec.moves?.length) {
        moves = spec.moves.slice(0, 4).map(m => {
          if (typeof m === 'string') {
            const pp = getMoveMaxPP(m, game) ?? 5;
            return { name: m, pp: { max: pp, current: pp } };
          }
          return m;
        });
      }

      const overrides = {
        rng,
        game,
        dex:       dexSpec(),
        movePool,
        movesMode: getGameDef().learnsets,
        maxIvs:    !!getGameDef().maxIvs,
        pid:       spec.pid ?? rng(),
        // Never shiny unless the canTrainerMonBeShiny battle feature is on or the entry says shiny.
        trainer:   true,
        features:  battleFeatures(),
      };
      Object.assign(overrides, tiledMonOverrides(spec));
      if (moves        != null) overrides.moves   = moves;

      return buildStoredMon(speciesId, spec.level ?? 1, overrides);
    }).filter(Boolean);
  }

  /**
   * A won battle: the first win sets `trainer_defeated_<name>` and queues `post-defeat-script`; a rematch win counts
   * in the quests store (`TRAINER_WON` disarms the trainer) and runs no script, so story scripts run once.
   */
  _onBattleComplete(entry, result, rematch = false) {
    if (result !== 'won') return;
    entry.char.setDefeated();
    if (rematch) {
      store.commit('quests/TRAINER_WON', entry.obj.name);
      return;
    }

    store.commit('game/PATCH_FLAGS', { [entry.defeatedFlag]: true });

    const postScript = this.scene.getPropertyFromTile(entry.obj, 'post-defeat-script');
    if (postScript && Array.isArray(postScript) && postScript.length > 0) {
      this._pendingPostDefeatScript = { entry, script: postScript };
    }
  }
}
