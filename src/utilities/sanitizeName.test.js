import { sanitizeName, MAX_NAME_LEN } from './sanitizeName.js';

describe('sanitizeName', () => {
  it('keeps an ordinary name', () => {
    expect(sanitizeName('Sparky')).toBe('Sparky');
    expect(sanitizeName("Mr. Mime-2")).toBe('Mr. Mime-2');
    expect(sanitizeName('NIDORAN♀')).toBe('NIDORAN♀');
    expect(sanitizeName('Flabébé')).toBe('Flabébé');
  });

  it('trims and collapses whitespace, newlines and tabs included', () => {
    expect(sanitizeName('  Big \n\t Guy  ')).toBe('Big Guy');
  });

  it('removes placeholder braces so a name cannot inject text tokens', () => {
    expect(sanitizeName('{player}')).toBe('player');
    expect(sanitizeName('a{rival}b')).toBe('arivalb');
  });

  it('removes markup, control, zero-width and bidi characters', () => {
    expect(sanitizeName('<b>Hi</b>')).toBe('bHib');
    expect(sanitizeName('A\u0000B\u0007C')).toBe('ABC');
    expect(sanitizeName('Ze​ro‮X')).toBe('ZeroX');
    expect(sanitizeName('back\\slash`$')).toBe('backslash');
  });

  it('removes stacked combining marks and emoji', () => {
    expect(sanitizeName('Z̶̷̸à́̂p')).toBe('Zàp');
    expect(sanitizeName('Pika🔥⚡')).toBe('Pika');
  });

  it('folds full-width letters and curly apostrophes', () => {
    expect(sanitizeName('ＡＢＣ')).toBe('ABC');
    expect(sanitizeName('Farfetch’d')).toBe("Farfetch'd");
  });

  it(`cuts to ${MAX_NAME_LEN} characters, or the given limit, without a trailing space`, () => {
    expect(sanitizeName('ABCDEFGHIJKLMNOP')).toBe('ABCDEFGHIJ');
    expect(sanitizeName('ABCDEFGHI JK')).toBe('ABCDEFGHI');
    expect(sanitizeName('ABCDEFG', 3)).toBe('ABC');
  });

  it('gives an empty string when nothing usable is left', () => {
    expect(sanitizeName('   ')).toBe('');
    expect(sanitizeName('{}<>')).toBe('');
    expect(sanitizeName('🔥🔥')).toBe('');
    expect(sanitizeName(null)).toBe('');
    expect(sanitizeName(undefined)).toBe('');
    expect(sanitizeName(42)).toBe('');
  });
});
