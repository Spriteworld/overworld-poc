# Archipelago Multiworld Randomizer Support

Archipelago (https://archipelago.gg) is an open-source multiworld randomizer platform. Players connect games from different franchises — Pokemon FireRed, Zelda, Hollow Knight, and thousands more — to a shared server. Items from your world may unlock progression for another player, and items from their worlds may appear in yours. This creates cooperative, cross-game item dependency chains.

> **Status (2026-12-07):** not implemented. Notes for when it is: battles run on battle-pr, whose `BattleScene` emits
> `game.events` `'battle-complete'` with a BattleResult (`result.outcome` is `'win'` / `'lose'` / `'run'` / `'fled'` /
> `'caught'` / `'draw'`; battle-pr [Integration.md](../../../battle-pr/docs/Integration.md)), not `{ result, trainerId }`.
> A white-out (`'lose'` / `'draw'`) heals the party (`party/RESTORE_ALL` in `src/battle/applyBattleResult.js`) and
> warps to the last heal location. The HM items exist in `worlds/kanto/items.js`, but field use still checks the
> `has_*` flags.

Spriteworld is a natural fit: it has a complete item/flag system, scripted progression, configurable encounter tables, and no legacy networking to refactor around.

---

## How Archipelago Works (Protocol Summary)

- Each player runs a **game client** (the game + AP integration) and connects to a **central server** via WebSocket
- The server holds a **multiworld seed**: a mapping of locations → items, which may belong to *any* connected player's game
- When you complete a **location check** (e.g. defeating a gym leader), you send `LocationChecks([id])` to the server
- The server looks up whose item that location holds, sends it to the correct player via `ReceivedItems`
- Your client receives `ReceivedItems` and grants the item into your game
- The `DataPackage` message at connect-time gives you the full location/item name↔id mappings for all connected games

**Key protocol messages:**

| Direction | Message | Purpose |
|-----------|---------|---------|
| Server→Client | `ReceivedItems` | Item(s) delivered to this player |
| Client→Server | `LocationChecks` | Notify server that locations were completed |
| Client→Server | `StatusUpdate` | Notify goal completion (`CLIENT_GOAL = 30`) |
| Both | `Bounce` (DeathLink) | Propagate death across connected games |
| Server→Client | `Connected` | Confirms handshake, provides slot info |
| Server→Client | `DataPackage` | Name↔ID mappings |

The AP WebSocket protocol is text-based JSON arrays. No special binary framing needed.

---

## Location Checks (What Spriteworld Sends)

A "location" is any meaningful in-game achievement the AP multiworld can randomize. Locations must be:
1. Reachable exactly once per seed
2. Completable in a predictable order (or gated by items)
3. Meaningful enough to justify being a check

### Proposed Location Categories

**Gym Badges (8 checks)**
- Defeat each Kanto gym leader
- Already tracked via game flags (e.g. `badge_boulderBadge`)
- Natural gate for progression

**Route Item Balls (50–80 checks)**
- Each overworld item object on the interactions layer is already uniquely named (persisted in `overworld.collectedItems`)
- These names become AP location IDs
- Item ball contents are replaced with AP multiworld items

**Trainer Battles (30–60 checks)**
- First-time defeat of named trainers (Rival encounters, Gym trainers, etc.)
- Already flagged as defeated via game flags

**Pokedex Milestones (optional)**
- Catching N unique species (10, 30, 60, 90 unique Pokémon)
- Good for longer seeds; optional category

**Story Events (5–10 checks)**
- Key story beats: first rival battle, SS Anne departure, Silph Co. cleared, etc.
- Flags already exist or are trivial to add

**Hidden/Gift Items (10–20 checks)**
- NPC gifts, hidden items (if implemented), game-corner prizes

**Total estimate: ~150–250 locations** for a full Kanto run

---

## Item Pool (What Spriteworld Receives)

Items from the AP multiworld land in Spriteworld and are granted immediately. Categories:

### Local Items (sent to other players, also receivable back)
These are the items that normally exist in Spriteworld, randomized into the multiworld:

| Category | Examples | Delivery Method |
|----------|---------|----------------|
| Badges | Boulder Badge → Cascade Badge → … | `game/PATCH_FLAGS` |
| Key Items | Bicycle, HM items | `bag/PICKUP` (key item slot) |
| HM Abilities | Cut, Surf, Strength, Fly | `game/PATCH_FLAGS` (`has_cut`, etc.) |
| TMs | TM01–TM50 | `bag/PICKUP` |
| Recovery Items | Potions, Full Restore, Revive | `bag/PICKUP` |
| Pokéballs | Poké Ball, Great Ball, Ultra Ball | `bag/PICKUP` |
| Money | ₱500, ₱1000, ₱5000 | `game/SET_MONEY` |
| Starter Pokémon | Bulbasaur, Charmander, Squirtle | `party/ADD_POKEMON` at level 5 |
| Rare Pokémon | Eevee, Lapras, Snorlax | `party/ADD_POKEMON` |

### Trap Items (optional, popular AP feature)
Items that apply a negative effect rather than a benefit:

- **Sleep Trap** — puts lead Pokémon to sleep for 3 turns on next battle entry
- **Poison Trap** — poisons entire party
- **Encounter Surge** — doubles encounter rate for 60 seconds
- **Money Drain** — removes ₱1000
- **Confusion Trap** — confuses lead Pokémon

Traps are cosmetically identical to regular items in your bag until "used."

---

## Connection Architecture

### New Module: `character/src/archipelago/`

```
archipelago/
├── client.js          # WebSocket client, message dispatch
├── locationTable.js   # Location name ↔ AP location ID registry
├── itemTable.js       # AP item name ↔ delivery handler
├── store.js           # Vuex module: apConnection, itemQueue, checkedLocations
├── hooks.js           # Wires EventBus & store subscriptions to AP events
└── index.js           # Public API
```

### `client.js` — WebSocket Layer

```js
import { AP_SERVER, AP_GAME_NAME, AP_VERSION } from './constants.js';

const RECONNECT_INTERVAL = 5000;

class ArchipelagoClient extends EventTarget {
  constructor() {
    super();
    this.socket = null;
    this.connected = false;
    this.slotData = null;
  }

  connect(server, port, slotName, password = '') {
    const url = `ws://${server}:${port}`;
    this.socket = new WebSocket(url);

    this.socket.onopen = () => {
      this._send([{
        cmd: 'Connect',
        game: AP_GAME_NAME,
        name: slotName,
        password,
        version: AP_VERSION,
        items_handling: 0b111,   // receive all items (local + remote + starting inventory)
        tags: ['AP'],
        uuid: crypto.randomUUID(),
      }]);
    };

    this.socket.onmessage = (e) => {
      const messages = JSON.parse(e.data);
      messages.forEach(msg => this._handleMessage(msg));
    };

    this.socket.onclose = () => {
      this.connected = false;
      this.dispatchEvent(new Event('disconnected'));
      setTimeout(() => this.connect(server, port, slotName, password), RECONNECT_INTERVAL);
    };
  }

  sendChecks(locationIds) {
    this._send([{ cmd: 'LocationChecks', locations: locationIds }]);
  }

  sendGoal() {
    this._send([{ cmd: 'StatusUpdate', status: 30 }]); // CLIENT_GOAL
  }

  sendDeathLink(cause) {
    this._send([{
      cmd: 'Bounce',
      tags: ['DeathLink'],
      data: { time: Date.now() / 1000, cause, source: this.slotData?.name },
    }]);
  }

  _send(data) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(data));
    }
  }

  _handleMessage(msg) {
    this.dispatchEvent(new CustomEvent(msg.cmd, { detail: msg }));
  }
}

