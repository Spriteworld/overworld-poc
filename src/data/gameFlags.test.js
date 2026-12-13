// Game flag defaults: the base flags, with each registered world's flags (registerWorld({ flags })) over them.
let flagsModule;
beforeEach(() => {
  jest.isolateModules(() => { flagsModule = require('./gameFlags.js'); });
});

describe('defaultGameFlags', () => {
  test('is the base flags while no world has registered any', () => {
    expect(flagsModule.defaultGameFlags()).toEqual(flagsModule.default);
  });

  test('adds a world\'s flags and lets them override the base', () => {
    flagsModule.registerWorldFlags({ has_boulderbadge: false, has_bike: false });
    const flags = flagsModule.defaultGameFlags();
    expect(flags.has_boulderbadge).toBe(false);
    expect(flags.has_bike).toBe(false);
    expect(flags.has_pokedex).toBe(flagsModule.default.has_pokedex);
  });

  test('a later world wins', () => {
    flagsModule.registerWorldFlags({ visited_pallet: true });
    flagsModule.registerWorldFlags({ visited_pallet: false });
    expect(flagsModule.defaultGameFlags().visited_pallet).toBe(false);
  });

  test('returns a fresh object each time', () => {
    const a = flagsModule.defaultGameFlags();
    a.has_pokedex = 'changed';
    expect(flagsModule.defaultGameFlags().has_pokedex).toBe(flagsModule.default.has_pokedex);
  });
});

describe('game/RESET', () => {
  test('starts a new game with the registered world\'s flags', () => {
    jest.isolateModules(() => {
      const { registerWorldFlags } = require('./gameFlags.js');
      const { WORLD_GAME_DEFS } = require('@/worlds/registry.js');
      WORLD_GAME_DEFS.test = { id: 'test', startScene: 'TestStart', startTile: { x: 0, y: 0 } };
      const game = require('@/store/modules/game.js').default;
      registerWorldFlags({ route12_snorlax: false, has_running_shoes: false });
      const state = game.state();
      game.mutations.RESET(state);
      expect(state.gameFlags).toMatchObject({ route12_snorlax: false, has_running_shoes: false });
    });
  });
});
