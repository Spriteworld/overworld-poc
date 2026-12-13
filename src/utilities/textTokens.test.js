import store from '../store/index.js';
import { setGameDef } from '@Data/gameDef.js';
import { expandText, expandPages } from './textTokens.js';

beforeEach(() => {
  setGameDef({});
  store.state.game.playerName = 'Ash';
  store.state.game.rivalName  = 'Gary';
});

describe('expandText', () => {
  test('fills in the saved player and rival names', () => {
    expect(expandText('{rival}: Smell ya later, {PLAYER}!')).toBe('Gary: Smell ya later, Ash!');
  });

  test('reads the names when called, so a rename shows straight away', () => {
    store.state.game.rivalName = 'Blue';
    expect(expandText('{rival}')).toBe('Blue');
  });

  test('a name with $ is put in as written', () => {
    store.state.game.rivalName = 'Mr$&';
    expect(expandText('{rival}')).toBe('Mr$&');
  });

  test('{e} and {E} become é and É', () => {
    expect(expandText('POK{e}MON POK{E}MON')).toBe('POKéMON POKÉMON');
  });

  test('{species:N} is the species name in capitals', () => {
    expect(expandText('a wild {species:25}')).toBe('a wild PIKACHU');
  });

  test('anything but a string is returned as is', () => {
    expect(expandText(undefined)).toBeUndefined();
    expect(expandText(null)).toBeNull();
  });
});

describe('expandPages', () => {
  test('expands each page', () => {
    expect(expandPages(['{rival}!', 'POK{e}MON'])).toEqual(['Gary!', 'POKéMON']);
    expect(expandPages('{player}')).toBe('Ash');
  });
});
