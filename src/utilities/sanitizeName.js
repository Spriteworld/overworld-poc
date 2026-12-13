/** The longest name the player can type: a trainer, rival or Pokémon nickname (the games' 10-character limit). */
export const MAX_NAME_LEN = 10;

// Kept: Latin letters (accents included), digits, single spaces and a little punctuation. Everything else goes:
// control and format characters (newlines, zero-width and bidi marks), combining marks (stacked "zalgo" text),
// emoji and other scripts the window font can't draw, and the characters text markup uses: `{` `}` would let a
// name inject placeholders like {player} into every text box it is shown in.
const DISALLOWED = /[^\p{Script=Latin}0-9 .,'!?&\-♂♀]/gu;

/**
 * A name typed by the player, made safe to show in text boxes, menus and the battle UI: compatibility forms folded
 * (NFKC, so full-width letters become plain ones), disallowed characters removed, whitespace collapsed and trimmed,
 * then cut to `max` characters. Returns '' when nothing usable is left.
 * @param {*} raw - what the player typed (non-strings, null and undefined give '')
 * @param {number} [max]
 * @returns {string}
 */
export function sanitizeName(raw, max = MAX_NAME_LEN) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\s+/gu, ' ')
    .replace(DISALLOWED, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, max).join('').trim();
}
