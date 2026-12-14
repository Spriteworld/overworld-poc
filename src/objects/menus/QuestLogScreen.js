import store from '../../store/index.js';
import { gameState } from '@Data/gameState.js';
import { getDex } from '@Data/dex.js';
import { questsEnabled } from '@Data/gameDef.js';
import { TOWN_MAPS } from '@/worlds/registry.js';
import { townMapFor, locatePlayer } from '@Utilities/townMap.js';
import { KitPanel, PANEL, MESSAGE_H, TAB_H, gen3Caps } from './kitPanel.js';
import TabCursor from './TabCursor.js';
import { drawTownMap } from './townMapImage.js';
import { areaMarks } from './pokedexArea.js';
import { getItemLabel, resolveItemId } from '@Data/itemDefs.js';
import { questCategory, questStage } from '../../quests/registry.js';
import { objectiveLabel } from '../../quests/objectives.js';
import { questMarks } from '../../quests/questMarks.js';
import { TRACKER_SIZE } from '../../store/modules/quests.js';

/** The log's tabs, left to right. */
export const LOG_TABS = Object.freeze([
  { key: 'accepted',  label: 'Accepted',  help: 'The quests you are on. A: the quest.', empty: 'NO QUESTS' },
  { key: 'completed', label: 'Completed', help: 'The quests you have finished.',      empty: 'NONE FINISHED' },
]);

/** How each category reads at a row's right end. */
export const CATEGORY_LABELS = Object.freeze({ story: 'STORY', side: 'SIDE', rematch: 'REMATCH', trade: 'TRADE' });

/**
 * The detail page's Town Map marks: the giver's, the receiver's, one place both are in, and where you are. Colours
 * the map itself doesn't use (its towns are red, its land routes white, its sea and water routes blue), each mark
 * outlined in black. Places are squares; you are a disc.
 */
export const MARK_COLORS = Object.freeze({ giver: 0xf8d830, receiver: 0xf040c8, both: 0xf89028, you: 0x8838f8 });

/** A list row's height (logical px). */
const ROW = 16;

/** A species' display name for an objective that names one ('#25' when the world lacks it). */
function speciesName(id) {
  try { return gen3Caps(getDex().getEntry(id).name); } catch { return `#${id}`; }
}

/** A quest's rewards as words ('$500, 5× POKé BALL'), or '' for none. */
export function rewardText(rewards = {}) {
  const parts = [];
  if (rewards.money) parts.push(`$${Number(rewards.money).toLocaleString('en-US')}`);
  for (const it of rewards.items ?? []) {
    const id = resolveItemId(it.item ?? it.id) ?? it.item ?? it.id;
    parts.push(`${(it.qty ?? 1) > 1 ? `${it.qty}× ` : ''}${gen3Caps(getItemLabel(id))}`);
  }
  for (const mon of rewards.pokemon ?? []) parts.push(speciesName(mon.species ?? mon));
  return parts.join(', ');
}

/**
 * Whether the pause menu lists QUEST LOG: once a quest has been taken on, in a game that has quests (the game
 * definition's `quests`; with it off, story quests run silently and the log stays hidden).
 */
export function questLogShown() {
  return questsEnabled() && !!store.getters['quests/anyAccepted'];
}

/**
 * A tab's rows: ACCEPTED the active quests, newest change first; COMPLETED the finished ones (failed among them),
 * most recently finished first.
 * @returns {{id: string, quest: object, entry: object, label: string, detail: string, tracked: boolean,
 *   failed: boolean}[]}
 */
export function questLogRows(tab) {
  const list = tab === 0 ? store.getters['quests/active'] : store.getters['quests/completed'];
  const tracked = store.state.quests.tracked ?? [];
  return list.map(({ quest, entry }) => {
    const failed = entry.status === 'failed';
    let detail = CATEGORY_LABELS[questCategory(quest)];
    if (failed) detail = 'FAILED';
    else if (tab === 1 && entry.times > 1) detail = `×${entry.times}`;
    return { id: quest.id, quest, entry, label: gen3Caps(quest.name ?? quest.id), detail, tracked: tracked.includes(quest.id), failed };
  });
}

