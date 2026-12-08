import { WebSocketServer } from 'ws';
import { randomUUID } from 'crypto';
import { RoomRegistry } from './rooms.js';
import { C2S, S2C } from './protocol.js';

// Bind address and port come from .env.local via --env-file-if-exists in
// the npm script. Browsers don't connect to this port directly: the client
// opens /ws/ on the page's origin, and nginx (production) or the Vite dev
// server (vite.config.js server.proxy) passes it through to here.
//   VITE_MULTIPLAYER_HOST — interface to bind (default 0.0.0.0; .env.local
//                           uses 127.0.0.1, since only the proxy connects)
//   VITE_MULTIPLAYER_PORT — port to bind (default 2567)
// Also honour plain HOST/PORT for production env-var injection and the
// legacy `PORT` usage.
const HOST = process.env.VITE_MULTIPLAYER_HOST ?? process.env.HOST ?? '0.0.0.0';
const PORT = parseInt(
  process.env.VITE_MULTIPLAYER_PORT ?? process.env.PORT ?? '2567',
  10,
);

const SESSION_TIMEOUT  = 30_000;  // ms before silent session is culled
const MOVE_RATE_LIMIT  = 10;      // max move messages per second per client
const MOVE_RATE_WINDOW = 1_000;

// Periodic "who is where" snapshot in ms. Set `MULTIPLAYER_DEBUG=0` (or
// anything falsy) to silence all the per-event debug logs and the
// snapshot; the startup listen log still fires.
const DEBUG    = (process.env.MULTIPLAYER_DEBUG ?? '1') !== '0';
const SNAPSHOT_INTERVAL = 30_000;

/** Short-form session identifier for debug output. Name if set, else id prefix. */
function label(session) {
  if (!session) return '?';
  return session.name ? `${session.name}(${session.id.slice(0, 6)})` : session.id.slice(0, 8);
}

function dlog(tag, ...args) {
  if (!DEBUG) return;
  const stamp = new Date().toISOString().slice(11, 19); // HH:MM:SS
  console.log(`[${stamp}] [${tag}]`, ...args);
}

function snapshotRooms() {
  const out = [];
  for (const [roomId, room] of registry.rooms) {
    if (room.members.size === 0) continue;
    const names = [...room.members]
      .map(id => sessions.get(id))
      .filter(Boolean)
      .map(s => `${label(s)}@${s.mapId ?? '—'}`)
      .join(', ');
    out.push(`${roomId}[${room.members.size}]: ${names}`);
  }
  return out.length ? out.join(' | ') : '(empty)';
}

const wss      = new WebSocketServer({ host: HOST, port: PORT });
const registry = new RoomRegistry();
const sessions = new Map(); // sessionId -> session object

// ─── Helpers ────────────────────────────────────────────────────────────────

function send(ws, type, payload = {}) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type, ...payload }));
}

function broadcast(sessionIds, type, payload) {
  for (const id of sessionIds) {
    const s = sessions.get(id);
    if (s) send(s.ws, type, payload);
  }
}

function publicView(s) {
  return {
    sessionId: s.id,
    name:      s.name,
    sprite:    s.sprite,
    tid:       s.tid ?? null,
    mapId:     s.mapId,
    spawn:     s.spawn,
    facing:    s.facing ?? 'down',
    follower:  s.follower ?? null,
  };
}

function roomPlayers(roomId) {
  const room = registry.getRoom(roomId);
  if (!room) return [];
  return [...room.members].map(id => sessions.get(id)).filter(Boolean).map(publicView);
}

// ─── Message handlers ────────────────────────────────────────────────────────

function onJoin(session, { name, sprite, tid, follower, version }) {
  session.name     = name     ?? 'Trainer';
  session.sprite   = sprite   ?? 'red';
  session.tid      = (Number.isFinite(tid) ? (tid | 0) & 0xffff : null);
  session.follower = follower ?? null; // { species } or null
  session.version  = version  ?? null;
  dlog('join', `${label(session)} tid=${session.tid ?? '—'} sprite=${session.sprite} follower=${session.follower?.species ?? '—'}`);
  // Room join is explicit — player stays offline until they pick a room.
}

