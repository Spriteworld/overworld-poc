# Multiplayer via WebSockets — Design Theory

Status: **theory / brainstorm**, not implemented. Exploring shape before committing.

> **Status (2026-12-07):** partly implemented — this page is the original plan. Built: the relay server
> (`server/index.js`, `server/rooms.js`, `server/protocol.js`), the client (`src/multiplayer/Client.js`,
> `protocol.js`, `RemotePlayer.js`, `RoomSync.js`; `roomsync` is one of the 22 map plugins, see
> [Architecture.md](../Architecture.md)) and the pause-menu ONLINE screen (`src/objects/menus/OnlineScreen.js`).
> Other players' movement is shown. Not built: the trade, battle and chat flows (§6–8). Their message types are in
> `protocol.js`, but there is no `TradeController` / `BattleController` and no interact menu on a remote player.
> Battles now run on battle-pr (`../battle-pr`), so a link battle would be built there.
>
> The server (its own package, run with bun) keeps a copy of the message types in `server/protocol.js`.
> It must list exactly the client's types in `src/multiplayer/protocol.js`; `src/multiplayer/protocol.test.js`
> fails when they drift (the server once lacked `profile` / `player-profile`, which dropped live profile changes).

Goal: let players share a world visually — walk around the same map, see each other move, and interact to trade or battle. Saves stay **local and private** per player; the server is a thin relay, not a world database.

Players opt in via an **Online** entry in the pause menu. Three join options are offered: generate a new private room (server mints a shareable code), join the always-on **Global** room, or join a **Private** room by typing a code that a friend shared.

---

## 1. Scope

**In scope for v1**
- Connect to a lightweight WebSocket server.
- Join a "room" = one specific map (e.g. `Route1`).
- See other players walking around, matching their facing direction, sprite, and state (walk/bike/run).
- Press Z on a remote player → menu offering `TRADE | BATTLE | CHAT | CANCEL`.
- Trade a Pokémon with another player (both parties consent, both local saves update).
- Battle another player (turn-based, relayed through the server).

**Non-goals for v1**
- No persistent world state — no shared NPCs, no shared item drops, no shared progression.
- No authoritative-server cheat-prevention. Saves are client-side, clients are trusted. Call this out loudly; we can revisit if it matters.
- No matchmaking, no guilds, no friend list beyond a room roster.
- No voice / video chat.

---

## 2. Architecture at a glance

```
┌─────────────┐     WebSocket (JSON messages)     ┌──────────────────┐
│  Browser A  │ ◄──────────────────────────────► │                  │
│  (Phaser +  │                                  │   Node.js +      │
│  local save)│ ◄──────────────────────────────► │   `ws` library   │
└─────────────┘                                  │                  │
                                                 │  room registry   │
┌─────────────┐                                  │  player sessions │
│  Browser B  │ ◄──────────────────────────────► │  relay only      │
└─────────────┘                                  └──────────────────┘
```

- **Client**: one new subsystem under `src/multiplayer/` plus a new scene plugin that hooks into `GameMap`.
- **Server**: a separate small Node package at `server/` (new top-level dir). Keeps no game state between reconnects — just session + room membership + message routing.

---

## 3. Server

### Minimum responsibilities

1. Accept WebSocket connections, assign each a `sessionId`.
2. Track `session → { playerId, room, lastSeen, sprite, name }`.
3. Track `room → Set<sessionId>`.
4. Route messages: broadcast a player's moves to everyone in the same room; route point-to-point messages (trade/battle request) to the addressed session.
5. Time out silent sessions (`lastSeen` > 30s) and broadcast `PLAYER_LEFT`.

### What the server does NOT do

- It does not know what Pokémon anyone owns.
- It does not validate save state.
- It does not run battle logic — battles are peer-to-peer relayed through the server.
- It does not gate maps / progression.

### Stack

- Node 20+, `ws` package, ~200 lines total.
- Single process, single room registry in memory. No DB for v1.

---

## 4. Message protocol

Plain JSON, one message per frame, each with a `type` discriminator.

### Client → Server

| Type | Payload | Purpose |
|------|---------|---------|
| `join` | `{ name, sprite, version }` | Initial handshake after connect |
| `map` | `{ mapId, spawn: {x, y, dir} }` | On entering a new map (room) |
| `move` | `{ x, y, dir, state }` | One per grid step; `state` ∈ walk/run/bike/surf/jump |
| `interact-target` | `{ targetId }` | "I pressed Z on this player" (local hint for UI) |
| `trade-request` | `{ to }` | Offer a trade |
| `trade-offer` | `{ to, pokemon }` | Pokémon snapshot both players see |
| `trade-confirm` | `{ to }` | Commit the swap |
| `trade-cancel` | `{ to }` | Back out |
| `battle-request` | `{ to }` | Challenge |
| `battle-ready` | `{ to, seed, team }` | After both accept, agree on RNG seed and reveal teams |
| `battle-action` | `{ to, turn, action }` | One per turn (attack / switch / item / run) |
| `chat` | `{ text }` | Room-wide chat |
| `ping` | `{}` | Keepalive |

