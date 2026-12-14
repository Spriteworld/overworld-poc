import store from '../../store/index.js';
import { gameState } from '@Data/gameState.js';
import { questsEnabled } from '@Data/gameDef.js';
import { registerQuests } from '../../quests/registry.js';
import { ON_TABS } from './TabCursor.js';
import QuestLogScreen, { questLogRows, questLogShown, rewardText, progressText, LOG_TABS } from './QuestLogScreen.js';
import { trackerRouteGroups, trackerProgress, trackerPlaceLabel, trackerSections, liveMapJson } from './QuestTracker.js';

jest.mock('../../store/index.js', () => {
  const { makeQuestStore } = require('../../testing/questStore.js');
  return { __esModule: true, default: makeQuestStore() };
});
jest.mock('@Data/gameDef.js', () => ({ getGameDef: () => ({}), questsEnabled: jest.fn(() => true) }));
jest.mock('@Data/gameState.js', () => ({
  gameState: { game: { gameFlags: {} }, currentMap: 'Route9', playerTile: { x: 1, y: 1 } },
}));
jest.mock('@Data/dex.js', () => ({
  getDex: () => ({
    resolve: name => ({ pidgey: 16, rattata: 19 })[String(name).toLowerCase()] ?? null,
    has: id => id === 16 || id === 19,
    getEntry: id => ({ name: id === 16 ? 'Pidgey' : 'Rattata' }),
  }),
}));
jest.mock('@/worlds/registry.js', () => ({
  TOWN_MAPS: [],
  MAP_REGISTRY: {
    Route9: {
      tilewidth: 32, tileheight: 32, layers: [],
      properties: [{ name: 'map-settings', type: 'class', value: { 'encounter-table': [{
        propertytype: 'encounterTable', type: 'class',
        value: { name: 'GRASS', grass: ['pidgey', 'rattata'].map(species => ({ propertytype: 'encounter-pokemon', type: 'class', value: { species, rarity: 1 } })) },
      }] } }],
    },
  },
}));
jest.mock('@Scenes', () => ({}));

registerQuests([
  {
    id: 'parcel', name: 'The Parcel', category: 'story', summary: 'Take it to the lab.',
    stages: [{ text: 'Bring it.', objectives: [{ kind: 'money', amount: 500 }] }],
  },
  { id: 'abra', name: 'Show an Abra', stages: [{ text: 'Show one.', objectives: [{ kind: 'show_pokemon' }] }] },
  { id: 'cut', name: 'Cut', stages: [{ text: 'Cut.' }] },
  { id: 'surf', name: 'Surf', stages: [{ text: 'Surf.' }] },
  { id: 'done1', name: 'Finished', category: 'trade', stages: [{ text: 'x' }], rewards: { money: 1500 } },
  { id: 'lost', name: 'Lost', stages: [{ text: 'x' }] },
]);

/** A pause menu that draws nothing. */
const pauseMenu = () => ({ _clearSubTexts: jest.fn(), reg: o => o, scene: {}, theme: {} });

function screen() {
  const log = new QuestLogScreen(pauseMenu());
  log.build = jest.fn();
  return log;
}

beforeEach(() => {
  store.commit('quests/RESET');
  store.state.game.money = 0;
  questsEnabled.mockReturnValue(true);
  gameState.game.gameFlags = {};
});

describe('questLogRows', () => {
  test('ACCEPTED lists active quests newest first; COMPLETED the finished ones, failed and repeated marked', () => {
    store.commit('quests/START', { id: 'parcel' });
    store.commit('quests/START', { id: 'abra' });
    store.commit('quests/START', { id: 'done1' });
    store.commit('quests/COMPLETE', { id: 'done1', stages: 1 });
    store.commit('quests/START', { id: 'done1' });
    store.commit('quests/COMPLETE', { id: 'done1', stages: 1 });
    store.commit('quests/START', { id: 'lost' });
    store.commit('quests/FAIL', { id: 'lost' });
    store.commit('quests/TRACK', 'parcel');

    const accepted = questLogRows(0);
    expect(accepted.map(r => r.id)).toEqual(['abra', 'parcel']);
    expect(accepted.map(r => r.detail)).toEqual(['SIDE', 'STORY']);
    expect(accepted.find(r => r.id === 'parcel').tracked).toBe(true);

    const completed = questLogRows(1);
    expect(completed.map(r => [r.id, r.detail, r.failed])).toEqual([['lost', 'FAILED', true], ['done1', '×2', false]]);
  });

  test('rewards and progress read as words', () => {
    expect(rewardText({ money: 1500 })).toBe('$1,500');
    expect(rewardText({})).toBe('');
    expect(progressText({ progress: 2, goal: 5, done: false })).toBe('2/5');
    expect(progressText({ progress: 1, goal: 1, done: true })).toBe('DONE');
    expect(progressText({ progress: 0, goal: 1, done: false })).toBe('');
  });
});