function onMap(session, { mapId, spawn, facing }) {
  if (facing) session.facing = facing;

  if (!session.roomId) {
    session.mapId = mapId;
    session.spawn = spawn;
    dlog('map', `${label(session)} set map=${mapId} (no room)`);
    return;
  }

  const oldMapId = session.mapId;
  session.mapId  = mapId;
  session.spawn  = spawn;
  registry.updateMap(session.id, session.roomId, oldMapId, mapId);
  dlog('map', `${label(session)} ${oldMapId ?? '—'} → ${mapId} in ${session.roomId}`);

  // Single room-scoped notification. Existing members react per the client
  // rules: roster list always updates; same-map peers spawn/despawn based
  // on the new mapId comparison. PLAYER_LEFT is reserved for leaving the
  // room entirely now.
  broadcast(
    registry.getRoomPeers(session.id, session.roomId),
    S2C.PLAYER_MAP,
    { sessionId: session.id, mapId, spawn, facing: session.facing ?? 'down' },
  );

  // Reply to the mover with a fresh snapshot of every peer currently on
  // their destination map. The roster the client kept while on the old map
  // is stale — server stored each peer's live spawn on every MOVE, but
  // MOVEs are only broadcast to same-map peers so the mover didn't hear
  // them. Re-using PLAYER_MAP here piggybacks on the existing client
  // roster-merge path without adding a new S2C type.
  for (const peerId of registry.getMapPeers(session.id, session.roomId, mapId)) {
    const peer = sessions.get(peerId);
    if (!peer) continue;
    send(session.ws, S2C.PLAYER_MAP, {
      sessionId: peer.id,
      mapId:     peer.mapId,
      spawn:     peer.spawn,
      facing:    peer.facing ?? 'down',
    });
  }
}

function onMove(session, payload) {
  const now = Date.now();
  if (now - session.moveRateReset > MOVE_RATE_WINDOW) {
    session.moveCount     = 0;
    session.moveRateReset = now;
  }
  if (++session.moveCount > MOVE_RATE_LIMIT) return; // silently drop

  if (!session.roomId || !session.mapId) return;

  // Keep `session.spawn` pointing at the peer's current tile so the next
  // client to join the map sees them at the right position via publicView.
  if (typeof payload.x === 'number' && typeof payload.y === 'number') {
    session.spawn = { x: payload.x, y: payload.y };
  }
  if (payload.dir) session.facing = payload.dir;

  broadcast(
    registry.getMapPeers(session.id, session.roomId, session.mapId),
    S2C.PLAYER_MOVE,
    { sessionId: session.id, ...payload }
  );
}

function doJoinRoom(session, roomId) {
  const oldRoomId = session.roomId;
  const oldMapId  = session.mapId;

  if (oldRoomId) {
    // PLAYER_LEFT is now room-scoped — existing members lose this player
    // entirely from their roster regardless of which map they're on.
    const oldRoomPeers = registry.getRoomPeers(session.id, oldRoomId);
    registry.leave(session.id, oldRoomId, oldMapId);
    broadcast(oldRoomPeers, S2C.PLAYER_LEFT, { sessionId: session.id });
  }

  session.roomId = roomId;
  registry.join(session.id, roomId, session.mapId);

  send(session.ws, S2C.JOINED, { sessionId: session.id, roomId, players: roomPlayers(roomId) });

  // Tell every existing room member about the new joiner — not just peers
  // on the same map, because the joiner usually hasn't sent MAP yet. The
  // payload carries mapId (possibly null), which the client uses to decide
  // whether to spawn a visible sprite or just list them in the roster.
  broadcast(
    registry.getRoomPeers(session.id, roomId),
    S2C.PLAYER_JOINED,
    { player: publicView(session) }
  );

  const occupancy = registry.getRoom(roomId)?.members.size ?? 0;
  dlog('room-join', `${label(session)} → ${roomId} (${occupancy} member${occupancy === 1 ? '' : 's'})`);
}

function onCreateRoom(session) {
  const code = registry.createPrivate();
  doJoinRoom(session, code);
  send(session.ws, S2C.ROOM_CODE, { code });
}

function onJoinGlobal(session) {
  doJoinRoom(session, registry.getGlobalRoom());
}

function onJoinRoom(session, { code }) {
  const roomId = (code ?? '').toUpperCase();
  if (!registry.hasRoom(roomId)) {
    send(session.ws, S2C.ERROR, { code: 'no-such-room', message: 'Room not found.' });
    return;
  }
  if (registry.isFull(roomId)) {
    send(session.ws, S2C.ERROR, { code: 'room-full', message: 'Room is full.' });
    return;
  }
  doJoinRoom(session, roomId);
}

/**
 * Patch the session's mutable profile fields (any subset) and mirror the
 * change out to every room member via PLAYER_PROFILE so their rosters and
 * on-screen labels refresh. Fields absent from the payload are left alone.
 */