### Server → Client

| Type | Payload | Purpose |
|------|---------|---------|
| `joined` | `{ sessionId, roomId, players: [...] }` | Ack + initial roster |
| `player-joined` | `{ player }` | Someone entered the room |
| `player-left` | `{ sessionId }` | |
| `player-move` | `{ sessionId, x, y, dir, state }` | Relayed move |
| `player-map` | `{ sessionId, mapId }` | Remote player changed maps |
| `trade-*` / `battle-*` / `chat` | (relayed) | Forwarded from the sender |
| `pong` | `{}` | |

Rate limiting: `move` is capped at ~10/sec per client (matches grid-step cadence at max run speed).

---

## 5. Client subsystem

### File layout

```
src/multiplayer/
  Client.js           // WebSocket wrapper: connect, reconnect, ping, send/receive
  protocol.js         // Message type constants + tiny validators
  RemotePlayer.js     // Phaser sprite + GridEngine character for a remote player
  RoomSync.js         // Scene plugin: joins/leaves rooms, spawns/despawns remotes, relays local moves
  TradeController.js  // Drives the trade flow end-to-end
  BattleController.js // Drives a PvP battle (see §8)
```

### `Client.js`

Singleton, lives at `src/multiplayer/Client.js`. Owns the raw WebSocket. Exposes:

```js
client.connect(url)       // resolves on `joined`
client.send(type, payload)
client.on(type, handler)  // pub/sub, one handler per type
client.sessionId, client.roomId
```

Handles reconnect with exponential back-off. Buffers outbound messages while disconnected.

### `RoomSync.js` — scene plugin

New interactable-style plugin added to `GameMap.initPlugins()` alongside `npc`, `trainer`, etc. Responsibilities per scene:

- On `scene.create()`: send `map { mapId, spawn }`, subscribe to `player-joined` / `player-left` / `player-move` / `player-map`.
- On local player movement: hook `scene.gridEngine.positionChangeFinished()` and send a `move` message. (Same subscription pattern used by the existing `walk_to_char` command in `src/scriptrunner/commands/movement.js:105`.)
- On remote `player-joined`: create a `RemotePlayer`, call `scene.gridEngine.addCharacter(remote.characterDef())`, add to `scene.characters`.
- On remote `player-move`: `scene.gridEngine.moveTo(remote.id, {x, y})` with a short tween; update facing.
- On remote `player-left` or `player-map` (to a different map): remove remote, tear down sprite (mirror `src/scriptrunner/commands/spawn.js:40` remove_npc flow, including the `removeInteraction` call added earlier).
- On warp out: send `map` with new map id; server rebalances rooms.

### `RemotePlayer.js`

Extends `Character` (same chain as `NPC` / `Player`). Config:

```js
{
  id: 'remote_' + sessionId,
  type: 'remote-player',
  texture: sprite,              // e.g. 'red', 'leaf'
  collides: { enabled: true },  // so local player can press Z against them
  'seen-character': '',
  'seen-radius': 0,
  move: false,
}
```

Interpolation: on `player-move`, move the sprite at the normal walk/run/bike speed via `moveTo(dest)` with `pathBlockedStrategy: 'WAIT'`. If the remote is already mid-move when a new `move` arrives, queue the next step.

---

## 6. Interact → menu

Remote players register in the existing interactions registry (`src/objects/GameMap.js:270` `interactTile`) with `type: 'remote-player'`. The player's interact detection (`src/objects/characters/Player.js:220` block that uses `gridEngine.getPosition` for moving targets) already handles moving NPCs — remote players slot in the same way.

In `OverworldUI` (near the existing `interact-with-obj` handlers), add a case for `type === 'remote-player'`: open a choice menu (same `ChoicePrompt` used by yes/no under the hood) with options:

| Option | Action |
|--------|--------|
| TRADE  | `client.send('trade-request', { to: remote.sessionId })` |
| BATTLE | `client.send('battle-request', { to: remote.sessionId })` |
| CHAT   | Open a small text-input (future polish; v1 can skip) |
| CANCEL | close |

