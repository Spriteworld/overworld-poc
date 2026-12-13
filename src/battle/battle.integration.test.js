/**
 * Integration: the game's battle wiring against the real battle-pr engine.
 *
 * Unit suites mock `@spriteworld/battle` (jest.config.cjs); here nothing between the save and the engine is
 * stubbed. Each test fills the real Vuex store, builds the `battle-start` payload with the real builders
 * (toBattleConfig.js), plays the battle in battle-pr's real `Battle` (headless, no BattleScene), and writes the
 * result back with applyBattleResult into the same store. What's checked is the round trip: the save after the
 * battle, not the engine's internals (battle-pr has its own suites for those).
 *
 * See docs/BattleWiring.md ("Tests").
 */
import { buildStoredMon, getMoveDef, GAMES, Pokedex, EXPERIENCE_TABLES } from '@spriteworld/data';
import { Battle } from '../../../battle/src/engine/index.js';
import store from '../store/index.js';
import { setGameDef, getGameDef } from '@Data/gameDef.js';
import { registerItemDefs } from '@Data/itemDefs.js';
import itemDefsFixture from '@/testing/itemDefsFixture.js';
import { initRng } from '@Utilities/rng.js';
import { wildBattle, trainerBattle, scriptBattle, scriptAction, legacyOutcome } from './toBattleConfig.js';
import { applyBattleResult } from './applyBattleResult.js';
import { withPokedexSeen } from './seenDriver.js';

// ─── Helpers ────────────────────────────────────────────────────────────────

const scene = (time = { day: true }) => ({
  config: { tilemap: { properties: [{ name: 'map-settings', value: { 'battle-theme': 'grass' } }] } },
  game: { scene: { getScene: () => ({ time }) } },
});

let nextPid = 1000;
/** A stored Pokémon for the active world, as the save keeps it. */
const stored = (species, level, o = {}) => buildStoredMon(species, level, {
  game: getGameDef().game, rng: () => 0.5, pid: nextPid++, ...o,
});

/** The total EXP at the start of `level` for a species. */
function expAt(species, level) {
  const growth = new Pokedex(getGameDef().game).getPokemonById(species).growth;
  return EXPERIENCE_TABLES[growth][level - 1];
}

/** Put a party in the store: stored Pokémon pushed onto an empty party. */
function setParty(...mons) {
  store.commit('party/RESET');
  for (const m of mons) store.state.party.list.push(m);
}

/** Bag contents through the real bag/PICKUP mutation. */
function setBag(items) {
  store.commit('bag/RESET');
  for (const [name, qty] of Object.entries(items)) store.commit('bag/PICKUP', { name, qty });
}

const bagCount = id => ['items', 'medicine', 'pokeballs']
  .flatMap(k => store.state.bag[k]).find(e => e.id === id)?.quantity ?? 0;

/** The strongest move that can be chosen, for each slot (status moves last), so battles end quickly. */
const fightFirst = req => ({
  commands: req.slots.map((s) => {
    const power = m => (m.disabled ? -1 : getMoveDef(m.id)?.power ?? 0);
    const best = s.moves.reduce((b, m) => (power(m) > power(b) ? m : b), s.moves[0]);
    return { type: 'fight', slot: s.slot, moveIndex: best && power(best) >= 0 ? best.moveIndex : -1 };
  }),
});

const DEFAULT_POLICY = {
  commands: fightFirst,
  switch: req => ({ switches: req.slots.map((s, k) => ({ slot: s.slot, partyIndex: s.options[k] })) }),
  learnMove: () => ({ forget: null }),
};

/**
 * Play a battle (a Battle or a driver) to its end. `policy[kind](request, n)` answers each request; the
 * default fights with the first usable move, sends the next Pokémon in and learns no moves.
 * @returns {{result: object, events: object[], requests: object[]}}
 */
function play(battle, policy = {}) {
  const events = [];
  const requests = [];
  let out = battle.start();
  events.push(...out.events);
  for (let n = 0; out.request.kind !== 'end'; n++) {
    if (n > 500) throw new Error('battle did not end');
    requests.push(out.request);
    const answer = policy[out.request.kind] ?? DEFAULT_POLICY[out.request.kind];
    out = battle.submit(answer(out.request, n));
    events.push(...out.events);
  }
  return { result: out.request.result, events, requests };
}

