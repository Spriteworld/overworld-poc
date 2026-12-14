/**
 * The overworld's quest banner (OverworldUI, on the EventBus `quest-updated`): what it says for a quest change, or
 * null for none. A game with quests switched off (gameDef `quests: false`) runs its story quests silently, so it
 * shows nothing.
 */
import { getQuest } from './registry.js';

const WORDS = { start: 'New quest', advance: 'Quest updated', complete: 'Quest complete', fail: 'Quest failed' };

/**
 * @param {{id: string, kind: 'start'|'advance'|'complete'|'fail'}} change
 * @param {boolean} enabled - `questsEnabled()` for the active game definition
 * @returns {string|null} e.g. "New quest: OAK'S PARCEL"
 */
export function questBanner({ id, kind } = {}, enabled) {
  const quest = getQuest(id);
  if (!enabled || !quest || !WORDS[kind]) return null;
  // Gen-3 capitals with POKé's é kept small (kitPanel gen3Caps; that module needs Phaser).
  const name = String(quest.name ?? quest.id).toUpperCase().replace(/É/g, 'é');
  return `${WORDS[kind]}: ${name}`;
}
