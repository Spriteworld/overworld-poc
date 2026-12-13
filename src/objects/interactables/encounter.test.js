jest.mock('../../utilities/rng.js', () => ({
  rng:     jest.fn(() => 0.5),
  initRng: jest.fn(),
}));

// Mock @spriteworld/data before any imports that depend on it
jest.mock('@spriteworld/data', () => {
  const STATS = {
    HP: 'hp', ATTACK: 'attack', DEFENSE: 'defense',
    SPECIAL_ATTACK: 'special_attack', SPECIAL_DEFENSE: 'special_defense', SPEED: 'speed',
  };
  const STAT_KEYS = [STATS.HP, STATS.ATTACK, STATS.DEFENSE, STATS.SPECIAL_ATTACK, STATS.SPECIAL_DEFENSE, STATS.SPEED];
  const NATURES = {
    HARDY:   { name: 'hardy'   },
    ADAMANT: { name: 'adamant' },
  };
  const NATURE_LIST = Object.values(NATURES);
  const GENDERS = { MALE: 'male', FEMALE: 'female' };
  /**
   * FRLG learnsets used by buildMovesFromLearnset.
   * Keys are uppercase species names.
   * Bulbasaur: 4 moves across levels 1–13 (tests full learnset path).
   * Charmander: 2 early moves (tests fewer than 4 learnable moves).
   * Squirtle is absent — triggers the fallback-to-random-pool path.
   */
  const FRLG_LEARNSETS = {
    BULBASAUR: [
      [1,  'tackle'   ],
      [3,  'growl'    ],
      [7,  'vine whip'],
      [13, 'synthesis'],
    ],
    CHARMANDER: [
      [1, 'scratch'],
      [4, 'growl'  ],
    ],
  };
  const MOVE_POOL = [
    { name: 'tackle',    pp: 35, power: 40,   category: 'PHYSICAL' },
    { name: 'growl',     pp: 40, power: null, category: 'STATUS'   },
    { name: 'vine whip', pp: 10, power: 45,   category: 'PHYSICAL' },
    { name: 'synthesis', pp: 5,  power: null, category: 'STATUS'   },
    { name: 'scratch',   pp: 35, power: 40,   category: 'PHYSICAL' },
  ];
  const DEX = {
    1: { nat_dex_id: 1, species: 'Bulbasaur'  },
    4: { nat_dex_id: 4, species: 'Charmander' },
    7: { nat_dex_id: 7, species: 'Squirtle'   },
  };
  const coerceRng = (rng) => (typeof rng === 'function' ? rng : Math.random);
  const pick = (arr, r) => arr[Math.floor(r() * arr.length)];
  const pickUnique = (arr, n, r) => [...arr].sort(() => r() - 0.5).slice(0, Math.min(n, arr.length));

  const resolveSpecies = (species) => {
    if (typeof species === 'number') {
      const e = DEX[species];
      return { id: species, name: e?.species ?? null };
    }
    if (typeof species === 'string') {
      const lower = species.toLowerCase();
      const e = Object.values(DEX).find(p => p.species?.toLowerCase() === lower);
      return { id: e?.nat_dex_id ?? null, name: e?.species ?? species };
    }
    return { id: null, name: null };
  };

  const buildMovePool = () => MOVE_POOL;

  const buildMovesFromLearnset = (speciesName, level, pool, learnsets = FRLG_LEARNSETS, r = Math.random) => {
    const learnset = learnsets[speciesName?.toUpperCase()];
    if (!learnset?.length) {
      return pickUnique(pool, 4, r).map(m => ({ name: m.name, pp: { max: m.pp, current: m.pp } }));
    }
    const selected = learnset.filter(([lvl]) => lvl <= level).slice(-4);
    const ppByName = Object.fromEntries(pool.map(m => [m.name, m.pp]));
    return selected.map(([, name]) => {
      const pp = ppByName[name] ?? 5;
      return { name, pp: { max: pp, current: pp } };
    });
  };

  const buildMon = (species, level, overrides = {}) => {
    const { rng: rngOpt, movesMode = 'learnset', movePool, learnsets = FRLG_LEARNSETS, ...mon } = overrides;
    const r = coerceRng(rngOpt);
    const { id, name } = resolveSpecies(species);
    if (id == null) return null;
    const pool = movePool ?? MOVE_POOL;
    const toSlot = m => ({ name: m.name, pp: { max: m.pp, current: m.pp } });
    const rollMoves = () => {
      if (movesMode === '4random' || name == null) return pickUnique(pool, 4, r).map(toSlot);
      if (movesMode === 'random') {
        const ls = learnsets[name?.toUpperCase()];
        const count = ls?.length ? Math.min(4, ls.filter(([lvl]) => lvl <= level).length) : 4;
        return pickUnique(pool, count || 1, r).map(toSlot);
      }
      return buildMovesFromLearnset(name, level, pool, learnsets, r);
    };
    const result = {
      game:    mon.game    ?? 'firered',
      pid:     mon.pid     ?? 1,
      species: id,
      level,
      nature:  mon.nature  ?? pick(NATURE_LIST, r).name,
      gender:  mon.gender  ?? pick([GENDERS.MALE, GENDERS.FEMALE], r),
      ability: mon.ability ?? { name: 'none' },
      moves:   mon.moves   ?? rollMoves(),
      ivs:     mon.ivs     ?? Object.fromEntries(STAT_KEYS.map(s => [s, Math.floor(r() * 32)])),
      evs:     mon.evs     ?? Object.fromEntries(STAT_KEYS.map(s => [s, 0])),
      isShiny: mon.isShiny ?? (r() < 1 / 8192),
      pokerus: mon.pokerus ?? (r() < 3 / 65536),
    };
    if (mon.heldItem) result.heldItem = mon.heldItem;
    if (mon.nickname) result.nickname = mon.nickname;
    return result;
  };

  return {
    GAMES:   { POKEMON_FIRE_RED: 'firered' },
    NATURES,
    NATURE_LIST,
    GENDERS,
    STATS,
    STAT_KEYS,
    FRLG_LEARNSETS,
    // The world's dex (src/data/dex.js getDex): only `pokedex` is read here.
    createDex: () => ({ pokedex: DEX }),
    Moves: {
      getMovesByGameId: () => MOVE_POOL,
      MOVE_CATEGORIES: { STATUS: 'STATUS' },
    },
    buildMon,
    buildStoredMon: buildMon,
    buildMovePool,
    buildMovesFromLearnset,
    resolveSpecies,
  };
});