/** Build the engine battle from a launch payload, as BattleScene does with `data.battle`. */
const engineFor = payload => (typeof payload.battle.start === 'function' ? payload.battle : new Battle(payload.battle));

/** A plain copy of store state (Vue's reactive proxies can't be structuredCloned). */
const snapshot = v => JSON.parse(JSON.stringify(v));

// The bag resolves names through the world's item registry, which the game fills when a world loads.
beforeAll(() => registerItemDefs(itemDefsFixture));

beforeEach(() => {
  initRng(12345);
  setGameDef({});
  store.commit('party/RESET');
  store.commit('bag/RESET');
  store.commit('pokedex/RESET');
  store.commit('game/RESET');
  store.state.pokedex.entries = {};
  store.state.game.gameFlags.debug_fill_pokedex = false; // whatever the default: on, every species counts as caught
});

// ─── Wild battles ───────────────────────────────────────────────────────────

describe('wild battles through the real engine', () => {
  test('a won battle writes HP, EXP and EVs back to the party member by pid', () => {
    const lead = stored(6, 40, { exp: expAt(6, 40) });
    setParty(lead);
    const ppBefore = lead.moves.reduce((n, m) => n + m.pp, 0);
    const payload = wildBattle(scene(), stored(16, 3));
    const { result } = play(engineFor(payload));

    expect(result.outcome).toBe('win');
    expect(result.expGained[0]).toBeGreaterThan(0);
    const out = applyBattleResult(result, payload.meta);

    const saved = store.state.party.list[0];
    expect(saved.pid).toBe(lead.pid);
    expect(saved.exp).toBe(expAt(6, 40) + result.expGained[0]);
    expect(saved.evs).toEqual(result.party[0].evs);
    expect(saved.moves.map(m => m.pp)).toEqual(result.party[0].moves.map(m => m.pp));
    expect(saved.moves.reduce((n, m) => n + m.pp, 0)).toBeLessThan(ppBefore); // PP spent stays spent
    expect(out).toEqual({ whiteOut: false, moneyLost: 0, evolutions: [], caught: [] });
    expect(store.state.game.money).toBe(3000); // no prize in a wild battle
  });

  test('the party after one battle is a valid party for the next (HP and PP carry over)', () => {
    setParty(stored(9, 30, { exp: expAt(9, 30), hp: 40 }));
    const first = wildBattle(scene(), stored(20, 20));
    const r1 = play(engineFor(first)).result;
    applyBattleResult(r1, first.meta);
    const afterFirst = snapshot(store.state.party.list[0]);

    expect(afterFirst.hp).toBeGreaterThan(0);
    expect(afterFirst.hp).toBeLessThanOrEqual(40); // started the battle hurt

    const second = wildBattle(scene(), stored(20, 20));
    const engine = engineFor(second);
    const { request } = engine.start();
    expect(request.kind).toBe('commands');
    // The engine starts from the saved HP and PP, not full.
    const [mine] = engine.getState().sides[0].party;
    expect(mine.hp).toBe(afterFirst.hp);
    expect(mine.hp).toBeLessThan(mine.maxHp);
    expect(mine.moves.map(m => m.pp)).toEqual(afterFirst.moves.map(m => m.pp));
  });

  test('a catch: the ball leaves the Vuex bag, the Pokémon joins the party with its ball and met level, the Pokédex marks it', () => {
    setParty(stored(25, 20));
    setBag({ 'Poké Ball': 3, Potion: 1 });
    const wild = stored(16, 4);
    const payload = wildBattle(scene(), wild);
    const engine = engineFor(payload);

    const { result } = play(engine, {
      commands: () => {
        engine.rng.force('catch', 0, 0, 0, 0);
        return { commands: [{ type: 'ball', slot: 0, item: 'poke_ball' }] };
      },
    });

    expect(result.outcome).toBe('caught');
    expect(bagCount('poke_ball')).toBe(2);
    expect(bagCount('potion')).toBe(1);
    expect(legacyOutcome(result)).toBe('caught');

    applyBattleResult(result, payload.meta);
    expect(store.state.party.list).toHaveLength(2);
    const caught = store.state.party.list[1];
    expect(caught).toMatchObject({ species: 16, level: 4, ball: 'poke_ball', metLevel: 4, pid: wild.pid });
    expect(caught.moves.length).toBeGreaterThan(0);
    expect(store.state.pokedex.entries[16]).toEqual({ seen: true, caught: true });
  });

  test('a catch with a full party goes to the box', () => {
    setParty(...[1, 4, 7, 10, 13, 16].map(s => stored(s, 30)));
    setBag({ 'Great Ball': 1 });
    const payload = wildBattle(scene(), stored(19, 3));
    const engine = engineFor(payload);
    const { result } = play(engine, {
      commands: () => {
        engine.rng.force('catch', 0, 0, 0, 0);
        return { commands: [{ type: 'ball', slot: 0, item: 'great_ball' }] };
      },
    });
    applyBattleResult(result, payload.meta);
    expect(store.state.party.list).toHaveLength(6);
    expect(store.state.party.box).toHaveLength(1);
    expect(store.state.party.box[0]).toMatchObject({ species: 19, ball: 'great_ball' });
    expect(bagCount('great_ball')).toBe(0);
  });

  test('nuzlocke: the first catch sets the zone flag, and the next battle in that zone refuses balls', () => {
    setGameDef({ gameMode: 'nuzlocke' });
    setParty(stored(25, 20));
    setBag({ 'Poké Ball': 5 });
    const zone = { tableId: 'route1', section: 'grass' };

    const first = wildBattle(scene(), stored(16, 3), { zone });
    const e1 = engineFor(first);
    const r1 = play(e1, {
      commands: () => {
        e1.rng.force('catch', 0, 0, 0, 0);
        return { commands: [{ type: 'ball', slot: 0, item: 'poke_ball' }] };
      },
    }).result;
    applyBattleResult(r1, first.meta);
    expect(store.state.game.gameFlags.nuzlocke_caught_route1_grass).toBe(true);

    const second = wildBattle(scene(), stored(19, 3), { zone });
    const e2 = engineFor(second);
    const { result, events } = play(e2, {
      commands: (req, n) => (n === 0
        ? { commands: [{ type: 'ball', slot: 0, item: 'poke_ball' }] }
        : fightFirst(req)),
    });
    expect(result.outcome).toBe('win');
    expect(result.catches).toEqual([]);
    expect(events.filter(e => e.type === 'catch:blocked')).toHaveLength(1);
    expect(bagCount('poke_ball')).toBe(3); // one per battle: a dodged ball is still thrown
    applyBattleResult(result, second.meta);
    expect(store.state.party.list).toHaveLength(2); // only the first catch
  });

  test('a medicine used in battle comes out of the Vuex bag and its healing is saved', () => {
    const lead = stored(25, 20);
    lead.hp = 10;
    setParty(lead);
    setBag({ Potion: 2 });
    const payload = wildBattle(scene(), stored(10, 2));
    const { result, events } = play(engineFor(payload), {
      commands: (req, n) => (n === 0 ? { commands: [{ type: 'item', slot: 0, item: 'potion' }] } : fightFirst(req)),
    });
    expect(bagCount('potion')).toBe(1);
    const heal = events.find(e => e.type === 'heal' && e.cause !== undefined && e.partyIndex === 0);
    expect(heal).toMatchObject({ amount: 20, hp: 30 });
    // Whatever the rest of the battle took, the save has the HP the battle ended with.
    const damageAfter = events.slice(events.indexOf(heal)).filter(e => e.type === 'damage' && e.side === 0)
      .reduce((sum, e) => sum + (e.amount ?? 0), 0);
    applyBattleResult(result, payload.meta);
    expect(store.state.party.list[0].hp).toBe(result.party[0].hp ?? undefined);
    expect(result.party[0].hp ?? Infinity).toBeGreaterThanOrEqual(30 - damageAfter);
  });

  test('running away: outcome run, nothing but the party state written', () => {
    setParty(stored(25, 20));
    const payload = wildBattle(scene(), stored(16, 3));
    const engine = engineFor(payload);
    const { result } = play(engine, {
      commands: () => {
        engine.rng.force('escape', 0);
        return { commands: [{ type: 'run' }] };
      },
    });
    expect(result.outcome).toBe('run');
    expect(legacyOutcome(result)).toBe('run');
    const out = applyBattleResult(result, payload.meta);
    expect(out.whiteOut).toBe(false);
    expect(store.state.game.money).toBe(3000);
    expect(store.state.party.list).toHaveLength(1);
  });

  test('a level-up into an evolution level comes back as an evolution for the scene, matched by pid', () => {
    const charmander = stored(4, 15, { exp: expAt(4, 16) - 1 });
    setParty(charmander);
    const payload = wildBattle(scene(), stored(16, 8));
    const { result } = play(engineFor(payload));
    expect(result.outcome).toBe('win');
    expect(result.party[0].level).toBe(16);

    const out = applyBattleResult(result, payload.meta);
    expect(store.state.party.list[0].level).toBe(16);
    expect(store.state.party.list[0].species).toBe(4); // the engine never evolves; the scene does
    expect(out.evolutions).toEqual([
      expect.objectContaining({ pid: charmander.pid, species: 4, into: 5, mon: store.state.party.list[0] }),
    ]);
  });
});

