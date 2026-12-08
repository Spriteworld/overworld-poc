/**
 * Trainer ID generation — Gen 1/2/3 style. Each trainer (player, NPC,
 * rival) has a 16-bit public TID in the range [0, 65535]. The player also
 * has a 16-bit secret ID (`game.secretId`), as in Gen 3: a Pokémon's
 * shininess comes from its personality and its original trainer's TID and
 * SID (data `isShiny`). Also used for the SID.
 */
export function generateTid() {
  return Math.floor(Math.random() * 0x10000);
}

/**
 * The player's original-trainer IDs, from the game store state.
 * @param {{trainerId?: number, secretId?: number}} game - `store.state.game`
 * @returns {{tid: number, sid: number}}
 */
export function playerOt(game) {
  return { tid: (game?.trainerId ?? 0) & 0xffff, sid: (game?.secretId ?? 0) & 0xffff };
}

/**
 * A gifter's original-trainer IDs, fixed by its name (FNV-1a hash), so the
 * same gifter always gives Pokémon with the same OT, like the games' fixed
 * in-game gift and trade OTs. Case-insensitive.
 * @param {string} gifter
 * @returns {{tid: number, sid: number}}
 */
export function giftOt(gifter) {
  let h = 0x811c9dc5;
  for (const ch of String(gifter ?? '').toLowerCase()) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return { tid: h & 0xffff, sid: h >>> 16 };
}

/** Format a TID for display — always five digits, zero-padded. */
export function formatTid(tid) {
  const n = Number.isFinite(tid) ? (tid | 0) & 0xffff : 0;
  return String(n).padStart(5, '0');
}
