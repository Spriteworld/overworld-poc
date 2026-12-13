import { monIsShiny, pokerusState } from '@Utilities/monInfo.js';
import { makeStatusIcon, STATUS_ICON_W, STATUS_ICON_H } from '../common/iconSheets.js';

// Re-export pieces that have moved into dedicated common/ modules, so existing
// callers importing from this file keep working.
export { getMoveMeta } from '../common/moveMeta.js';
export {
  drawTypeCategoryPill, TYPE_CAT_PILL_W, TYPE_CAT_PILL_H,
} from '../common/TypeCategoryPill.js';
export {
  drawMovesPanel, drawMoveRow, MOVES_PANEL_ROW_H,
} from '../common/MovesPanel.js';

/** Returns slot bg/border colors for a given interaction state. */
export function slotColors(state) {
  switch (state) {
    case 'selected': return { bg: 0xfff5cc, border: 0xffcc00, lw: 3 };
    case 'cursor':   return { bg: 0xdce8f0, border: 0x3399ff, lw: 3 };
    case 'target':   return { bg: 0xd4f0d4, border: 0x44aa44, lw: 3 };
    default:         return { bg: 0xdce8f0, border: 0x181818, lw: 2 };
  }
}

/** The mon's status (a data STATUS value such as 'PARALYZED'), or null. An old counter map gives its first key. */
export function getActiveStatus(mon) {
  const s = mon?.status;
  if (!s) return null;
  if (typeof s === 'string') return s;
  for (const [k, v] of Object.entries(s)) if (v > 0) return k;
  return null;
}

/**
 * Draw a status icon (from the `statuses` spritesheet) centred vertically at `cy`
 * with its left edge at `x`. Returns the width drawn.
 */
export function drawStatusBadge(menu, x, cy, statusKey) {
  const { scene, reg } = menu;
  const icon = makeStatusIcon(scene, x, Math.round(cy - STATUS_ICON_H / 2), statusKey);
  if (!icon) return 0;
  reg(icon);
  return STATUS_ICON_W;
}

/** The cured-Pokérus mark: a small smiley face centred at (cx, cy), as the Gen 3 summary shows. */
function _drawCuredMark(scene, cx, cy, r) {
  const g = scene.add.graphics();
  g.fillStyle(0xf8d030, 1);
  g.fillCircle(cx, cy, r);
  g.lineStyle(1, 0x806000, 1);
  g.strokeCircle(cx, cy, r);
  g.fillStyle(0x403000, 1);
  g.fillRect(cx - 2, cy - 2, 1, 2);
  g.fillRect(cx + 1, cy - 2, 1, 2);
  g.beginPath();
  g.arc(cx, cy, r * 0.55, 0.2 * Math.PI, 0.8 * Math.PI, false);
  g.strokePath();
  return g;
}

/** Draw a 5-point star graphic centred at (cx, cy). */
function _drawStar(scene, cx, cy, rOuter, color) {
  const rInner = rOuter * 0.45;
  const points = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    points.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  const g = scene.add.graphics();
  g.fillStyle(color, 1);
  g.fillPoints(points, true);
  g.lineStyle(1, 0x8a6400, 1);
  g.strokePoints(points, true);
  return g;
}

/**
 * Draw inline shiny (gold star) + Pokérus centred vertically at `cy`: the PKRS sheet icon while infected, a small
 * smiley once cured (as the Gen 3 summary marks it). Left edge starts at `x`. Returns total width consumed.
 */
export function drawMonIndicators(menu, x, cy, mon) {
  const { scene, reg } = menu;
  let dx = x;

  if (monIsShiny(mon)) {
    const R = 6;
    reg(_drawStar(scene, dx + R, cy, R, 0xf0c020));
    dx += R * 2 + 4;
  }

  const pokerus = pokerusState(mon);
  if (pokerus === 'infected') {
    const icon = makeStatusIcon(scene, dx, Math.round(cy - STATUS_ICON_H / 2), 'PKRS');
    if (icon) {
      reg(icon);
      dx += STATUS_ICON_W + 4;
    }
  } else if (pokerus === 'cured') {
    reg(_drawCuredMark(scene, dx + 5, cy, 5));
    dx += 14;
  }

  return dx - x;
}
