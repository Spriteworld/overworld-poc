import Phaser from 'phaser';
import { pokemonIcon, ballSprite, ensureTexture, inkBox } from '@spriteworld/battle';
import store from '../../store/index.js';
import { gameState } from '@Data/gameState.js';
import { getDex } from '@Data/dex.js';
import { questsEnabled } from '@Data/gameDef.js';
import { MAP_REGISTRY, TOWN_MAPS } from '@/worlds/registry.js';
import { ASSETS_BASE } from '../../battle/assetsBase.js';
import { KitPanel, PANEL, gen3Caps } from './kitPanel.js';
import { routeEncounters } from './routeEncounters.js';
import { placeOfScene, placeLabel } from './pokedexArea.js';
import { townMapFor, locatePlayer } from '@Utilities/townMap.js';
import { questStage } from '../../quests/registry.js';
import { progressText } from './QuestLogScreen.js';
import { toastParts, TOAST_H, TOAST_FADE_MS } from '@Utilities/toast.js';

/** The tracker's column, left of the main menu (logical px; the main menu starts at MX = 612 canvas px). */
export const TRACKER = Object.freeze({ x: PANEL.x, y: PANEL.y, width: 196 });

/** A quest row's height, and a route cell's width and height (logical px). */
const QUEST_ROW = 24;
const CELL_W = 30;
const CELL_H = 25;
/** Where a cell's icon stands: its baseline, below the cell's top (logical px). */
const CELL_BASE = 23;
/** A route group's heading (GRASS, WATER …), and the gap after a group (logical px). */
const GROUP_HEAD = 11;
const GROUP_GAP = 3;
/**
 * The logical px an icon's art pixel is drawn at, about: every icon at the same scale, so a big POKéMON shows
 * bigger than a small one (the icons are all 68×56, the tallest about 44 art px).
 */
const ICON_PX = 0.55;

/**
 * The route section's groups (GRASS, WATER, FISHING …) and their cells: the species the encounter tables where the
 * player stands can give, by how they are met. Read from the Pokédex's own records (`pokedex.state.entries`), not
 * the debug-filled getter, so an unseen one shows '?'; without the Pokédex every one is '?'.
 */
export function trackerRouteGroups(map = gameState.currentMap, mapJson = MAP_REGISTRY[map] ?? null) {
  const flags = gameState.game.gameFlags ?? {};
  const speciesId = (name) => {
    try {
      const dex = getDex();
      const id = dex.resolve(name);
      return id != null && dex.has(id) ? id : null;
    } catch { return null; }
  };
  const records = flags.has_pokedex ? store.state.pokedex?.entries ?? {} : {};
  return routeEncounters(mapJson, gameState.playerTile, records, speciesId);
}

/**
 * A map scene's tilemap, shaped as the Tiled JSON routeEncounters reads: the encounter plugins' own data. A merged
 * outdoor map (Kanto's KantoWorld) is built from many maps and has no JSON of its own in MAP_REGISTRY; its route
 * `location` objects are in its tilemap, in the same pixel space as the player's tile. Null without one.
 */
export function liveMapJson(mapScene) {
  const tm = mapScene?.config?.tilemap;
  if (!tm) return null;
  return { tilewidth: tm.tileWidth, tileheight: tm.tileHeight, properties: tm.properties, layers: tm.objects ?? [] };
}

/**
 * The route section's heading: where the player is as the Town Map names it ('ROUTE 1' on the merged world map,
 * 'VIRIDIAN FOREST' in a cave, the town outside in a building), else the scene's place name.
 * @param {string} map the scene key
 * @param {(map: string, x: number, y: number) => ({x: number, y: number}|null)} [masterTileOf]
 */
export function trackerPlaceLabel(map = gameState.currentMap, masterTileOf) {
  const tm = townMapFor(TOWN_MAPS, map);
  const tile = gameState.playerTile;
  const you = tm && tile
    ? locatePlayer(tm.data, { map, x: tile.x, y: tile.y }, store.state.game.lastOutdoorLocation, masterTileOf)
    : null;
  return you?.label ? placeLabel(you.label) : placeOfScene(map, TOWN_MAPS).label;
}

/**
 * Which of the tracker's windows show under the location: the wild POKéMON only where the encounter tables give
 * some, and the quests only in a game with quests that has some on the go.
 * @param {object[]} groups trackerRouteGroups
 * @param {object[]} questRows the `quests/trackerQuests` getter
 */
export function trackerSections(groups, questRows) {
  return { route: groups.length > 0, quests: questsEnabled() && questRows.length > 0 };
}

/** The text of a tracker row's progress: the first unfinished objective's count, else ''. */
export function trackerProgress(id) {
  const stage = store.getters['quests/stage'](id);
  const open = stage?.objectives?.find(o => !o.done);
  return open ? progressText(open) : '';
}

/**
 * The pause screen's tracker, beside the main menu, top down:
 * - where the player is, in a toast's window that fades in;
 * - the POKéMON the encounter tables where the player stands can give, '?' for any not yet seen (only where there
 *   are wild POKéMON);
 * - the three quests the player follows (pinned in the QUEST LOG, topped up with the most recently changed) with
 *   what each asks now (only with quests on the go, in a game with quests: the game definition's `quests`).
 * Drawn into the menu's content, so every screen change clears it; the main menu redraws it.
 */
export default class QuestTracker {
  constructor(menu) {
    this.menu = menu;
  }