// ─── Trainer battles ────────────────────────────────────────────────────────

describe('trainer battles through the real engine', () => {
  test('a win pays the prize money into the store', () => {
    setParty(stored(6, 50));
    const party = [stored(74, 12), stored(95, 14)];
    const payload = trainerBattle(scene(), { name: 'BROCK', party, ai: 'gym_leader', prizeMoney: 1400, text: { defeat: 'I took you for granted.' } });
    const { result, events } = play(engineFor(payload));

    expect(result.outcome).toBe('win');
    expect(result.money).toBe(1400);
    expect(events.some(e => JSON.stringify(e).includes('I took you for granted.'))).toBe(true);
    applyBattleResult(result, payload.meta);
    expect(store.state.game.money).toBe(4400);
    expect(legacyOutcome(result)).toBe('won');
  });

  test('an Amulet Coin on the party doubles the prize', () => {
    setParty(stored(6, 50, { item: 'amulet_coin' }));
    const payload = trainerBattle(scene(), { name: 'YOUNGSTER', party: [stored(19, 5)], prizeMoney: 250 });
    const { result } = play(engineFor(payload));
    expect(result).toMatchObject({ outcome: 'win', prizeMultiplier: 2, money: 500 });
    applyBattleResult(result, payload.meta);
    expect(store.state.game.money).toBe(3500);
  });

  test('balls are blocked by a trainer and not used up from the bag', () => {
    setParty(stored(6, 50));
    setBag({ 'Poké Ball': 2 });
    const payload = trainerBattle(scene(), { name: 'BUG CATCHER', party: [stored(10, 3)], prizeMoney: 60 });
    const { result } = play(engineFor(payload), {
      commands: (req, n) => (n === 0 ? { commands: [{ type: 'ball', slot: 0, item: 'poke_ball' }] } : fightFirst(req)),
    });
    expect(result.outcome).toBe('win');
    expect(result.catches).toEqual([]);
    applyBattleResult(result, payload.meta);
    expect(store.state.party.list).toHaveLength(1);
  });

  test('a loss blacks out: badge-based money taken, the party healed in the store', () => {
    setGameDef({ battleFeatures: { blackoutMoney: 'badges' }, badgeFlags: ['has_boulderbadge', 'has_cascadebadge'] });
    store.commit('game/PATCH_FLAGS', { has_boulderbadge: true });
    const lead = stored(10, 5);
    setParty(lead);
    const payload = trainerBattle(scene(), { name: 'LANCE', party: [stored(149, 60)], ai: 'champions', prizeMoney: 6000, text: { victory: 'Ha!' } });
    const { result } = play(engineFor(payload));

    expect(result.outcome).toBe('lose');
    expect(result.party[0].hp).toBe(0);
    const out = applyBattleResult(result, payload.meta);
    // pokefirered: highest level 5 × 4 × badge multiplier 4 (one badge)
    expect(out).toMatchObject({ whiteOut: true, moneyLost: 80 });
    expect(store.state.game.money).toBe(2920);
    expect(store.state.party.list[0].hp).toBeUndefined(); // full again
    expect(store.state.party.list[0].status).toBeNull();
    expect(legacyOutcome(result)).toBe('lost');
  });

  test('trainer items: a hurt Champion uses a Full Restore before the player moves', () => {
    setParty(stored(6, 50));
    const payload = trainerBattle(scene(), { name: 'TERRY', party: [{ ...stored(18, 59), hp: 5 }], ai: 'champions',
      prizeMoney: 5900, items: [{ name: 'full_restore', qty: 4 }] });
    expect(payload.battle.enemy.items).toEqual(Array(4).fill('full_restore'));
    const { events } = play(engineFor(payload));
    const uses = events.filter(e => e.type === 'item:use' && e.side === 1);
    expect(uses.length).toBeGreaterThanOrEqual(1);
    expect(uses[0]).toMatchObject({ item: 'full_restore' });
  });

  test('badges from the game flags reach the engine as player.badges', () => {
    setGameDef({ badgeFlags: ['b1', 'b2', 'b3'] });
    store.commit('game/PATCH_FLAGS', { b1: true, b3: true });
    setParty(stored(6, 50));
    const payload = trainerBattle(scene(), { name: 'X', party: [stored(19, 5)] });
    const engine = engineFor(payload);
    engine.start();
    expect(engine.serialize().config.player.badges).toEqual([1, 3]);
  });
});

