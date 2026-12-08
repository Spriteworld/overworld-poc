// Imported by relative path: jest.config maps `@/multiplayer/*` to an empty mock.
import { C2S, S2C } from './protocol.js';
import * as serverProtocol from '../../server/protocol.js';

const KEBAB = /^[a-z]+(-[a-z]+)*$/;

// ─── Shape ────────────────────────────────────────────────────────────────────

describe.each([
  ['C2S (client → server)', C2S],
  ['S2C (server → client)', S2C],
])('%s message types', (_name, table) => {
  test('every type is a lowercase kebab-case string', () => {
    for (const value of Object.values(table)) expect(value).toMatch(KEBAB);
  });

  test('no two keys share a type', () => {
    const values = Object.values(table);
    expect(new Set(values).size).toBe(values.length);
  });

  test('each key is the type in SCREAMING_SNAKE_CASE', () => {
    for (const [key, value] of Object.entries(table)) {
      expect(key).toBe(value.toUpperCase().replace(/-/g, '_'));
    }
  });
});

describe('protocol contents', () => {
  test('the client can join, move, change map, chat and ping', () => {
    expect(C2S).toMatchObject({ JOIN: 'join', MAP: 'map', MOVE: 'move', CHAT: 'chat', PING: 'ping' });
    expect(S2C).toMatchObject({ JOINED: 'joined', PONG: 'pong', CHAT: 'chat', ERROR: 'error' });
  });

  test('rooms: create / join / leave, answered with a room code', () => {
    expect(C2S).toMatchObject({
      CREATE_ROOM: 'create-room', JOIN_GLOBAL: 'join-global', JOIN_ROOM: 'join-room', LEAVE_ROOM: 'leave-room',
    });
    expect(S2C.ROOM_CODE).toBe('room-code');
  });

  test('live profile patches go up as PROFILE and come back as PLAYER_PROFILE', () => {
    expect(C2S.PROFILE).toBe('profile');
    expect(S2C.PLAYER_PROFILE).toBe('player-profile');
  });
});

// ─── Agreement with the server's copy ─────────────────────────────────────────

describe('client and server protocol tables', () => {
  test('every type the server defines has the same value on the client', () => {
    for (const dir of ['C2S', 'S2C']) {
      for (const [key, value] of Object.entries(serverProtocol[dir])) {
        expect([dir, key, { C2S, S2C }[dir][key]]).toEqual([dir, key, value]);
      }
    }
  });

  test('the server copy defines exactly the client\'s types', () => {
    for (const dir of ['C2S', 'S2C']) {
      expect(Object.keys(serverProtocol[dir]).sort()).toEqual(Object.keys({ C2S, S2C }[dir]).sort());
    }
  });
});