  build() {
    const kit = new KitPanel(this.menu);
    // The map on show (the registry's: a test map opened straight away leaves the store's currentMap behind).
    const map = this.menu.scene.registry?.get?.('map') ?? gameState.currentMap;
    let mapScene = null;
    try { mapScene = this.menu.scene.scene?.get?.(map) ?? null; } catch { mapScene = null; }
    const masterTileOf = (key, x, y) => (key === map ? mapScene?.masterTile?.(x, y) ?? null : null);
    const groups = trackerRouteGroups(map, liveMapJson(mapScene) ?? MAP_REGISTRY[map] ?? null);
    const rows = store.getters['quests/trackerQuests'];
    const shows = trackerSections(groups, rows);

    let y = this._location(kit, TRACKER.y, trackerPlaceLabel(map, masterTileOf));
    if (shows.route) y = this._route(kit, y, groups) + 4;
    if (shows.quests) this._quests(kit, y, rows);
  }

  /** Where the player is, in a toast's window fading in. @returns {number} the top for the next window */
  _location(kit, top, label) {
    if (!label) return top;
    const box = kit.add(new Phaser.GameObjects.Container(kit.scene, TRACKER.x, top, toastParts(kit.scene, label, kit.theme)));
    box.setAlpha(0);
    kit.scene.tweens?.add?.({ targets: box, alpha: 1, duration: TOAST_FADE_MS });
    return top + TOAST_H + 4;
  }

  /** The QUESTS window: the tracker's quests (at least one). @returns {number} its bottom */
  _quests(kit, top, rows) {
    const head = 14;
    const height = head + rows.length * QUEST_ROW + 10;
    const r = { x: TRACKER.x, y: top, width: TRACKER.width, height };
    const inner = kit.window(r).inner;
    const x = r.x + inner.x + 4;
    const right = r.x + inner.x + inner.width - 4;
    const w = right - x;
    let y = r.y + inner.y + 1;
    kit.textOn(x, y + 5, 'QUESTS', 'windowDim', { size: 8 });
    y += head;
    for (const { quest, entry } of rows) {
      const progress = trackerProgress(quest.id);
      const name = kit.textOn(x, y + 5, gen3Caps(quest.name ?? quest.id), 'window', { size: 10 });
      let p = null;
      if (progress) p = kit.textOn(right, y + 5, progress, 'windowDim', { size: 8, originX: 1 });
      fitText(name, w - (p ? p.displayWidth + 6 : 0));
      fitText(kit.textOn(x + 4, y + 16, questStage(quest, entry.stage)?.text ?? '', 'windowDim', { size: 8 }), w - 4);
      y += QUEST_ROW;
    }
    return r.y + r.height;
  }

  /**
   * The wild POKéMON window: a heading for each way they are met (GRASS, WATER, FISHING …; at least one) over its
   * POKéMON. @returns {number} its bottom
   */
  _route(kit, top, groups) {
    const head = 14;
    const perRow = Math.max(1, Math.floor((TRACKER.width - 12) / CELL_W));
    const groupH = g => GROUP_HEAD + Math.ceil(g.cells.length / perRow) * CELL_H;
    const body = groups.reduce((h, g) => h + groupH(g), 0) + GROUP_GAP * (groups.length - 1);
    const r = { x: TRACKER.x, y: top, width: TRACKER.width, height: head + body + 14 };
    const inner = kit.window(r).inner;
    const x = r.x + inner.x + 4;
    let y = r.y + inner.y + 1;
    kit.textOn(x, y + 5, 'WILD POKéMON', 'windowDim', { size: 8 });
    y += head;
    const caughtBall = ballSprite('poke_ball');
    for (const group of groups) {
      kit.textOn(x, y + GROUP_HEAD / 2, group.label, 'window', { size: 8 });
      group.cells.forEach((cell, i) => {
        const cx = x + (i % perRow) * CELL_W + CELL_W / 2;
        const base = y + GROUP_HEAD + Math.floor(i / perRow) * CELL_H + CELL_BASE;
        this._icon(kit, pokemonIcon(cell.seen && cell.id != null ? cell.id : 0), cx, base);
        if (cell.caught) kit.art(caughtBall, cx + 11, base - 4, 8);
      });
      y += groupH(group) + GROUP_GAP;
    }
    return r.y + r.height;
  }

  /**
   * A Pokémon icon standing on (cx, base): its drawn part centred on cx with its bottom on base, at the same whole
   * number of canvas pixels per art pixel as every other icon (ICON_PX), so the POKéMON keep their sizes.
   */
  _icon(kit, tex, cx, base) {
    const { scene } = kit;
    const img = kit.add(new Phaser.GameObjects.Image(scene, cx, base, '__DEFAULT').setVisible(false));
    const show = () => {
      if (!img.scene || !kit.live || !scene.textures.exists(tex.key)) return;
      const box = inkBox(scene, tex.key);
      img.setTexture(tex.key).setOrigin(box.x + box.width / 2, box.y + box.height).setVisible(true);
      const k = kit.canvasScale();
      img.setScale(Math.max(1, Math.round(ICON_PX * k)) / k);
    };
    if (ensureTexture(scene, tex, { basePath: ASSETS_BASE, done: show })) show();
    return img;
  }
}

/** Shorten a text with '…' until it is at most `width` logical px wide. */
function fitText(text, width) {
  if (!text || width <= 0 || text.displayWidth <= width) return text;
  let str = text.text;
  while (str.length > 1 && text.displayWidth > width) {
    str = str.slice(0, -1);
    text.setText(`${str.trimEnd()}…`);
  }
  return text;
}
