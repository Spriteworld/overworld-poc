// Excludes visually-ambiguous chars: 0, O, 1, I, L
const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const GLOBAL_CAP  = 64;
const PRIVATE_CAP = 16;

function mintCode(existingCodes) {
  let code;
  do {
    code = Array.from({ length: 6 }, () =>
      CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
    ).join('');
  } while (existingCodes.has(code));
  return code;
}

export class RoomRegistry {
  constructor() {
    // roomId -> { type: 'global'|'private', createdAt, cap, members: Set<sessionId>, mapIndex: Map<mapId, Set<sessionId>> }
    this.rooms = new Map();
    this._createRoom('GLOBAL', 'global', GLOBAL_CAP);
  }

  _createRoom(id, type, cap) {
    this.rooms.set(id, { type, cap, createdAt: Date.now(), members: new Set(), mapIndex: new Map() });
  }

  // Returns the least-full global room with space, creating overflow variants as needed
  getGlobalRoom() {
    for (let i = 0; ; i++) {
      const id = i === 0 ? 'GLOBAL' : `GLOBAL-${i + 1}`;
      if (!this.rooms.has(id)) this._createRoom(id, 'global', GLOBAL_CAP);
      const room = this.rooms.get(id);
      if (room.members.size < room.cap) return id;
    }
  }

  createPrivate() {
    const code = mintCode(this.rooms);
    this._createRoom(code, 'private', PRIVATE_CAP);
    return code;
  }

  hasRoom(roomId) {
    return this.rooms.has(roomId);
  }

  isFull(roomId) {
    const room = this.rooms.get(roomId);
    return !room || room.members.size >= room.cap;
  }

  join(sessionId, roomId, mapId) {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    room.members.add(sessionId);
    if (mapId) this._addToMap(room, sessionId, mapId);
    return true;
  }

  leave(sessionId, roomId, mapId) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.members.delete(sessionId);
    if (mapId) this._removeFromMap(room, sessionId, mapId);
    if (room.type === 'private' && room.members.size === 0) {
      this.rooms.delete(roomId);
    }
  }

  // Call on warp: moves the session from oldMapId to newMapId within its room
  updateMap(sessionId, roomId, oldMapId, newMapId) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    if (oldMapId) this._removeFromMap(room, sessionId, oldMapId);
    if (newMapId) this._addToMap(room, sessionId, newMapId);
  }

  // Sessions in same room + same map, excluding self. Used for move/joined/left broadcasts.
  getMapPeers(sessionId, roomId, mapId) {
    if (!roomId || !mapId) return [];
    const room = this.rooms.get(roomId);
    if (!room) return [];
    const set = room.mapIndex.get(mapId);
    if (!set) return [];
    return [...set].filter(id => id !== sessionId);
  }

  // All sessions in same room, excluding self. Used for chat.
  getRoomPeers(sessionId, roomId) {
    if (!roomId) return [];
    const room = this.rooms.get(roomId);
    if (!room) return [];
    return [...room.members].filter(id => id !== sessionId);
  }

  getRoom(roomId) {
    return this.rooms.get(roomId) ?? null;
  }

  _addToMap(room, sessionId, mapId) {
    if (!room.mapIndex.has(mapId)) room.mapIndex.set(mapId, new Set());
    room.mapIndex.get(mapId).add(sessionId);
  }

  _removeFromMap(room, sessionId, mapId) {
    const set = room.mapIndex.get(mapId);
    if (!set) return;
    set.delete(sessionId);
    if (set.size === 0) room.mapIndex.delete(mapId);
  }
}