// The battle-start payload is toBattleConfig's (its own tests); here it only carries the wild Pokémon and zone.
jest.mock('../../battle/toBattleConfig.js', () => ({
  wildBattle: jest.fn((scene, mon, { zone } = {}) => ({ battle: { type: 'wild', enemy: { party: [mon] } }, meta: { kind: 'wild', zone } })),
}));

import Encounter from './encounter.js';
import store from '../../store/index.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeEncounter() {
  return makeEncounterWithTable({
    zone: [{ species: 'bulbasaur', rarity: 1, 'level-range-min': 5, 'level-range-max': 5 }],
  });
}

const ZONE_TILE = { tableId: 'zone', section: 'grass' };

/**
 * Creates an Encounter with a pre-parsed encounter table injected directly,
 * bypassing init() — entries use the Tiled encounter-pokemon shape:
 *   { species, rarity, 'level-range-min', 'level-range-max' }
 * Pass a flat `{ tableId: [entries] }` shape; entries land in the default
 * `grass` slot of the matching table, which mirrors what the parser produces
 * from a single-table map.
 * @param {Object<string, object[]>} tables - Map of tableId → encounter entry array.
 */
function makeEncounterWithTable(tables) {
  const enc = new Encounter({ game: { config: { debug: { console: { interactableShout: false } } } } });
  enc._encounterTable = Object.fromEntries(
    Object.entries(tables).map(([name, entries]) => [name, { name, slots: { grass: entries } }])
  );
  return enc;
}

afterEach(() => {
  jest.restoreAllMocks();
});

// ─── Encounter rate from map properties ──────────────────────────────────────

