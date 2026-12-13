jest.mock('../store/index.js', () => ({
  __esModule: true,
  default: { state: { party: { list: [], box: [] }, game: {} }, commit: jest.fn() },
}));

const prompts = [];
jest.mock('./ChoicePrompt.js', () => ({
  __esModule: true,
  default: jest.fn(function ChoicePrompt(scene, choices, onChoice) { prompts.push({ choices, onChoice }); }),
}));

jest.mock('./textTokens.js', () => ({
  expandText: jest.fn(t => t.replace(/\{species:(\d+)\}/g, (_, id) => ({ 1: 'BULBASAUR', 25: 'PIKACHU' })[id])),
}));

jest.mock('./monInfo.js', () => ({
  monIsShiny: jest.fn(() => false),
  genderSymbol: jest.fn(mon => (mon.species === 25 ? '♂' : '')),
}));

jest.mock('./namingScreen.js', () => ({
  openNamingScreen: jest.fn(async () => null),
  namingScreenAvailable: jest.fn(() => false),
}));

import Phaser from 'phaser';
import store from '../store/index.js';
import { askNickname, askNicknames } from './nicknamePrompt.js';
import { openNamingScreen, namingScreenAvailable } from './namingScreen.js';

/** Let the name prompt's promise settle. */
const flush = () => new Promise(r => setTimeout(r, 0));

function makeScene() {
  const events = new Phaser.Events.EventEmitter();
  const shown = [];
  // Stand-in text box: shows the text, then says it is ready (as textbox.js does on the last page).
  events.on('textbox-changedata', (text) => { shown.push(text); events.emit('textbox-ready'); });
  return { scene: { game: { events } }, events, shown };
}

beforeEach(() => {
  prompts.length = 0;
  store.commit.mockClear();
  store.state.party.list = [{ pid: 1, species: 25, nickname: null }];
  store.state.party.box  = [{ pid: 2, species: 1, nickname: null }];
});