/** Progress on a stage's objectives as the tracker and the detail show it: '2/5' for a count, '' for a yes/no. */
export function progressText({ progress, goal, done }) {
  if (goal > 1) return `${progress}/${goal}`;
  return done ? 'DONE' : '';
}

/**
 * QUEST LOG: a tab strip (ACCEPTED, COMPLETED) over the quests, the message box saying what the cursor quest is
 * about. A opens a quest: what it asks now and its objectives, who gave it and who it ends with, and a Town Map
 * marking where they are. On an accepted quest's page A pins it to the pause screen's tracker (or unpins it);
 * three can be pinned.
 */
export default class QuestLogScreen {
  constructor(menu) {
    this.menu = menu;
    // ◄► change the tab from the list too: a row has no value of its own to change.
    this.tabs = new TabCursor(LOG_TABS.length, tab => questLogRows(tab).length, { sidesInList: true });
    this._top = 0;
    /** The open quest's id, or null on the list. */
    this.detail = null;
    /** A message for the next draw only (the tracker is full). */
    this._note = null;
  }

  /** Opened from the main menu: ACCEPTED, the cursor on its first quest (on the strip when it has none). */
  reset() {
    this.tabs.reset();
    if (questLogRows(0).length) this.tabs.enter();
    this._top = 0;
    this.detail = null;
    this._note = null;
  }

  _rebuild() {
    this.menu._clearSubTexts();
    this.build();
  }

  build() {
    if (this.detail) this._buildDetail();
    else this._buildList();
    this._note = null;
  }

  _buildList() {
    const kit = new KitPanel(this.menu);
    const pad = 4;
    this.tabs.clamp();
    const { tab, cursor, onTabs } = this.tabs;
    const rows = questLogRows(tab);
    kit.tabs({ x: PANEL.x, y: PANEL.y, width: PANEL.width, height: TAB_H }, LOG_TABS.map(t => gen3Caps(t.label)),
      { open: tab, focused: onTabs });
    const listY = PANEL.y + TAB_H + pad;
    const list = { x: PANEL.x, y: listY, width: PANEL.width, height: PANEL.y + PANEL.height - MESSAGE_H - pad - listY };
    this._top = kit.list(list, rows, {
      cursor: onTabs ? -1 : cursor, top: this._top, rowHeight: ROW, empty: LOG_TABS[tab].empty,
      draw: (row, r) => {
        const style = row.failed && !r.on ? 'windowDim' : r.style;
        kit.textOn(r.x + 10, r.cy, row.label, style, { size: 12 });
        if (row.tracked) kit.pips(r.x + 3, r.cy - 3, 1, 0);
        kit.textOn(r.right - 4, r.cy, row.detail, r.on ? r.style : 'windowDim', { size: 9, originX: 1 });
      },
    });
    const message = { x: PANEL.x, y: PANEL.y + PANEL.height - MESSAGE_H, width: PANEL.width, height: MESSAGE_H };
    const text = onTabs || !rows[cursor] ? LOG_TABS[tab].help : rows[cursor].quest.summary ?? questStage(rows[cursor].quest, rows[cursor].entry.stage)?.text ?? '';
    kit.message(message, text);
  }