// ─── Script battles ─────────────────────────────────────────────────────────

describe('Pokédex seen flags through the real engine (seenDriver.js)', () => {
  /** Play the payload as OverworldUI launches it; the dex entries it marked. */
  const playSeen = (payload, policy) => {
    const out = play(withPokedexSeen(payload).battle, policy);
    return { ...out, entries: snapshot(store.state.pokedex.entries) };
  };

  test('each Pokémon a trainer sends out is seen, not caught', () => {
    setParty(stored(6, 50));
    const { result, entries } = playSeen(trainerBattle(scene(), { name: 'BROCK', party: [stored(74, 12), stored(95, 14)] }));
    expect(result.outcome).toBe('win');
    expect(entries).toEqual({ 74: { seen: true, caught: false }, 95: { seen: true, caught: false } });
  });

  test('a trainer\'s Pokémon the battle never reaches stays unseen', () => {
    setParty(stored(10, 2));
    const { result, entries } = playSeen(trainerBattle(scene(), { name: 'RIVAL', party: [stored(6, 50), stored(95, 50)] }));
    expect(result.outcome).toBe('lose');
    expect(Object.keys(entries)).toEqual(['6']);
  });

  test('a wild Pokémon is seen when the battle starts, even if the player runs', () => {
    setParty(stored(25, 20));
    const payload = withPokedexSeen(wildBattle(scene(), stored(16, 3)));
    const out = payload.battle.start();
    expect(out.events.some(e => e.type === 'switch:in' && e.side === 1)).toBe(true);
    expect(store.state.pokedex.entries[16]).toEqual({ seen: true, caught: false });
  });

  test('the Old Man tutorial marks nothing', () => {
    setParty(stored(6, 50));
    const { result, entries } = playSeen(scriptBattle(scene(), {
      enemy: { party: [stored(13, 5)] },
      player: { name: 'OLD MAN', party: [stored(19, 5)], bag: { poke_ball: 1 } },
      tutorial: true,
      alwaysCatch: true,
      script: [scriptAction({ type: 'use_item', itemName: 'Poké Ball' })],
    }));
    expect(result.scripted).toBe(true);
    expect(entries).toEqual({});
  });
});