function makeInitScene(properties = [], locationObjects = []) {
  return {
    game: { config: { debug: { console: { interactableShout: false } } } },
    findInteractions: jest.fn(() => []),
    config: {
      tilemap: {
        properties,
        getObjectLayer: jest.fn(layer =>
          layer === 'maps' && locationObjects.length > 0 ? { name: 'maps' } : null
        ),
        filterObjects: jest.fn((layer, fn) =>
          layer === 'maps' ? locationObjects.filter(fn) : []
        ),
      },
    },
  };
}

describe('encounter table from maps-layer location objects', () => {
  // Helper to build the Tiled list shape: a list of `encounterTable` class
  // wrappers, each `{ name, grass: [entry-pokemon wrappers], … }`.
  const wrapTable = (name, slot, entries) => [{
    propertytype: 'encounterTable', type: 'class',
    value: {
      name,
      [slot]: entries.map(value => ({ propertytype: 'encounter-pokemon', type: 'class', value })),
    },
  }];

  test('merges encounter tables from location objects into _encounterTable', () => {
    const locationObjects = [
      {
        type: 'location',
        name: 'Route1',
        properties: [{
          name: 'map-settings', type: 'class',
          value: {
            'encounter-table': wrapTable('ROUTE_1', 'grass', [
              { species: 'pidgey', rarity: 50, 'level-range-min': 2, 'level-range-max': 5 },
            ]),
          },
        }],
      },
      {
        type: 'location',
        name: 'Route2',
        properties: [{
          name: 'map-settings', type: 'class',
          value: {
            'encounter-table': wrapTable('ROUTE_2', 'grass', [
              { species: 'rattata', rarity: 50, 'level-range-min': 3, 'level-range-max': 5 },
            ]),
          },
        }],
      },
    ];
    const enc = new Encounter(makeInitScene([], locationObjects));
    enc.init();
    expect(enc._encounterTable).toHaveProperty('ROUTE_1');
    expect(enc._encounterTable).toHaveProperty('ROUTE_2');
    expect(enc._encounterTable.ROUTE_1.slots.grass[0].species).toBe('pidgey');
    expect(enc._encounterTable.ROUTE_2.slots.grass[0].species).toBe('rattata');
  });

  test('top-level encounter-table and location-object tables are merged', () => {
    const enc = new Encounter(makeInitScene(
      [{ name: 'map-settings', type: 'class', value: {
        'encounter-table': wrapTable('ZONE_A', 'grass', [
          { species: 'bulbasaur', rarity: 10, 'level-range-min': 5, 'level-range-max': 5 },
        ]),
      }}],
      [{
        type: 'location', name: 'Area',
        properties: [{ name: 'map-settings', type: 'class', value: {
          'encounter-table': wrapTable('ZONE_B', 'grass', [
            { species: 'charmander', rarity: 10, 'level-range-min': 5, 'level-range-max': 5 },
          ]),
        }}],
      }],
    ));
    enc.init();
    expect(enc._encounterTable).toHaveProperty('ZONE_A');
    expect(enc._encounterTable).toHaveProperty('ZONE_B');
  });
});

describe('encounter rate from map properties', () => {
  test('defaults to 10% when no encounter-rate map property is set', () => {
    const enc = new Encounter(makeInitScene());
    enc.init();
    expect(enc._encounterRate).toBe(0.1);
  });

  test('uses encounter-rate map property when set (25 → 0.25)', () => {
    const enc = new Encounter(makeInitScene([
      { name: 'encounter-rate', type: 'int', value: 25 },
    ]));
    enc.init();
    expect(enc._encounterRate).toBe(0.25);
  });

  test('reads encounter-rate from map-settings when present', () => {
    const enc = new Encounter(makeInitScene([
      { name: 'map-settings', type: 'class', value: { 'encounter-rate': 15 } },
    ]));
    enc.init();
    expect(enc._encounterRate).toBe(0.15);
  });
});

// ─── The battle-start payload ────────────────────────────────────────────────

describe('_buildWildBattle payload', () => {
  test('the wild Pokémon goes to wildBattle with its zone', () => {
    const battle = makeEncounter()._buildWildBattle(ZONE_TILE);
    expect(battle.battle.enemy.party[0]).toMatchObject({ species: 1, level: 5 });
    expect(battle.meta.zone).toBe(ZONE_TILE);
  });

  test('building the battle doesn\'t mark the Pokédex: the battle does, when the Pokémon appears', () => {
    makeEncounter()._buildWildBattle(ZONE_TILE);
    expect(store.state.pokedex.entries[1]?.seen).toBeFalsy();
  });
});

