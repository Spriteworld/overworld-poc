import { paginate } from './textbox.js';

jest.mock('./InputManager.js', () => ({ getInputManager: () => null, Action: {} }));
jest.mock('../store/index.js', () => ({ state: {}, getters: {} }));
jest.mock('@spriteworld/battle', () => ({ Window: class {} }));

// One word-wrapped line per `|`, as if the box were that narrow.
const wrap = line => (line === '' ? [] : line.split('|'));

describe('paginate', () => {
  it('fills pages two lines at a time', () => {
    expect(paginate('a\nb\nc', wrap)).toEqual(['a\nb', 'c']);
  });

  it('counts word-wrapped lines', () => {
    expect(paginate('a|b|c', wrap)).toEqual(['a\nb', 'c']);
  });

  it('starts a new page at a blank line, on its top line', () => {
    // FRLG's "…for my / girlfriend. \p I guess…": three lines before the break used to leave
    // the next page as a blank line over "I guess…".
    expect(paginate('one\ntwo\nthree\n\nfour\nfive', wrap)).toEqual(['one\ntwo', 'three', 'four\nfive']);
    expect(paginate('Hehehe!\n\nThe slots\nbig-time!', wrap)).toEqual(['Hehehe!', 'The slots\nbig-time!']);
  });

  it('ignores leading, trailing and repeated blank lines', () => {
    expect(paginate('\nRoute 1\n', wrap)).toEqual(['Route 1']);
    expect(paginate('a\n\n\n\nb', wrap)).toEqual(['a', 'b']);
  });

  it('gives one empty page for no text', () => {
    expect(paginate('', wrap)).toEqual(['']);
  });
});