export const apClient = new ArchipelagoClient();
```

### `store.js` — Vuex Module

```js
export default {
  namespaced: true,
  state: () => ({
    connected: false,
    slotName: '',
    server: '',
    port: 38281,
    checkedLocations: new Set(),
    itemQueue: [],          // items received while offline, pending grant
    receivedItemIndex: 0,   // AP item delivery cursor (never re-deliver)
    deathLinkEnabled: false,
    goalCompleted: false,
  }),
  mutations: {
    SET_CONNECTED(state, val) { state.connected = val; },
    ADD_CHECKED(state, locationId) { state.checkedLocations.add(locationId); },
    QUEUE_ITEM(state, item) { state.itemQueue.push(item); },
    SET_ITEM_INDEX(state, idx) { state.receivedItemIndex = idx; },
    SET_GOAL(state) { state.goalCompleted = true; },
  },
  actions: {
    async checkLocation({ commit, state }, locationName) {
      const id = locationTable[locationName];
      if (!id || state.checkedLocations.has(id)) return;
      commit('ADD_CHECKED', id);
      apClient.sendChecks([id]);
    },
  },
};
```

---

## Wiring into Existing Systems

### 1. EventBus Hooks (`hooks.js`)

```js
import store from '@/store/index.js';
import { apClient } from './client.js';
import { itemHandlers } from './itemTable.js';