function onProfile(session, { name, sprite, follower, tid }) {
  const patch = {};
  if (typeof name === 'string' && name.trim()) {
    session.name = name.trim().slice(0, 20);
    patch.name = session.name;
  }
  if (typeof sprite === 'string') {
    session.sprite = sprite;
    patch.sprite = session.sprite;
  }
  if (follower !== undefined) {
    session.follower = follower ?? null;
    patch.follower = session.follower;
  }
  if (Number.isFinite(tid)) {
    session.tid = (tid | 0) & 0xffff;
    patch.tid = session.tid;
  }
  if (!Object.keys(patch).length) return;
  dlog('profile', `${label(session)} patched ${Object.keys(patch).join(', ')}`);

  if (!session.roomId) return;
  broadcast(
    registry.getRoomPeers(session.id, session.roomId),
    S2C.PLAYER_PROFILE,
    { sessionId: session.id, ...patch },
  );
}

function onLeaveRoom(session) {
  if (!session.roomId) return;
  const { roomId, mapId, id } = session;
  // Room-scoped — PLAYER_LEFT means "gone from the room", not just our map.
  const roomPeers = registry.getRoomPeers(id, roomId);
  registry.leave(id, roomId, mapId);
  session.roomId = null;
  broadcast(roomPeers, S2C.PLAYER_LEFT, { sessionId: id });
  const occupancy = registry.getRoom(roomId)?.members.size ?? 0;
  dlog('room-leave', `${label(session)} ← ${roomId} (${occupancy} remaining)`);
}

// Point-to-point relay: trade and battle messages are forwarded unchanged,
// with the sender's sessionId appended as `from`.
function relay(session, type, payload) {
  const target = sessions.get(payload.to);
  if (target) send(target.ws, type, { from: session.id, ...payload });
}

// ─── Connection lifecycle ────────────────────────────────────────────────────

const P2P_TYPES = new Set([
  C2S.INTERACT_TARGET,
  C2S.TRADE_REQUEST, C2S.TRADE_OFFER, C2S.TRADE_CONFIRM, C2S.TRADE_CANCEL,
  C2S.BATTLE_REQUEST, C2S.BATTLE_READY, C2S.BATTLE_ACTION,
]);

wss.on('connection', (ws, req) => {
  const session = {
    id:            randomUUID(),
    ws,
    name:          null,
    sprite:        null,
    tid:           null,
    follower:      null,
    version:       null,
    roomId:        null,
    mapId:         null,
    spawn:         null,
    facing:        'down',
    lastSeen:      Date.now(),
    moveCount:     0,
    moveRateReset: Date.now(),
  };
  sessions.set(session.id, session);
  dlog('connect', `${label(session)} from ${req?.socket?.remoteAddress ?? '?'} (${sessions.size} open)`);

  ws.on('message', (raw) => {
    session.lastSeen = Date.now();
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    const { type, ...payload } = msg;

    if (P2P_TYPES.has(type)) { relay(session, type, payload); return; }

    switch (type) {
      case C2S.JOIN:        onJoin(session, payload);       break;
      case C2S.MAP:         onMap(session, payload);        break;
      case C2S.MOVE:        onMove(session, payload);       break;
      case C2S.PROFILE:     onProfile(session, payload);    break;
      case C2S.CREATE_ROOM: onCreateRoom(session);          break;
      case C2S.JOIN_GLOBAL: onJoinGlobal(session);          break;
      case C2S.JOIN_ROOM:   onJoinRoom(session, payload);   break;
      case C2S.LEAVE_ROOM:  onLeaveRoom(session);           break;
      case C2S.PING:        send(ws, S2C.PONG);             break;
      case C2S.CHAT:
        if (session.roomId) {
          broadcast(
            registry.getRoomPeers(session.id, session.roomId),
            S2C.CHAT,
            { from: session.id, name: session.name, text: payload.text }
          );
        }
        break;
    }
  });

  ws.on('close', () => {
    onLeaveRoom(session);
    sessions.delete(session.id);
    dlog('disconnect', `${label(session)} (${sessions.size} open)`);
  });
  ws.on('error', ()  => ws.terminate());
});

// ─── Timeout sweep ───────────────────────────────────────────────────────────

setInterval(() => {
  const cutoff = Date.now() - SESSION_TIMEOUT;
  for (const [, session] of sessions) {
    if (session.lastSeen < cutoff) {
      dlog('timeout', `${label(session)} silent for ${SESSION_TIMEOUT}ms, culling`);
      onLeaveRoom(session);
      sessions.delete(session.id);
      session.ws.terminate();
    }
  }
}, 10_000);

// Periodic room snapshot so you can watch the room state evolve in the
// terminal without correlating a blizzard of event logs by hand.
if (DEBUG) {
  setInterval(() => {
    dlog('rooms', snapshotRooms());
  }, SNAPSHOT_INTERVAL);
}

console.log(`Spriteworld relay listening on ${HOST}:${PORT} (debug ${DEBUG ? 'on' : 'off'})`);