// ─── Encounter table level ranges ─────────────────────────────────────────────

describe('encounter table level ranges', () => {
  test('equal min/max always produces exactly that level', () => {
    const enc = makeEncounterWithTable({
      zone: [{ species: 'bulbasaur', rarity: 1, 'level-range-min': 5, 'level-range-max': 5 }],
    });
    for (let i = 0; i < 20; i++) {
      expect(enc._buildWildBattle({ tableId: 'zone' }).battle.enemy.party[0].level).toBe(5);
    }
  });

  test('min/max range produces a level within [min, max]', () => {
    const enc = makeEncounterWithTable({
      zone: [{ species: 'bulbasaur', rarity: 1, 'level-range-min': 3, 'level-range-max': 8 }],
    });
    for (let i = 0; i < 30; i++) {
      const level = enc._buildWildBattle({ tableId: 'zone' }).battle.enemy.party[0].level;
      expect(level).toBeGreaterThanOrEqual(3);
      expect(level).toBeLessThanOrEqual(8);
    }
  });
});

// ─── buildMovesFromLearnset ───────────────────────────────────────────────────

describe('buildMovesFromLearnset', () => {
  test('includes only moves learnable at or below the pokemon level', () => {
    // Bulbasaur learnset: tackle@1, growl@3, vine whip@7, synthesis@13
    // At level 10: tackle, growl, vine whip learnable; synthesis is not yet
    const enc = makeEncounterWithTable({
      zone: [{ species: 'bulbasaur', rarity: 1, 'level-range-min': 10, 'level-range-max': 10 }],
    });
    const moves = enc._buildWildBattle({ tableId: 'zone' }).battle.enemy.party[0].moves.map(m => m.name);
    expect(moves).toContain('vine whip');
    expect(moves).not.toContain('synthesis');
  });

  test('selects the most recently learned moves when learnable count exceeds 4', () => {
    // At level 15 all 4 Bulbasaur learnset moves are available; synthesis (level 13)
    // is the most recent and must be included
    const enc = makeEncounterWithTable({
      zone: [{ species: 'bulbasaur', rarity: 1, 'level-range-min': 15, 'level-range-max': 15 }],
    });
    const moves = enc._buildWildBattle({ tableId: 'zone' }).battle.enemy.party[0].moves.map(m => m.name);
    expect(moves).toContain('synthesis');
  });

  test('correctly assigns pp values from the move pool', () => {
    // vine whip has pp: 10 in the mock pool
    const enc = makeEncounterWithTable({
      zone: [{ species: 'bulbasaur', rarity: 1, 'level-range-min': 10, 'level-range-max': 10 }],
    });
    const moves = enc._buildWildBattle({ tableId: 'zone' }).battle.enemy.party[0].moves;
    const vineWhip = moves.find(m => m.name === 'vine whip');
    expect(vineWhip).toBeDefined();
    expect(vineWhip.pp).toEqual({ max: 10, current: 10 });
  });

  test('returns fewer than 4 moves when the learnset has fewer than 4 learnable entries', () => {
    // Charmander learnset has only 2 entries; at level 5 both are learnable
    const enc = makeEncounterWithTable({
      zone: [{ species: 'charmander', rarity: 1, 'level-range-min': 5, 'level-range-max': 5 }],
    });
    const moves = enc._buildWildBattle({ tableId: 'zone' }).battle.enemy.party[0].moves;
    expect(moves.length).toBeLessThanOrEqual(2);
  });

  test('falls back to 4 random pool moves when no learnset entry exists', () => {
    // Squirtle has no FRLG_LEARNSETS entry
    const enc = makeEncounterWithTable({
      zone: [{ species: 'squirtle', rarity: 1, 'level-range-min': 10, 'level-range-max': 10 }],
    });
    const moves = enc._buildWildBattle({ tableId: 'zone' }).battle.enemy.party[0].moves;
    expect(moves).toHaveLength(4);
    moves.forEach(m => {
      expect(m.pp).toHaveProperty('max');
      expect(m.pp).toHaveProperty('current');
    });
  });
});