export function initArchipelagoHooks(game) {
  // When a battle completes, check if it was a gym leader
  game.events.on('battle-complete', ({ result, trainerId }) => {
    if (result === 'won' && trainerId) {
      const locationName = trainerToLocation[trainerId];
      if (locationName) store.dispatch('ap/checkLocation', locationName);
    }
  });

  // When an item ball is collected
  game.events.on('item-pickup', ({ objectName }) => {
    const locationName = `Item - ${objectName}`;
    store.dispatch('ap/checkLocation', locationName);
  });

  // When items arrive from AP server
  apClient.addEventListener('ReceivedItems', ({ detail }) => {
    const { index, items } = detail;
    const cursor = store.state.ap.receivedItemIndex;
    const newItems = items.slice(Math.max(0, cursor - index));
    newItems.forEach(apItem => {
      const handler = itemHandlers[apItem.item];
      if (handler) handler(apItem);
      else console.warn('[AP] No handler for item', apItem.item);
    });
    store.commit('ap/SET_ITEM_INDEX', index + newItems.length);
  });

  // DeathLink: receive
  apClient.addEventListener('Bounced', ({ detail }) => {
    if (!detail.tags?.includes('DeathLink')) return;
    if (!store.state.ap.deathLinkEnabled) return;
    // Wipe party HP to 1 — next battle will end in blackout
    store.commit('party/APPLY_DEATH_LINK');
  });

  // Goal: Champion defeated
  game.events.on('goal-complete', () => {
    store.commit('ap/SET_GOAL');
    apClient.sendGoal();
  });
}
```

### 2. Item Delivery (`itemTable.js`)

```js
import store from '@/store/index.js';

export const itemHandlers = {
  'Boulder Badge': () => store.commit('game/PATCH_FLAGS', { badge_boulderBadge: true }),
  'Cascade Badge': () => store.commit('game/PATCH_FLAGS', { badge_cascadeBadge: true }),
  // ... all 8 badges

  'HM01 Cut':   () => store.commit('game/PATCH_FLAGS', { has_cut: true }),
  'HM03 Surf':  () => store.commit('game/PATCH_FLAGS', { has_surf: true }),
  'HM04 Strength': () => store.commit('game/PATCH_FLAGS', { has_strength: true }),

  'Bicycle':    () => store.commit('bag/PICKUP', { name: 'Bicycle', qty: 1 }),
  'Potion':     () => store.commit('bag/PICKUP', { name: 'Potion', qty: 1 }),
  'Great Ball': () => store.commit('bag/PICKUP', { name: 'Great Ball', qty: 1 }),
  'TM01 Focus Punch': () => store.commit('bag/PICKUP', { name: 'TM01', qty: 1 }),
  // ... all items

  // Starter deliveries
  'Bulbasaur':  () => store.commit('party/ADD_POKEMON', { natDexId: 1, level: 5 }),
  'Charmander': () => store.commit('party/ADD_POKEMON', { natDexId: 4, level: 5 }),
  'Squirtle':   () => store.commit('party/ADD_POKEMON', { natDexId: 7, level: 5 }),

  // Traps
  'Sleep Trap':    () => store.commit('party/APPLY_STATUS_TRAP', { status: 'sleep' }),
  'Poison Trap':   () => store.commit('party/APPLY_STATUS_TRAP', { status: 'poison' }),
  'Money Drain':   () => store.dispatch('game/drainMoney', 1000),
};
```

### 3. Overworld Item Ball Replacement

Item balls on the map normally have a hardcoded `item` property in Tiled. With AP active:

```js
// In character/src/objects/interactables/item.js
// Modify the pickup handler:

async interact(player) {
  const isAP = store.state.ap.connected;

  if (isAP) {
    // Don't grant the local item — send location check instead
    // The AP server will route the actual item back (possibly to another player)
    const locationName = `Item - ${this.objectName}`;
    await store.dispatch('ap/checkLocation', locationName);
    // Show message from AP: "Sent [item name] to [player]!"
    this.scene.events.emit('ap-check-sent', { locationName });
  } else {
    // Vanilla behavior
    store.commit('bag/PICKUP', { name: this.itemName, qty: 1 });
  }
  store.commit('overworld/COLLECT_ITEM', this.objectName);
}
```

### 4. New Script Runner Commands

```js
// character/src/scriptrunner/commands/archipelago.js

export default {
  // Trigger a location check from a script (e.g. after NPC dialogue)
  ap_check_location(runner, cmd) {
    store.dispatch('ap/checkLocation', cmd.location);
    runner._step();
  },

  // Conditionally branch based on received item
  if_ap_item_received(runner, cmd) {
    const received = store.state.ap.receivedItemIndex > 0; // simplified
    runner._branch(received ? cmd.then : cmd.else);
  },

  // Show AP connection status in dialogue
  ap_show_status(runner, cmd) {
    const connected = store.state.ap.connected;
    runner.runSubScript([
      { cmd: 'text', text: connected ? 'Archipelago: Connected' : 'Archipelago: Offline' },
    ]);
  },
};
```

---

## Randomization Integration

AP seeds need to control what the game randomizes. This maps naturally onto `gameDef`:

```js
// Set by AP connection's slotData on connect
setGameDef({
  gameMode: 'archipelago',
  availablePokemon: slotData.available_pokemon ?? 'gen_1',
  encounterTables: slotData.randomize_encounters ? 'random' : 'vanilla',
  learnsets: slotData.randomize_learnsets ? 'random' : 'vanilla',
  expRateMultiplier: slotData.exp_multiplier ?? 1.0,
  starterMon: slotData.starter_ids ?? [1, 4, 7],   // randomized starters
  apSeed: slotData.seed,                             // seed for deterministic RNG
});
```

The AP YAML options file (what players configure before connecting) would expose these as game options.

---

## DeathLink

DeathLink is a popular optional AP feature: when any participating player's character dies (party blacks out), all others die too.

**Spriteworld blackout:** Triggered when `BattleLost` state fires in the battle engine. Already has existing behavior: teleport to last heal location with all Pokémon at 1 HP.

**Sending a death:**
```js
// In BattleLost state
game.events.on('battle-complete', ({ result }) => {
  if (result === 'lost' && store.state.ap.deathLinkEnabled) {
    apClient.sendDeathLink('Party blacked out');
  }
});
```

**Receiving a death:**
```js
// Handled in hooks.js (above)
// New mutation needed in party store:
APPLY_DEATH_LINK(state) {
  state.list.forEach(mon => { mon.currentHp = 1; });
}
// Then force overworld map transition to heal location
```

---

## Connection UI

A minimal connection panel (Vue component) surfaced via OverworldUI:

```
┌─────────────────────────────────────────┐
│  Archipelago                            │
│  Server:   archipelago.gg               │
│  Port:     38281                        │
│  Slot name: Ash                         │
│  Password: [optional]                   │
│  [Connect]          [Disconnect]        │
│                                         │
│  Status: ● Connected (Spriteworld)      │
│  Checks: 42 / 193                       │
│  DeathLink: [x] enabled                 │
└─────────────────────────────────────────┘
```

Location check notifications should appear as brief toast messages in the existing HUD area:
- "Sent Cascade Badge to LinkMaster (Zelda)"
- "Received Bicycle from Hollow_K (Hollow Knight)"

---

## Save/Load Considerations

AP state must persist across sessions independently of the core game save. A new localStorage key:

```js
const AP_SAVE_KEY = 'sw_archipelago';