describe('script battles through the real engine', () => {
  test('a stand-in player (player_override) leaves the save untouched', () => {
    const own = stored(6, 50);
    setParty(own);
    setBag({ Potion: 2 });
    const before = snapshot({ party: store.state.party.list, money: store.state.game.money });

    const payload = scriptBattle(scene(), {
      type: 'trainer',
      enemy: { name: 'RIVAL', party: [stored(1, 5)], prizeMoney: 500 },
      player: { name: 'TUTOR', party: [stored(7, 30)], bag: { potion: 1 } },
    });
    const { result } = play(engineFor(payload));
    expect(result.outcome).toBe('win');
    expect(applyBattleResult(result, payload.meta)).toEqual({ whiteOut: false, moneyLost: 0, evolutions: [], caught: [] });
    expect(store.state.party.list).toEqual(before.party);
    expect(store.state.game.money).toBe(before.money);
    expect(bagCount('potion')).toBe(2);
  });

  test('the Old Man tutorial plays itself and writes nothing back', () => {
    setParty(stored(6, 50));
    const payload = scriptBattle(scene(), {
      enemy: { party: [stored(13, 5)] },
      player: { name: 'OLD MAN', party: [stored(19, 5)], bag: { poke_ball: 1 } },
      tutorial: true,
      alwaysCatch: true,
      script: [scriptAction({ type: 'use_item', itemName: 'Poké Ball' })],
    });
    const { result } = play(engineFor(payload));
    expect(result).toMatchObject({ outcome: 'caught', scripted: true });
    applyBattleResult(result, payload.meta);
    expect(store.state.party.list).toHaveLength(1);
    expect(store.state.pokedex.entries[13]?.caught).toBeFalsy();
  });

  test('a script battle with the player\'s own party writes back like any battle', () => {
    setParty(stored(6, 50, { exp: expAt(6, 50) }));
    const payload = scriptBattle(scene(), { type: 'wild', enemy: { party: [stored(16, 5)] } });
    expect(payload.meta).toMatchObject({ kind: 'script', writeBack: true });
    const { result } = play(engineFor(payload));
    applyBattleResult(result, payload.meta);
    expect(store.state.party.list[0].exp).toBeGreaterThan(expAt(6, 50));
  });
});