---

## 7. Trade flow

1. Player A presses Z on Player B, picks `TRADE` → `trade-request { to: B }`.
2. Server forwards. B's client shows a textbox: `"{PlayerA} wants to trade! Y/N"`.
3. On `yes`: both clients open a Trade scene (new scene, modelled on `MonDetail.js` selection UI).
4. Each player selects one Pokémon → `trade-offer { to, pokemon }` with a full snapshot (species, level, nature, ivs, evs, moves, held item, pid).
5. Both clients render both offered mons. Either side can cancel with `trade-cancel`.
6. Both confirm → `trade-confirm`. On receiving the other side's confirm:
   - Local save: remove the offered mon, insert the received mon via a new `party/TRADE` mutation.
   - Play the classic trade animation (future polish).
7. Trade scene closes.

**Anti-dupe rule:** the client removes its offered mon only after the peer's `trade-confirm` arrives AND the server acknowledges. If the peer disconnects mid-trade, the transaction aborts and nothing is committed.

**Integrity:** since the server can't see the save, a malicious client could send fake Pokémon data. v1 accepts this. A future hardening pass could route trades through a server that re-derives stats from species/level/ivs/evs.

---

## 8. Battle flow

Harder than trading because battles are long and stateful. Two viable approaches:

### Option A — authoritative host (recommended)

The challenger's client becomes the "battle host." Host runs the `@spriteworld/battle` scene locally against a composite config where:
- `player.team` = host's real party.
- `enemy.team` = peer's party (received over the wire).
- `enemy.isTrainer = true` (reuses the trainer-battle code path).

Peer client runs the same battle scene in *mirror mode*: its team is on the "player" side, its opponent is the host's team, but turn decisions for the peer are local and sent to the host as `battle-action` messages. Host is the single source of truth for damage rolls, crits, status application. Host replies with the resolved state each turn; peer renders.

Pros: no desync because only one RNG runs.
Cons: the battle package needs a small shim to accept remote input instead of the local input manager for one side.

### Option B — deterministic dual-run

Both clients run the battle independently with a shared RNG seed exchanged in `battle-ready`. Each turn both send `battle-action`; both resolve locally. A periodic state hash is exchanged; if they diverge, abort with a "desync" message.

Pros: no privileged host.
Cons: any non-determinism (e.g. floating-point differences) breaks it. More paranoid; simpler to write but more fragile.

**Recommendation:** Option A. The existing `@spriteworld/battle` package already models trainer battles with an AI opponent; swapping the AI for a remote-input adapter is a clean extension.

### Battle result handling

- Winner sees normal XP / prize-money flow (prize money could be halved vs. NPC trainers, or zero — design choice).
- Loser: no white-out warp (don't send them to a heal point they didn't choose). Restore party, return to map. This differs from NPC loss — see `src/scenes/misc/OverworldUI.js:245` returnToMap for the current flow.

---

## 9. State sync rules

Keep the sync surface as small as possible.

**Always synced**
- Position (`x, y`) on each grid step.
- Facing direction.
- Movement state (walk / run / bike / surf / spin / jump).
- Sprite key (for the occasional "use a different character sprite" case; sent on `join` and on `map`).

**Not synced**
- Party, bag, money, pokedex, flags, map vars — these stay local.
- NPCs, trainers, encounter rolls, script state — each client runs scripts against its own save independently.
- Textbox content — if a local script opens a textbox, remote players see you standing still but don't see the text.

**Implication:** two players in the same map can independently trigger the same trainer; each runs their own battle against that trainer. NPC positions can even drift between clients — that's acceptable for a "shared ambient world" vibe.

---

## 10. Room model (two-tier)

The join semantics the user asked for don't fit a naive "one room per map" design. Instead there are **two nested layers**:

- **Room** — social grouping. A player joins exactly one room at a time. Rooms are what the server tracks membership for.
- **Map instance** — within a room, players are additionally colocated by the current map. Movement is only broadcast to players in the same room **and** the same map.

### Room types

| Type | Code | Lifetime | Cap |
|------|------|----------|-----|
| Global | `GLOBAL` (well-known constant) | Permanent | Soft cap e.g. 64; overflow rolls into `GLOBAL-2`, etc. |
| Private | 6-char server-minted code (e.g. `7HJ2KQ`) | Destroyed when last player leaves | ~16 |
| Solo (disconnected) | `null` | While offline | 1 |

Codes are short, uppercase alphanumeric, excluding visually-ambiguous chars (`0`, `O`, `1`, `I`, `L`). Server enforces uniqueness at mint time.

### Server-side data