  _buildDetail() {
    const kit = new KitPanel(this.menu);
    const pad = 4;
    const row = questLogRows(this.tabs.tab).find(r => r.id === this.detail);
    if (!row) { this.detail = null; this._buildList(); return; }
    const { quest, entry } = row;
    const active = entry.status === 'active';
    const stageIndex = active ? entry.stage : Math.max(0, (quest.stages?.length ?? 1) - 1);

    // The name and category over the page.
    const head = { x: PANEL.x, y: PANEL.y, width: PANEL.width, height: TAB_H };
    const hi = kit.window(head).inner;
    kit.textOn(head.x + hi.x + 6, head.y + hi.y + hi.height / 2, row.label, 'window', { size: 12 });
    kit.textOn(head.x + hi.x + hi.width - 4, head.y + hi.y + hi.height / 2, row.detail, 'windowDim', { size: 9, originX: 1 });
    if (row.tracked) kit.pips(head.x + hi.x + hi.width - 60, head.y + hi.y + hi.height / 2 - 3, 1, 0);

    const bodyY = head.y + head.height + pad;
    const bodyH = PANEL.y + PANEL.height - MESSAGE_H - pad - bodyY;
    const infoW = Math.round(PANEL.width * 0.5);
    const info = { x: PANEL.x, y: bodyY, width: infoW, height: bodyH };
    const mapR = { x: PANEL.x + infoW + pad, y: bodyY, width: PANEL.width - infoW - pad, height: bodyH };
    const { people, marks } = questMarks(quest, stageIndex, TOWN_MAPS);
    this._info(kit, info, row, stageIndex, people);
    this._map(kit, mapR, marks);

    const message = { x: PANEL.x, y: PANEL.y + PANEL.height - MESSAGE_H, width: PANEL.width, height: MESSAGE_H };
    let text = 'B: back to the log.';
    if (active) text = row.tracked ? 'A: stop showing it on the menu.  B: back.' : 'A: show it on the menu.  B: back.';
    kit.message(message, this._note ?? text);
  }

  /** The left column: what the quest asks now, its objectives, who it is between and (once done) its rewards. */
  _info(kit, r, row, stageIndex, people) {
    const { quest, entry } = row;
    const inner = kit.window(r).inner;
    const x = r.x + inner.x + 4;
    const w = inner.width - 8;
    const bottom = r.y + inner.y + inner.height;
    let y = r.y + inner.y + 2;
    const line = (str, style = 'window', size = 9, indent = 0) => {
      if (!str || y >= bottom - 6) return null;
      const t = kit.text(x + indent, y, str, style, { size, wrap: w - indent });
      y += t.displayHeight + 2;
      return t;
    };
    const heading = (str) => { y += 2; line(str, 'windowDim', 8); };

    if (entry.status === 'active') {
      line(questStage(quest, stageIndex)?.text ?? '');
      const stage = store.getters['quests/stage'](quest.id);
      if (stage?.objectives?.length) {
        heading('TO DO');
        for (const o of stage.objectives) {
          const t = line(objectiveLabel(o.obj, speciesName), o.done ? 'windowDim' : 'window', 8, 4);
          const p = progressText(o);
          if (t && p) kit.text(x + w, t.y, p, 'windowDim', { size: 8 }).setOrigin(1, 0);
        }
      }
    } else {
      line(row.failed ? 'This quest was failed.' : quest.summary ?? 'Completed.');
    }
    for (const p of people) {
      heading(p.role === 'giver' ? 'FROM' : 'TO');
      line(gen3Caps(p.name), 'window', 9, 4);
      if (p.place) line(p.place.label, 'windowDim', 8, 4);
    }
    const rewards = rewardText(quest.rewards);
    if (rewards && (entry.status === 'done' || questCategory(quest) !== 'story')) {
      heading('REWARD');
      line(rewards, 'window', 8, 4);
    }
  }