// ─── Every generation ───────────────────────────────────────────────────────

describe.each([
  ['Gen 1 (Red)', GAMES.POKEMON_RED, 1],
  ['Gen 2 (Crystal)', GAMES.POKEMON_CRYSTAL, 2],
  ['Gen 3 (FireRed)', GAMES.POKEMON_FIRE_RED, 3],
])('%s world', (_, game, generation) => {
  beforeEach(() => setGameDef({ game, battleFeatures: {} }));

  test('a trainer battle runs in the world\'s generation and round-trips the save', () => {
    const lead = stored(7, 30, { exp: expAt(7, 30) });
    setParty(lead, stored(1, 25));
    const payload = trainerBattle(scene(), { name: 'GARY', party: [stored(16, 12), stored(19, 12)], prizeMoney: 600 });
    expect(payload.battle.generation).toBe(generation);

    const { result } = play(engineFor(payload));
    expect(result.outcome).toBe('win');
    applyBattleResult(result, payload.meta);

    const saved = store.state.party.list[0];
    expect(saved.pid).toBe(lead.pid);
    expect(saved.exp).toBeGreaterThan(expAt(7, 30));
    expect(Object.keys(saved.evs)).toEqual(Object.keys(result.party[0].evs));
    expect(store.state.game.money).toBe(3600);
  });

  test('a wild catch stores a Pokémon the next battle accepts', () => {
    setParty(stored(25, 25));
    setBag({ 'Poké Ball': 1 });
    const payload = wildBattle(scene(), stored(19, 3));
    const engine = engineFor(payload);
    const { result } = play(engine, {
      commands: () => {
        engine.rng.force('catch', 0, 0, 0, 0);
        return { commands: [{ type: 'ball', slot: 0, item: 'poke_ball' }] };
      },
    });
    expect(result.outcome).toBe('caught');
    applyBattleResult(result, payload.meta);

    // Lead with the new catch.
    store.commit('party/SWAP', { a: 0, b: 1 });
    const next = wildBattle(scene(), stored(16, 2));
    const { request } = engineFor(next).start();
    expect(request.kind).toBe('commands');
    expect(request.slots[0].name).toMatch(/rattata/i);
  });
});
