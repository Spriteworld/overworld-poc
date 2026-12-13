import store from '../../store/index.js';
import { multiplayerClient } from '@/multiplayer/Client.js';
import { C2S, S2C } from '@/multiplayer/protocol.js';
import { gameState } from '@Data/gameState.js';
import { PARTY_METRICS } from '@spriteworld/battle';
import { KitPanel, PANEL, columnLayout, gen3Caps, mapLabel } from './kitPanel.js';

/** A row's height (logical px). */
const ROW = 18;
/** The status light's colours: off, connecting, on. */
const STATUS_LIGHT = Object.freeze({ offline: 0x909090, connecting: 0xd8a020, online: 0x38b048 });

/**
 * Builds the profile payload sent with JOIN — the auto-connect on
 * gameplay entry and the menu-driven reconnect share this helper.
 */
function _buildProfile() {
  const lead = gameState.party[0];
  return {
    name:     store.state.game.playerName,
    sprite:   store.state.game.playerSprite,
    tid:      store.state.game.trainerId,
    follower: (store.state.game.gameFlags.follower_pokemon && lead)
      ? { species: String(lead.species).padStart(3, '0') }
      : null,
  };
}

export default class OnlineScreen {
  constructor(menu) {
    this.menu    = menu;
    this._cursor = 0;
    this._code   = null;

    // Keep 'connecting' alive across rebuilds until JOINED or ERROR fires.
    this._connecting = false;

    this._unsubs = [
      multiplayerClient.on(S2C.JOINED, ({ roomId }) => {
        this._connecting = false;
        this._rebuild();
      }),
      multiplayerClient.on(S2C.ROOM_CODE, ({ code }) => {
        this._code = code;
        this._rebuild();
      }),
      multiplayerClient.on(S2C.ERROR, () => {
        this._connecting = false;
        this._rebuild();
      }),
      // Live roster updates — keep the on-screen list in sync when peers
      // come and go or change maps.
      multiplayerClient.on(S2C.PLAYER_JOINED,  () => this._rebuild()),
      multiplayerClient.on(S2C.PLAYER_LEFT,    () => this._rebuild()),
      multiplayerClient.on(S2C.PLAYER_MAP,     () => this._rebuild()),
      multiplayerClient.on(S2C.PLAYER_PROFILE, () => this._rebuild()),
    ];
  }

  show() {
    this._cursor     = 0;
    this._connecting = false;
    if (!multiplayerClient.connected) this._code = null;
    this.build();
    // Auto-join the global room on first open. Users who want a private
    // room can still Disconnect → Create private room from here.
    if (!multiplayerClient.connected && !multiplayerClient.wsOpen) {
      this._doJoinGlobal();
    }
  }

  _options() {
    if (multiplayerClient.connected) {
      return [
        { key: 'create-room', label: 'PRIVATE ROOM', help: 'Make a room of your own, with a code to give a friend.' },
        { key: 'join-global', label: 'GLOBAL ROOM',  help: 'Play in the room everyone joins.' },
        { key: 'disconnect',  label: 'DISCONNECT',   help: 'Go offline. Other players stop seeing you.' },
      ];
    }
    return [
      { key: 'join-global',  label: 'GLOBAL ROOM',  help: 'Play in the room everyone joins.' },
      { key: 'create-room',  label: 'PRIVATE ROOM', help: 'Make a room of your own, with a code to give a friend.' },
    ];
  }

  /** 'offline', 'connecting' or 'online'. */
  _status() {
    if (this._connecting) return 'connecting';
    return multiplayerClient.connected ? 'online' : 'offline';
  }

  /**
   * The screen in battle's UI kit: the connection on a card at the top left, the choices under it, the keys under
   * those, the room's players on the right and the cursor choice explained in the message box.
   */
  build() {
    const kit = new KitPanel(this.menu);
    const L = columnLayout(PANEL);
    const { pad } = PARTY_METRICS;
    const opts = this._options();
    this._cursor = Math.max(0, Math.min(this._cursor, opts.length - 1));
    const actionsH = 3 * ROW + 12; // as tall offline as on, so the card doesn't jump
    const actions = { ...L.hints, y: L.hints.y - pad - actionsH, height: actionsH };
    const card = { ...L.pager, height: actions.y - pad - L.pager.y };
    this._card(kit, card);
    kit.list(actions, opts, {
      cursor: this._cursor, rowHeight: ROW,
      draw: (o, row) => kit.textOn(row.x, row.cy, o.label, row.style, { size: 12 }),
    });
    kit.hints(L.hints, ['▲▼  CHOOSE', 'Z  OK', 'X  BACK']);
    this._buildRoster(kit, L.list);
    const status = this._status();
    kit.message(L.message, status === 'connecting' ? 'Connecting…'
      : this._code && status === 'online' ? `Give a friend the code ${this._code} to play together.`
        : opts[this._cursor].help);
  }