```
rooms: Map<roomId, {
  type: 'global' | 'private',
  createdAt,
  members: Set<sessionId>,
  mapIndex: Map<mapId, Set<sessionId>>,   // for fast per-map broadcast
}>
```

### Routing rule

For any `move` / `player-joined` / `player-left` broadcast, the server addresses only the intersection: **same room AND same map**. Chat is room-wide (no map filter) so you can talk to friends ahead of you on another route.

### Transitions

| Event | Server action |
|-------|---------------|
| `create-room` | Mint code, create private room, move session into it |
| `join-room { code }` | Validate code exists, move session into it, broadcast `player-joined` to anyone on the session's current map |
| `join-global` | Move session into `GLOBAL` (or overflow variant) |
| `leave-room` | Return session to `null` (solo); broadcast `player-left` to former roommates on the same map |
| `map { mapId }` (local warp) | Update `mapIndex`, broadcast `player-left` to old map cohort and `player-joined` to new map cohort in the same room |
| Disconnect | Same as `leave-room` |

Client cleans up remote sprites when the scene changes (same as current scene teardown — `destroy()` on plugins).

---

## 11. Online menu (entry point)

Adds one new entry to the pause menu and a new screen class.

### Menu wiring

| Where | Change |
|-------|--------|
| `src/objects/PauseMenu.js:20` | Add `'online'` to `MENU_KEYS` (between `option` and `save` works well) |
| Same file, constructor | Instantiate `this.onlineScreen = new OnlineScreen(this)` alongside `pokedexScreen` / `bagScreen` |
| `_transitionTo` switch (~`:178`) | `case 'online': this.onlineScreen.rebuild(); break;` |
| Up/down/select handlers | Mirror the existing pattern used by `bag` / `pokedex` sub-screens |

Gate the entry behind a `has_multiplayer` flag (or a simple build-time constant) so it's invisible until the feature ships.

### `OnlineScreen` layout

```
┌─────────────── ONLINE ──────────────────┐
│                                          │
│  Status:   Offline                       │
│  Room:     —                             │
│                                          │
│  ► Create a private room                 │
│    Join the global room                  │
│    Join a private room…                  │
│    Disconnect                            │
│                                          │
│  B: Back                                 │
└──────────────────────────────────────────┘
```

File at `src/objects/menus/OnlineScreen.js`, structural clone of `PokedexScreen.js` / `BagScreen.js`. Registers display objects via `this.reg(obj)`, exposes `rebuild()` / `nav(dir)` / `select()`.

Header shows live status: `Offline` / `Connecting…` / `Online — {roomId}`. Re-renders on any `client.on('joined' | 'player-left' | …)` event.

### Connect flows

Each menu entry dispatches the matching protocol action through the multiplayer `Client`.

| Entry | What happens |
|-------|--------------|
| **Create a private room** | Client calls `client.send('create-room')`. Server mints a code and replies `joined { roomId: 'PRIVATE-7HJ2KQ', players: [] }`. Screen flips to the "Online — 7HJ2KQ" state and reveals a **Copy code** action. User pastes the code to a friend out-of-band (Discord, SMS, whatever). |
| **Join the global room** | `client.send('join-global')`. Server routes into `GLOBAL` (or an overflow variant if full). |
| **Join a private room…** | Opens a 6-char code-entry submenu (existing `ChoicePrompt` / input-letter UI can be reused, similar to a future name-entry screen). On confirm, `client.send('join-room', { code })`. Server responds `joined { … }` on success, or `error { code: 'no-such-room' / 'room-full' }`, which the screen renders as a textbox-style error. |
| **Disconnect** | `client.send('leave-room')` then `client.close()`. Remote sprites are removed from the current scene. Returns screen to `Offline`. |

### New protocol messages

Extend the table in §4 with:

| Type | Direction | Payload | Purpose |
|------|-----------|---------|---------|
| `create-room` | C → S | `{}` | Request a private room |
| `join-global` | C → S | `{}` | Drop into the shared global room |
| `join-room` | C → S | `{ code }` | Join a private room by code |
| `leave-room` | C → S | `{}` | Return to solo mode without disconnecting TCP |
| `error` | S → C | `{ code, message }` | Room-full / bad-code / rate-limited responses |
| `room-code` | S → C | `{ code }` | Reply to `create-room` — carries the minted code so the UI can display/copy it |

The existing `joined` message already covers the "you are now in room X" state change, so joining doesn't need a new type — it just becomes the response shape for any of the three join paths.

### Offline default