describe('askNickname', () => {
  it('asks in the text box (the species left for the text box to fill in) with YES/NO', () => {
    const { scene, shown } = makeScene();
    const done = jest.fn();
    askNickname(scene, 1, done, { ask: jest.fn() });
    expect(shown).toEqual(['Do you want to give a nickname to {species:25}?']);
    expect(prompts).toHaveLength(1);
    expect(prompts[0].choices).toEqual(['YES', 'NO']);
    expect(done).not.toHaveBeenCalled();
  });

  it('keeps the text box open for the choice, and closes it once chosen', () => {
    const { scene, events } = makeScene();
    const intercepted = jest.fn();
    const closed = jest.fn();
    events.on('textbox-intercept', intercepted);
    events.on('textbox-disable', closed);
    askNickname(scene, 1, jest.fn(), { ask: jest.fn() });
    expect(intercepted).toHaveBeenCalledTimes(1);
    expect(closed).not.toHaveBeenCalled();
    prompts[0].onChoice(1);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('YES asks for the name on the naming screen and gives it to the Pokémon', async () => {
    const { scene } = makeScene();
    const done = jest.fn();
    const ask = jest.fn(async () => 'Sparky');
    askNickname(scene, 1, done, { ask });
    prompts[0].onChoice(0);
    expect(ask).toHaveBeenCalledWith(scene, {
      title: "PIKACHU's nickname?", maxChars: 10, initial: '', mon: { species: 25, shiny: false, gender: '♂' },
    });
    expect(done).not.toHaveBeenCalled();
    await flush();
    expect(store.commit).toHaveBeenCalledWith('party/SET_NICKNAME', { pid: 1, nickname: 'Sparky' });
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('works for a Pokémon sent to the box', async () => {
    const { scene } = makeScene();
    askNickname(scene, 2, jest.fn(), { ask: () => 'Leafy' });
    prompts[0].onChoice(0);
    await flush();
    expect(store.commit).toHaveBeenCalledWith('party/SET_NICKNAME', { pid: 2, nickname: 'Leafy' });
  });

  it('NO, or leaving the name blank, leaves the Pokémon unnamed', async () => {
    const { scene } = makeScene();
    const ask = jest.fn(async () => null);
    const done = jest.fn();
    askNickname(scene, 1, done, { ask });
    prompts[0].onChoice(1);
    expect(ask).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(1);
    askNickname(scene, 1, done, { ask });
    prompts[1].onChoice(0);
    await flush();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(store.commit).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(2);
  });

  it('finishes straight away for an unknown Pokémon', () => {
    const { scene, shown } = makeScene();
    const done = jest.fn();
    askNickname(scene, 99, done);
    expect(done).toHaveBeenCalledTimes(1);
    expect(shown).toEqual([]);
  });
});

describe('askNickname: the Nickname option', () => {
  afterEach(() => { delete store.state.game.nicknameMode; });

  it("'off' asks nothing and goes straight on", () => {
    const { scene, shown } = makeScene();
    const done = jest.fn();
    const ask = jest.fn();
    askNickname(scene, 1, done, { ask, mode: 'off' });
    expect(shown).toEqual([]);
    expect(prompts).toHaveLength(0);
    expect(ask).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('follows the stored option when no mode is passed', () => {
    store.state.game.nicknameMode = 'off';
    const { scene, shown } = makeScene();
    const done = jest.fn();
    askNickname(scene, 1, done, { ask: jest.fn() });
    expect(shown).toEqual([]);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("'always' skips YES/NO and asks for the name at once", async () => {
    const { scene, shown, events } = makeScene();
    const closed = jest.fn();
    events.on('textbox-disable', closed);
    const done = jest.fn();
    askNickname(scene, 1, done, { ask: () => 'Sparky', mode: 'always' });
    expect(shown).toEqual(['Give a nickname to {species:25}.']);
    expect(prompts).toHaveLength(0);
    expect(closed).toHaveBeenCalledTimes(1);
    await flush();
    expect(store.commit).toHaveBeenCalledWith('party/SET_NICKNAME', { pid: 1, nickname: 'Sparky' });
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("'always' asks again until a name is given", async () => {
    const { scene } = makeScene();
    const answers = [null, '   ', 'Sparky'];
    const ask = jest.fn(async () => answers.shift());
    const done = jest.fn();
    askNickname(scene, 1, done, { ask, mode: 'always' });
    await flush();
    expect(ask).toHaveBeenCalledTimes(3);
    expect(done).toHaveBeenCalledTimes(1);
    expect(store.commit).toHaveBeenCalledTimes(1);
    expect(store.commit).toHaveBeenCalledWith('party/SET_NICKNAME', { pid: 1, nickname: 'Sparky' });
  });

  it("'always' goes on without a name when the game has no naming screen", async () => {
    const { scene } = makeScene();
    const done = jest.fn();
    askNickname(scene, 1, done, { mode: 'always' });
    await flush();
    expect(namingScreenAvailable).toHaveBeenCalledWith(scene);
    expect(openNamingScreen).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('carries on if asking fails', async () => {
    const { scene } = makeScene();
    const done = jest.fn();
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    askNickname(scene, 1, done, { ask: async () => { throw new Error('boom'); } });
    prompts[0].onChoice(0);
    await flush();
    expect(done).toHaveBeenCalledTimes(1);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('askNicknames', () => {
  it('asks for each Pokémon in turn, then finishes', () => {
    const { scene, shown } = makeScene();
    const done = jest.fn();
    askNicknames(scene, [1, 2], done, { ask: () => null });
    expect(shown).toHaveLength(1);
    prompts[0].onChoice(1);
    expect(shown).toEqual(['Do you want to give a nickname to {species:25}?', 'Do you want to give a nickname to {species:1}?']);
    expect(done).not.toHaveBeenCalled();
    prompts[1].onChoice(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('finishes straight away with nothing to ask', () => {
    const done = jest.fn();
    askNicknames(makeScene().scene, [], done);
    expect(done).toHaveBeenCalledTimes(1);
  });
});