  /** The status light and its word, the room and a private room's code. */
  _card(kit, r) {
    const inner = kit.window(r, 'info').inner;
    const status = this._status();
    const x = r.x + inner.x + 6;
    const right = r.x + inner.x + inner.width - 6;
    const lines = [{ label: 'ROOM', value: status === 'online' ? gen3Caps(multiplayerClient.roomId ?? '…') : '—' }];
    if (this._code && status === 'online') lines.push({ label: 'CODE', value: this._code });
    const step = 18;
    const top = r.y + inner.y + (inner.height - step * (lines.length + 1)) / 2;
    const cy = top + step / 2;
    kit.graphics().fillStyle(STATUS_LIGHT[status], 1).fillCircle(x + 4, cy, 4)
      .lineStyle(1, kit.ink('infoDim'), 1).strokeCircle(x + 4, cy, 4);
    kit.textOn(x + 14, cy, status === 'connecting' ? 'CONNECTING' : status.toUpperCase(), 'info', { size: 12 });
    lines.forEach(({ label, value }, i) => {
      const ly = top + step * (i + 1.5);
      kit.textOn(x, ly, label, 'infoDim', { size: 11 });
      kit.textOn(right, ly, value, 'info', { size: 12, originX: 1 });
    });
  }

  _rebuild() {
    if (this.menu._currentScreen !== 'online') return;
    this.menu._clearSubTexts();
    this.build();
  }

  /**
   * The room's players in a window on the right: every player in the room, you first and marked (YOU), each with
   * the map they are on, so you can tell who is on your screen and who is elsewhere.
   */
  _buildRoster(kit, r) {
    const inner = kit.window(r).inner;
    const x = r.x + inner.x + 6;
    const right = r.x + inner.x + inner.width - 6;
    const headY = r.y + inner.y + 8;
    if (!multiplayerClient.connected) {
      kit.textOn(x, headY, 'PLAYERS', 'windowDim', { size: 11 });
      kit.textOn(r.x + r.width / 2, r.y + r.height / 2, 'OFFLINE', 'windowDim', { size: 12, originX: 0.5 });
      return;
    }

    const roster = [...multiplayerClient.players.values()];
    // Ensure the local player shows in the list even if the server's
    // JOINED roster excluded us (it does — server sends peers only).
    const selfId = multiplayerClient.sessionId;
    if (selfId && !roster.some(p => p.sessionId === selfId)) {
      roster.unshift({
        sessionId: selfId,
        name:      store.state.game.playerName,
        mapId:     this.menu.scene?.registry?.get?.('map') ?? null,
      });
    }
    roster.sort((a, b) => {
      if (a.sessionId === selfId) return -1;
      if (b.sessionId === selfId) return  1;
      return (a.name ?? '').localeCompare(b.name ?? '');
    });

    kit.textOn(x, headY, `PLAYERS  ${roster.length}`, 'windowDim', { size: 11 });
    const rowsTop = headY + 10;
    const maxRows = Math.floor((r.y + inner.y + inner.height - rowsTop) / ROW);
    const shown = roster.length > maxRows ? roster.slice(0, maxRows - 1) : roster;
    shown.forEach((p, i) => {
      const cy = rowsTop + ROW * (i + 0.5);
      const isYou = p.sessionId === selfId;
      kit.textOn(x, cy, gen3Caps(p.name ?? 'Trainer') + (isYou ? '  (YOU)' : ''), 'window', { size: 12 });
      kit.textOn(right, cy, this._prettyMap(p.mapId), 'windowDim', { size: 10, originX: 1 });
    });
    if (shown.length < roster.length) {
      kit.textOn(x, rowsTop + ROW * (shown.length + 0.5), `+${roster.length - shown.length} MORE`, 'windowDim', { size: 11 });
    }
  }

  _prettyMap(key) {
    return mapLabel(key);
  }

  nav(delta) {
    const len    = this._options().length;
    this._cursor = (this._cursor + delta + len) % len;
    this.menu._clearSubTexts();
    this.build();
  }

  confirm() {
    const { key } = this._options()[this._cursor];
    if (key === 'join-global')  this._doJoinGlobal();
    if (key === 'create-room')  this._doCreateRoom();
    if (key === 'disconnect')   this._doDisconnect();
  }

  async _doJoinGlobal() {
    this._connecting = true;
    this._cursor     = 0;
    this._rebuild();
    try {
      await multiplayerClient.autoJoin(_buildProfile());
    } catch {
      this._connecting = false;
      this._rebuild();
    }
  }

  async _doCreateRoom() {
    this._connecting = true;
    this._code       = null;
    this._cursor     = 0;
    this._rebuild();
    try {
      await multiplayerClient.autoJoin(_buildProfile(), { joinGlobal: false });
      multiplayerClient.send(C2S.CREATE_ROOM);
    } catch {
      this._connecting = false;
      this._rebuild();
    }
  }

  _doDisconnect() {
    multiplayerClient.close();
    this._connecting = false;
    this._code       = null;
    this._cursor     = 0;
    this._rebuild();
  }

  destroy() {
    this._unsubs.forEach(unsub => unsub?.());
    this._unsubs = [];
  }
}