  /**
   * The right column: the Town Map of the receiver's place (else the giver's, else where you are), the giver and the
   * receiver marked, and you; or the places by name when no map has them.
   */
  _map(kit, r, marks) {
    const { scene } = this.menu;
    const inner = kit.window(r).inner;
    const legendH = 12;
    const area = { x: r.x + inner.x + 3, y: r.y + inner.y + 3, width: inner.width - 6, height: inner.height - legendH - 6 };
    const here = scene.registry?.get?.('map') ?? gameState.currentMap;
    const tm = [...marks].reverse().find(m => m.place.townMap)?.place.townMap ?? townMapFor(TOWN_MAPS, here) ?? TOWN_MAPS[0];
    if (!tm?.data) {
      kit.textOn(r.x + r.width / 2, r.y + r.height / 2, 'AREA UNKNOWN', 'windowDim', { size: 10, originX: 0.5 });
      return;
    }
    const root = kit.root;
    const { b, s, x: mx, y: my } = drawTownMap(scene, o => kit.add(o), () => kit.live && root.scene, tm, area,
      { frameColor: kit.theme.colors.hpBack ?? 0x404040, centreX: true });
    const g = kit.graphics();
    const at = (sx, sy) => [mx + (sx - b.x) * s, my + (sy - b.y) * s];
    for (const m of marks.filter(mk => mk.place.townMap === tm)) {
      const color = m.roles.length > 1 ? MARK_COLORS.both : MARK_COLORS[m.roles[0]];
      for (const q of areaMarks([m.place], b)) {
        const [qx, qy] = at(q.x, q.y);
        g.fillStyle(color, 1).fillRect(qx, qy, q.w * s, q.h * s);
        g.lineStyle(1, 0x181818, 1).strokeRect(qx - 0.5, qy - 0.5, q.w * s + 1, q.h * s + 1);
      }
    }
    // Where you are: your square (in a building, where you went in; in a cave, its marker).
    const tile = gameState.playerTile;
    const masterTileOf = (map, x, y) => { try { return scene.scene?.get?.(map)?.masterTile?.(x, y) ?? null; } catch { return null; } };
    const you = tile ? locatePlayer(tm.data, { map: here, x: tile.x, y: tile.y }, store.state.game.lastOutdoorLocation, masterTileOf) : null;
    if (you) {
      const [px, py] = at(you.x + 0.5, you.y + 0.5);
      const radius = Math.max(2.5, s * 0.45);
      g.fillStyle(MARK_COLORS.you, 1).fillCircle(px, py, radius);
      g.lineStyle(1, 0x181818, 1).strokeCircle(px, py, radius);
    }
    // The legend under the map.
    const ly = r.y + inner.y + inner.height - legendH / 2 - 1;
    let lx = r.x + inner.x + 4;
    for (const [color, label] of [[MARK_COLORS.giver, 'FROM'], [MARK_COLORS.receiver, 'TO'], [MARK_COLORS.you, 'YOU']]) {
      g.fillStyle(color, 1).lineStyle(1, 0x181818, 1);
      if (label === 'YOU') g.fillCircle(lx + 3, ly, 3).strokeCircle(lx + 3, ly, 3);
      else g.fillRect(lx, ly - 3, 6, 6).strokeRect(lx + 0.5, ly - 2.5, 5, 5);
      const t = kit.textOn(lx + 9, ly, label, 'windowDim', { size: 8 });
      lx += 9 + t.displayWidth + 8;
    }
  }

  /** ▲▼: the next quest, the tab strip between the last and the first. Nothing on a quest's page. */
  nav(delta) {
    if (this.detail) return;
    this.tabs.nav(delta);
    if (this.tabs.onTabs) this._top = 0;
    this._rebuild();
  }

  /** ◄►: the other tab (the cursor on its first quest, or on the strip when it has none). */
  tabNav(delta) {
    if (this.detail) return;
    if (this.tabs.tabNav(delta)) {
      this._top = 0;
      this._rebuild();
    }
  }

  /** A: on the strip, into the tab; on a quest, its page; on an accepted quest's page, pin or unpin it. */
  confirm() {
    if (this.detail) {
      const row = questLogRows(this.tabs.tab).find(r => r.id === this.detail);
      if (row?.entry.status !== 'active') return;
      if (row.tracked) store.commit('quests/UNTRACK', row.id);
      else if ((store.state.quests.tracked ?? []).length >= TRACKER_SIZE) {
        this._note = `Only ${TRACKER_SIZE} quests can be shown on the menu.`;
      } else store.commit('quests/TRACK', row.id);
      this._rebuild();
      return;
    }
    if (this.tabs.onTabs) {
      if (this.tabs.enter()) this._rebuild();
      return;
    }
    const row = questLogRows(this.tabs.tab)[this.tabs.cursor];
    if (!row) return;
    this.detail = row.id;
    this._rebuild();
  }

  /** B: from a quest's page back to the list. @returns {boolean} true when it went back (the log stays open) */
  back() {
    if (!this.detail) return false;
    this.detail = null;
    this._rebuild();
    return true;
  }
}