// Persisted AP state:
{
  server: 'archipelago.gg',
  port: 38281,
  slotName: 'Ash',
  checkedLocations: [12001, 12002, 12045],   // array for JSON serialization
  receivedItemIndex: 17,                       // delivery cursor
  deathLinkEnabled: true,
}
```

On reconnect, `checkedLocations` are resent so the server can catch up, and `receivedItemIndex` prevents duplicate item grants.

**Important:** AP state must be tied to the seed/slot — a new seed means a new AP save. Could use `slotName + serverHost` as a composite key, or store multiple named AP sessions.

---

## AP YAML Game Definition

This is the configuration file players submit to the AP server generator to describe Spriteworld as a game. It would live outside the repo, submitted to the official Archipelago project:

```yaml
game: Spriteworld
  options:
    goal:
      display_name: Goal
      choice:
        champion: "Defeat the Pokemon League Champion"
        pokedex: "Complete the Pokedex (catch 150 Pokemon)"
      default: champion

    randomize_encounters:
      display_name: Randomize Wild Pokemon
      choice:
        vanilla: "Vanilla encounter tables"
        random: "Fully randomized"
      default: vanilla

    randomize_starters:
      display_name: Randomize Starters
      toggle: true
      default: false

    exp_multiplier:
      display_name: Experience Rate Multiplier
      range: 0.5 to 3.0
      default: 1.0

    death_link:
      display_name: DeathLink
      toggle: true
      default: false

    include_traps:
      display_name: Include Trap Items
      toggle: true
      default: true
```

---

## Implementation Roadmap

### Phase 1 — Scaffold & Connect (no game changes)
1. Add `character/src/archipelago/` module with `client.js` and `store.js`
2. Build minimal Vue connection panel in OverworldUI
3. Validate WebSocket handshake against a live AP server
4. Persist AP connection state to `sw_archipelago` localStorage key

### Phase 2 — Location Checks
5. Build `locationTable.js` — enumerate all locations with stable IDs (start at 12000)
6. Hook `item-pickup` EventBus event → `ap/checkLocation`
7. Hook `battle-complete` for gym leader checks
8. Add `ap_check_location` script runner command for story events

### Phase 3 — Item Delivery
9. Build `itemHandlers` in `itemTable.js` — all badges, HMs, items, money, Pokémon
10. Handle `ReceivedItems` from server, use `receivedItemIndex` cursor to prevent duplicates
11. Toast notifications for sent/received items

### Phase 4 — Randomization
12. Wire AP `slotData` into `setGameDef()` — encounters, learnsets, starters, exp rate
13. Implement overworld item ball interception (replace local grant with location check)
14. Validate full seed playthrough against known-good AP test server

### Phase 5 — Optional Features
15. DeathLink (send on `battle-complete { result: lost }`, receive via `Bounced`)
16. Trap items (add status trap mutations to party store)
17. Pokedex goal condition
18. Submit game definition to official Archipelago repo for community hosting

---

## Open Questions

- **Starter selection:** Should the player still choose from 3 starters, or receive their starter as the first AP item? The latter is more standard for AP Pokemon games.
- **HM items vs HM flags:** Currently HMs are game flags (`has_cut`), not bag items. AP item delivery could grant the flag directly, bypassing any "teach HM" UI — is that acceptable?
- **Party overflow:** If AP delivers Pokémon when party is full (6), the `ADD_POKEMON` mutation sends to PC box. Is that the right behavior, or should delivery be deferred?
- **Badge ordering:** AP may deliver badges out of order (e.g. you receive Earth Badge before Boulder Badge). The game should allow gym access by badge ownership, not linear order. Requires gym-door flag logic changes.
- **Offline play:** Should the game allow progress when disconnected? Safest approach: queue checks locally, send when reconnected. Items received while offline are re-delivered at reconnect via `ReceivedItems` cursor.
- **Multi-save slots:** If a player wants to run two different AP seeds, they need isolated saves. Consider extending the save system to support named slots.

---

## References

- Archipelago protocol spec: https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/network%20protocol.md
- Existing JS AP client library: `archipelago.js` on npm (community-maintained)
- Pokemon FireRed AP implementation (reference): https://github.com/ArchipelagoMW/Archipelago/tree/main/worlds/pokemon_frlg
