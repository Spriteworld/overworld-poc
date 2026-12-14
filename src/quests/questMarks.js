/**
 * What the quest log's detail page puts on its Town Map, without drawing it: where the quest's giver is and where
 * the current stage's receiver is (registry.js `stageReceiver`), placed as the Pokédex places a scene
 * (pokedexArea.js `placeOfScene`: a town or route, else a cave or building landmark, else only a name).
 */
import { placeOfScene } from '../objects/menus/pokedexArea.js';
import { stageReceiver } from './registry.js';

/**
 * @param {object} quest - a registered quest
 * @param {number} stage - the stage it is on (a finished quest's last stage, for its receiver)
 * @param {{data: object}[]} townMaps - registered Town Maps (TOWN_MAPS)
 * @returns {{people: {role: 'giver'|'receiver', name: string, place: object|null}[],
 *   marks: {roles: string[], place: object}[]}} `people` for the text, giver first, either left out when the quest
 *   names nobody; `marks` the places on a Town Map, one per place (giver and receiver in one town share a mark)
 */
export function questMarks(quest, stage, townMaps) {
  const people = [];
  const marks = [];
  const who = [['giver', quest?.giver], ['receiver', stageReceiver(quest, stage)]];
  for (const [role, person] of who) {
    if (!person?.name && !person?.scene) continue;
    const place = person.scene ? placeOfScene(person.scene, townMaps) : null;
    people.push({ role, name: person.name ?? '', place });
    if (!place?.townMap) continue;
    const same = marks.find(m => m.place.key === place.key && m.place.townMap === place.townMap);
    if (same) same.roles.push(role);
    else marks.push({ roles: [role], place });
  }
  return { people, marks };
}
