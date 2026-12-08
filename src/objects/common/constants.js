// ─── Canvas ────────────────────────────────────────────────────────────────
export const SX = 0;
export const SY = 0;
export const SW = 800;
export const SH = 600;

// ─── Main menu panel (right side) ──────────────────────────────────────────
export const MX     = 612;
export const MY     = 80;
export const MW     = 170;
export const ITEM_H = 28;
export const PAD    = 12;

// ─── Pokédex screen ────────────────────────────────────────────────────────
export const DEX_LIST_W   = 200;
export const DEX_ITEM_H   = 32;
export const DEX_VISIBLE  = 16;
export const DEX_DETAIL_X = SX + DEX_LIST_W + 28;
export const DEX_DETAIL_W = SW - DEX_LIST_W - 44;

// ─── Text styles ───────────────────────────────────────────────────────────
// Vertical padding on every style — fallback-font glyphs (♂ / ♀ / ✦ / …) are
// taller than the Gen3 line box and get clipped by Phaser without padding.
//
// These objects are recoloured IN PLACE from the window theme by
// `applyMenuTheme` (utilities/windowTheme.js), so screens that build text from
// them follow the theme. Spread them (`{ ...TEXT_STYLE_BODY, … }`) when
// building, never keep a copy across rebuilds.
const TEXT_PAD = { padding: { y: 3 } };

export const TEXT_STYLE      = { fontFamily: 'Gen3', fontSize: '14px', color: '#181818', ...TEXT_PAD };
export const TEXT_STYLE_BOLD = { fontFamily: 'Gen3', fontSize: '14px', color: '#181818', fontStyle: 'bold', ...TEXT_PAD };
export const TEXT_STYLE_BODY = { fontFamily: 'Gen3', fontSize: '13px', color: '#181818', ...TEXT_PAD };
export const TEXT_STYLE_HINT = { fontFamily: 'Gen3', fontSize: '12px', color: '#888888', ...TEXT_PAD };
export const TEXT_STYLE_SM   = { fontFamily: 'Gen3', fontSize: '11px', color: '#181818', ...TEXT_PAD };

/**
 * Colours for things drawn straight on a menu window (not on a card with its
 * own fill). Also recoloured in place by `applyMenuTheme`.
 *   text — body text (CSS)       dim  — headers, hints, unusable rows (CSS)
 *   selected — the cursor row in lists drawn without a kit Menu (CSS)
 *   line — strong rules (number) rule — separators and dividers (number)
 */
export const UI_COLORS = {
  text: '#181818',
  dim:  '#888888',
  selected: '#181818',
  line: 0x181818,
  rule: 0xaaaaaa,
};