On game boot, the client does **not** auto-connect. It waits until the user explicitly picks an Online menu entry. This keeps the game fully playable offline and avoids a spurious network error on the title screen when the relay is down.

Once connected, the connection persists across map warps and scene transitions — only `Disconnect` or closing the tab severs it.

---

## 12. Save integration

Saves stay single-player. Two touch points:

1. **Identity:** first connection uses a locally-generated UUID stored in `sw_game` (new field `multiplayerId`). Future reconnects reuse it so other players can friend-list you later.
2. **Join payload:** `client.send('join', { name: state.game.playerName, sprite: state.game.playerSprite, version: SAVE_VERSION })`.

No changes to the five-key `sw_*` save format beyond the one new field.

---

## 13. Integration points in current code

| Where | Hook |
|-------|------|
| `src/objects/GameMap.js:270` | `interactTile` registers remote players in the interactions list |
| `src/objects/GameMap.js:472` | `addCharacter` adds remotes to `scene.characters` |
| `src/objects/characters/Player.js:220` | Interact detection on moving characters already supports remotes via `hasCharacter` check |
| `src/scenes/misc/OverworldUI.js` | Add a `remote-player` case to the `interact-with-obj` handler, emit the choice menu |
| `src/objects/interactables/warp.js` | On warp, trigger RoomSync to emit `map` |
| `src/scriptrunner/commands/movement.js` | No change — remote movement bypasses the scriptrunner |
| `src/store/modules/game.js` | Add `multiplayerId` to state + save blob |

New files only:

```
src/multiplayer/Client.js
src/multiplayer/protocol.js
src/multiplayer/RemotePlayer.js
src/multiplayer/RoomSync.js          // scene plugin, added to GameMap.initPlugins
src/multiplayer/TradeController.js
src/multiplayer/BattleController.js
src/objects/menus/OnlineScreen.js    // pause-menu entry + room connect UI
server/                               // new Node package
  index.js
  rooms.js       // room registry, code minting, map-index bookkeeping
  protocol.js
```

---

## 14. Rollout phases

1. **Online menu + private rooms** — `OnlineScreen` wired in, `create-room` / `join-room` / `leave-room` flows working. No other players yet, but you can "be in" a room with yourself and see the status line change. Smokes out the whole connect path.
2. **Ghost walk** — once two clients can share a room, see each other's sprite move around. No interact. The magic moment.
3. **Global room + map scoping** — add the map-indexed broadcast so only same-room + same-map players appear.
4. **Chat** — text-input overlay + `chat` message. Cheap, useful for debugging.
5. **Interact menu** — press Z on a remote player, show `TRADE / BATTLE / CANCEL`, wire the requests (no trade/battle yet).
6. **Trading** — full flow end-to-end.
7. **PvP battles** — host-authoritative.
8. **Hardening** — reconnect flow, desync detection, server-side rate limits, basic abuse controls.

Each phase is independently shippable and demo-able.

---

## 15. Open questions

- **Map traversal mismatch.** If player A is inside ProfLab and player B stands outside in PalletTown, B shouldn't see A phase through the wall. Solved by one-room-per-map, but we need to be careful with multi-floor interiors that share a scene.
- **Visible overworld Pokémon.** Each client rolls its own `overworld_encounter` spawns. Two players in the same grass patch will see different Pokémon. Acceptable for v1, but feels odd. Could be fixed by making the spawner seeded per-room on the server.
- **NPC / trainer drift.** If A has beaten the first rival and B hasn't, B will see Gary in the lab; A won't. From A's POV, B is talking to thin air. Probably fine; mention in chat UI as "this player is in a different story state."
- **Server hosting.** Local dev is trivial (`node server/index.js`). Production needs a persistent host — Fly.io, Railway, a tiny VPS. Cost is negligible for <50 concurrent players.
- **Mobile / cross-device.** Already works — the game runs in the browser and the server is browser-agnostic. Touch controls are unaffected.
- **Reconnect semantics.** If player B drops mid-trade, does the trade abort for A? Yes, and A should see a toast. Timeout = 5s of no `pong`.
- **Privacy / moderation.** Chat opens up exposure. v1 can rely on the same identity = persistent handle + a `/mute` command. No reporting flow yet.

---

## 16. Why this is cheap

The heaviest pieces — map data, battle engine, party/bag state, script engine, overworld encounters — are **already** single-player-ready. The proposal adds one relay server, a handful of client files, and a new scene plugin. Nothing structural changes: no authoritative server rewrite, no save-format migration, no engine fork.

If v1 ships well, the obvious v2 is server-side validation to stop trade cheats — that's a natural upgrade path, not a rearchitecture.
