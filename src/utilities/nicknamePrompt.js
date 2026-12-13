import store from '../store/index.js';
import ChoicePrompt from './ChoicePrompt.js';
import { MAX_NAME_LEN, sanitizeName } from './sanitizeName.js';
import { expandText } from './textTokens.js';
import { genderSymbol, monIsShiny } from './monInfo.js';
import { openNamingScreen, namingScreenAvailable } from './namingScreen.js';

/**
 * Offer to nickname a Pokémon the player just got (a gift, a starter or a catch), as the Nickname option says
 * (`game.nicknameMode`):
 * - 'ask' (default): "Do you want to give a nickname to {SPECIES}?" in the text box with a YES/NO prompt, then
 *   the naming screen. Leaving the name blank keeps the Pokémon unnamed (FR's SaveInputText).
 * - 'off': nothing is asked.
 * - 'always' (nuzlocke): "Give a nickname to {SPECIES}." and the naming screen straight away, shown again until a
 *   name is given (unless the game has no naming screen to show).
 * The name is sanitized by the `party/SET_NICKNAME` mutation.
 * @param {Phaser.Scene} scene - the scene the YES/NO prompt draws in (OverworldUI, which owns the text box)
 * @param {number} pid - the Pokémon, in the party or the box
 * @param {Function} onDone - called once the player has answered (straight away if there is no such Pokémon, or
 *   the option is 'off')
 * @param {{ask?: (scene: Phaser.Scene, request: object) => (Promise<string|null>|string|null),
 *   mode?: 'ask'|'off'|'always'}} [opts] - what asks for the name (default the naming screen, given `openNamingScreen`'s
 *   options), and the mode (default the option)
 */
export function askNickname(scene, pid, onDone, { ask = openNamingScreen, mode = store.state.game?.nicknameMode ?? 'ask' } = {}) {
  const { list = [], box = [] } = store.state.party;
  const mon = [...list, ...box].find(m => m?.pid === pid);
  if (!mon || mode === 'off') { onDone(); return; }

  const events  = scene.game.events;
  const species = `{species:${mon.species}}`;
  const request = {
    title: expandText(`${species}'s nickname?`),
    maxChars: MAX_NAME_LEN,
    initial: '',
    mon: { species: mon.species, shiny: monIsShiny(mon), gender: genderSymbol(mon) },
  };
  /** Ask once; resolves whether a name was kept. */
  const askOnce = async () => {
    const typed = await ask(scene, request);
    if (!sanitizeName(typed ?? '')) return false;
    store.commit('party/SET_NICKNAME', { pid, nickname: typed });
    return true;
  };
  const finish = (err) => {
    if (err) console.error('[nicknamePrompt] asking for a nickname failed', err);
    onDone();
  };

  if (mode === 'always') {
    events.once('textbox-ready', () => {
      events.emit('textbox-disable');
      const canAsk = ask !== openNamingScreen || namingScreenAvailable(scene);
      (async () => {
        while (canAsk && !(await askOnce()));
      })().then(() => finish(), finish);
    });
    events.emit('textbox-changedata', `Give a nickname to ${species}.`);
    return;
  }

  events.once('textbox-ready', () => {
    events.emit('textbox-intercept');
    new ChoicePrompt(scene, ['YES', 'NO'], (idx) => {
      events.emit('textbox-disable');
      if (idx !== 0) { onDone(); return; }
      askOnce().then(() => finish(), finish);
    });
  });
  events.emit('textbox-changedata', `Do you want to give a nickname to ${species}?`);
}

/**
 * Ask for nicknames one Pokémon after another (the catches of one battle).
 * @param {Phaser.Scene} scene
 * @param {number[]} pids
 * @param {Function} onDone
 * @param {object} [opts] - as askNickname
 */
export function askNicknames(scene, pids, onDone, opts) {
  if (!pids?.length) { onDone(); return; }
  const [pid, ...rest] = pids;
  askNickname(scene, pid, () => askNicknames(scene, rest, onDone, opts), opts);
}