describe('QuestLogScreen', () => {
  test('opens on ACCEPTED with the cursor on the first quest, or on the strip with none', () => {
    const log = screen();
    log.reset();
    expect(log.tabs.cursor).toBe(ON_TABS);
    store.commit('quests/START', { id: 'parcel' });
    log.reset();
    expect([log.tabs.tab, log.tabs.cursor, log.detail]).toEqual([0, 0, null]);
    expect(LOG_TABS.every(t => t.help && t.empty)).toBe(true);
  });

  test('◄► change the tab from the list; A opens a quest and B goes back to the list', () => {
    store.commit('quests/START', { id: 'parcel' });
    const log = screen();
    log.reset();
    log.tabNav(1);
    expect(log.tabs.tab).toBe(1);
    expect(log.tabs.cursor).toBe(ON_TABS); // COMPLETED has nothing
    log.tabNav(1);
    expect([log.tabs.tab, log.tabs.cursor]).toEqual([0, ON_TABS]); // on the strip ◄► keep to it
    log.confirm();
    expect([log.tabs.cursor, log.detail]).toEqual([0, null]); // A on the strip goes into the tab
    log.confirm();
    expect(log.detail).toBe('parcel');
    log.nav(1);
    log.tabNav(1);
    expect([log.tabs.tab, log.detail]).toEqual([0, 'parcel']); // ▲▼◄► do nothing on a quest's page
    expect(log.back()).toBe(true);
    expect(log.detail).toBe(null);
    expect(log.back()).toBe(false); // on the list B is the menu's: back to the main menu
  });

  test('A on an accepted quest\'s page pins it to the tracker and unpins it; a full tracker says so', () => {
    for (const id of ['parcel', 'abra', 'cut', 'surf']) store.commit('quests/START', { id });
    for (const id of ['abra', 'cut', 'surf']) store.commit('quests/TRACK', id);
    const log = screen();
    log.reset();
    const parcel = questLogRows(0).findIndex(r => r.id === 'parcel');
    log.tabs.cursor = parcel;
    log.confirm(); // its page
    log.confirm(); // three pinned already
    expect(store.state.quests.tracked).not.toContain('parcel');
    expect(log._note).toMatch(/Only 3 quests/);
    store.commit('quests/UNTRACK', 'surf');
    log.confirm();
    expect(store.state.quests.tracked).toContain('parcel');
    log.confirm();
    expect(store.state.quests.tracked).not.toContain('parcel');
  });
});

describe('the menu\'s QUEST LOG entry', () => {
  test('shows once a quest is accepted, and never with quests switched off', () => {
    expect(questLogShown()).toBe(false);
    store.commit('quests/START', { id: 'parcel' });
    expect(questLogShown()).toBe(true);
    questsEnabled.mockReturnValueOnce(false);
    expect(questLogShown()).toBe(false);
  });
});

describe('QuestTracker', () => {
  test('the route\'s species, every one unseen without the POKéDEX', () => {
    store.state.pokedex.entries = { 16: { seen: true, caught: true } };
    const cells = () => trackerRouteGroups().flatMap(g => g.cells.map(c => [g.label, c.species, c.seen, c.caught]));
    expect(cells()).toEqual([['GRASS', 'pidgey', false, false], ['GRASS', 'rattata', false, false]]);
    gameState.game.gameFlags = { has_pokedex: true };
    expect(cells()).toEqual([['GRASS', 'pidgey', true, true], ['GRASS', 'rattata', false, false]]);
  });

  test('a merged world map reads the tables of the location under the player from its live tilemap', () => {
    const table = species => [{ propertytype: 'encounterTable', type: 'class', value: { name: species.toUpperCase(),
      grass: [{ propertytype: 'encounter-pokemon', type: 'class', value: { species, rarity: 1 } }] } }];
    const location = (name, x, species) => ({ name, type: 'location', x, y: 0, width: 320, height: 320,
      properties: [{ name: 'map-settings', type: 'class', value: { 'encounter-table': table(species) } }] });
    const mapScene = { config: { tilemap: { tileWidth: 32, tileHeight: 32, properties: [],
      objects: [{ name: 'maps', objects: [location('Route1', 0, 'pidgey'), location('Route22', 320, 'rattata')] }] } } };
    const json = liveMapJson(mapScene);
    expect(liveMapJson({})).toBeNull();
    gameState.playerTile = { x: 12, y: 3 };
    expect(trackerRouteGroups('KantoWorld', json).flatMap(g => g.cells.map(c => c.species))).toEqual(['rattata']);
    gameState.playerTile = { x: 1, y: 1 };
    expect(trackerRouteGroups('KantoWorld', json).flatMap(g => g.cells.map(c => c.species))).toEqual(['pidgey']);
  });

  test('the wild POKéMON show only where there are some, and quests only with some on the go', () => {
    expect(trackerSections([], [])).toEqual({ route: false, quests: false });
    store.commit('quests/START', { id: 'parcel' });
    const rows = store.getters['quests/trackerQuests'];
    expect(trackerSections(trackerRouteGroups(), rows)).toEqual({ route: true, quests: true });
    questsEnabled.mockReturnValueOnce(false);
    expect(trackerSections([], rows)).toEqual({ route: false, quests: false });
  });

  test('without a Town Map the location is the scene\'s place name', () => {
    expect(trackerPlaceLabel('Route9')).toBe('ROUTE 9');
  });

  test('a quest row\'s progress is its first unfinished objective\'s count', () => {
    store.commit('quests/START', { id: 'parcel' });
    store.state.game.money = 120;
    expect(trackerProgress('parcel')).toBe('120/500');
    store.state.game.money = 600;
    expect(trackerProgress('parcel')).toBe('');
    expect(trackerProgress('cut')).toBe('');
  });
});
