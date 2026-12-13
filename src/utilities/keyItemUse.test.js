jest.mock('../store/index.js', () => ({
  __esModule: true,
  default: { state: { game: { gameFlags: {} } }, commit: jest.fn() },
}));
jest.mock('../data/gameState.js', () => ({ gameState: { playerTile: { x: 3, y: 4 } } }));
jest.mock('./townMapScreen.js', () => ({ openTownMap: jest.fn(() => Promise.resolve(true)) }));

import { Items, BaseItem } from '@spriteworld/data';
import store from '../store/index.js';
import { registerItemDefs, NOT_THE_TIME } from '../data/itemDefs.js';
import { openTownMap } from './townMapScreen.js';
import { fieldFor, useKeyItem } from './keyItemUse.js';

registerItemDefs({
  items: [Items.Bicycle, Items.TownMap, Items.HM03Surf, Items.PokeFlute].map(cls => ({ instance: new cls() }))
    .concat({ instance: new BaseItem({ id: 'ss_ticket', name: 'S.S. Ticket', category: 'key' }) }),
});

const STATES = { IDLE: 'idle', BIKE: 'bike', SURF: 'surf' };

/** OverworldUI on a map with a player: what it emits, and the timers it runs at once. */
function makeUi({ inside = false, canBike = true, state = 'idle', surfable = false, hopping = false, itemScript = false, player = true } = {}) {
  const emitted = [];
  const sm = { currentState: { name: state }, setState: jest.fn(s => { sm.currentState = { name: s }; }) };
  const map = {
    config: { inside },
    getMapFlag: (k) => (k === 'can_bike' ? canBike : undefined),
    mapPlugins: {
      player: player ? { player: {
        stateMachine: sm, stateDef: STATES, _isHopping: hopping,
        getPosInFacingDirection: () => ({ x: 1, y: 2 }),
        canSurfOnto: jest.fn((x, y) => surfable && x === 1 && y === 2),
      } } : null,
      script: { useItem: jest.fn(() => itemScript) },
    },
  };
  const ui = {
    registry: { get: (k) => (k === 'map' ? 'Somewhere' : undefined) },
    scene: { get: () => map },
    time: { delayedCall: jest.fn((ms, cb) => cb()) },
    game: { events: { emit: (...a) => emitted.push(a) } },
    toast: { showMessage: jest.fn() },
  };
  return { ui, map, sm, emitted, texts: () => emitted.filter(e => e[0] === 'textbox-changedata').map(e => e[1]) };
}

beforeEach(() => {
  store.state.game.gameFlags = {};
  jest.clearAllMocks();
});

describe('useKeyItem: the item\'s own onUse', () => {
  test('the Bicycle outdoors: on the bike (the BIKE state sets onBike), nothing said', () => {
    const { ui, sm, texts } = makeUi();
    useKeyItem(ui, 'bicycle');
    expect(sm.setState).toHaveBeenCalledWith('bike');
    expect(texts()).toEqual([]);
  });

  test('the Bicycle while surfing: no bike on the water', () => {
    const { ui, sm, texts } = makeUi({ state: 'surf' });
    useKeyItem(ui, 'bicycle');
    expect(sm.setState).not.toHaveBeenCalled();
    expect(texts()).toEqual([NOT_THE_TIME]);
  });

  test('the Bicycle indoors: Oak says it isn\'t the time', () => {
    const { ui, sm, texts } = makeUi({ inside: true });
    useKeyItem(ui, 'Bicycle');
    expect(sm.setState).not.toHaveBeenCalled();
    expect(texts()).toEqual([NOT_THE_TIME]);
  });

  test('Surf onto the water ahead, and not without has_surf', () => {
    const on = makeUi({ surfable: true });
    useKeyItem(on.ui, 'hm03_surf');
    expect(on.texts()).toEqual([NOT_THE_TIME]);

    store.state.game.gameFlags = { has_surf: true };
    const surf = makeUi({ surfable: true });
    useKeyItem(surf.ui, 'hm03_surf');
    expect(surf.map.mapPlugins.player.player.canSurfOnto).toHaveBeenCalledWith(1, 2); // the tile ahead
    expect(surf.sm.setState).toHaveBeenCalledWith('surf');
    expect(store.commit).toHaveBeenCalledWith('game/SET_ON_SURF', true);
    expect(surf.texts()).toEqual([]);
  });

  test.each([
    ['nothing to surf onto ahead (land, a house, a rock, a swimmer)', {}],
    ['already surfing (no stopping on the water)', { surfable: true, state: 'surf' }],
    ['mid-hop', { surfable: true, hopping: true }],
  ])('Surf with %s: Oak\'s line', (_, over) => {
    store.state.game.gameFlags = { has_surf: true };
    const { ui, sm, texts } = makeUi(over);
    useKeyItem(ui, 'hm03_surf');
    expect(sm.setState).not.toHaveBeenCalled();
    expect(texts()).toEqual([NOT_THE_TIME]);
  });

  test('the Town Map opens on the player\'s square', () => {
    const { ui, texts } = makeUi();
    useKeyItem(ui, 'town_map');
    expect(openTownMap).toHaveBeenCalledWith(ui, { map: 'Somewhere', x: 3, y: 4 }, undefined);
    expect(texts()).toEqual([]);
  });
});

describe('useKeyItem: an item with no onUse does what the map says', () => {
  test('the Poké Flute by a Snorlax runs the map\'s item script', () => {
    const { ui, map, texts } = makeUi({ itemScript: true });
    useKeyItem(ui, 'poke_flute');
    expect(map.mapPlugins.script.useItem).toHaveBeenCalledWith('poke_flute');
    expect(texts()).toEqual([]);
  });

  test('with no script here (the S.S. Ticket anywhere), Oak says it isn\'t the time', () => {
    const { ui, map, texts } = makeUi();
    useKeyItem(ui, 'ss_ticket');
    expect(map.mapPlugins.script.useItem).toHaveBeenCalledWith('ss_ticket');
    expect(texts()).toEqual([NOT_THE_TIME]);
  });

  test('Oak\'s line waits a tick (the bag closes the pause menu after asking)', () => {
    const { ui, texts } = makeUi();
    ui.time.delayedCall.mockImplementation(() => {});
    useKeyItem(ui, 'ss_ticket');
    expect(ui.time.delayedCall).toHaveBeenCalledWith(0, expect.any(Function));
    expect(texts()).toEqual([]);
  });
});

test('no player on the map: nothing happens', () => {
  const { ui, texts } = makeUi({ player: false });
  expect(fieldFor(ui)).toBeNull();
  useKeyItem(ui, 'ss_ticket');
  expect(texts()).toEqual([]);
});
