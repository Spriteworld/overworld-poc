import { normalize, validate } from './normalize.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** A command in Tiled's class-property shape. */
const tiled = (cmd, value = {}) => ({ type: 'class', propertytype: `cmd-${cmd}`, value });

/** A `branch` wrapper class as Tiled exports it inside parallel.branches. */
const tiledBranch = (commands) => ({ type: 'class', propertytype: 'branch', value: { commands } });

// ─── normalize ────────────────────────────────────────────────────────────────

describe('normalize', () => {
  describe('command shapes', () => {
    test('flat JSON commands pass through with their fields intact', () => {
      const out = normalize([{ cmd: 'text', text: 'Hi' }, { cmd: 'wait', duration: 10 }]);
      expect(out).toEqual([{ cmd: 'text', text: 'Hi' }, { cmd: 'wait', duration: 10 }]);
    });

    test('Tiled class commands are flattened to { cmd, ...value }', () => {
      expect(normalize([tiled('set_flag', { key: 'met_oak', value: true })]))
        .toEqual([{ cmd: 'set_flag', key: 'met_oak', value: true }]);
    });

    test('a Tiled class command with no value becomes a bare { cmd }', () => {
      expect(normalize([{ type: 'class', propertytype: 'cmd-bgm_stop' }])).toEqual([{ cmd: 'bgm_stop' }]);
    });

    test('class entries whose propertytype is not cmd-* are left alone', () => {
      const other = { type: 'class', propertytype: 'something-else', value: { a: 1 } };
      expect(normalize([other])).toEqual([other]);
    });

    test('non-object entries are passed through untouched', () => {
      expect(normalize([null, 'oops', 3])).toEqual([null, 'oops', 3]);
    });

    test('mixed flat and Tiled entries normalize to the same shape', () => {
      const out = normalize([{ cmd: 'enable_input' }, tiled('disable_input')]);
      expect(out.map(c => c.cmd)).toEqual(['enable_input', 'disable_input']);
    });
  });

  describe('nested branches', () => {
    test.each(['then', 'else', 'yes', 'no'])('normalizes the "%s" branch recursively', (key) => {
      const [out] = normalize([{ cmd: 'if_flag', key: 'k', [key]: [tiled('text', { text: 'deep' })] }]);
      expect(out[key]).toEqual([{ cmd: 'text', text: 'deep' }]);
    });

    test('normalizes branches inside a Tiled class command', () => {
      const [out] = normalize([tiled('yes_no', { text: 'Sure?', yes: [tiled('give_item', { item: 'potion' })] })]);
      expect(out).toEqual({ cmd: 'yes_no', text: 'Sure?', yes: [{ cmd: 'give_item', item: 'potion' }] });
    });

    test('normalizes several levels deep', () => {
      const [out] = normalize([{
        cmd: 'if_flag', key: 'a',
        then: [{ cmd: 'if_var', key: 'b', value: 1, else: [tiled('text', { text: 'x' })] }],
      }]);
      expect(out.then[0].else).toEqual([{ cmd: 'text', text: 'x' }]);
    });

    test('ignores branch keys that are not arrays', () => {
      const [out] = normalize([{ cmd: 'if_flag', key: 'a', then: 'not-an-array' }]);
      expect(out.then).toBe('not-an-array');
    });
  });

  describe('parallel.branches authoring shapes', () => {
    test('raw arrays of commands become normalized sub-scripts', () => {
      const [out] = normalize([{ cmd: 'parallel', branches: [[tiled('wait')], [{ cmd: 'text', text: 'a' }]] }]);
      expect(out.branches).toEqual([[{ cmd: 'wait' }], [{ cmd: 'text', text: 'a' }]]);
    });

    test('Tiled branch wrapper classes unwrap to their commands', () => {
      const [out] = normalize([{ cmd: 'parallel', branches: [tiledBranch([tiled('wait', { duration: 5 })])] }]);
      expect(out.branches).toEqual([[{ cmd: 'wait', duration: 5 }]]);
    });

    test('a Tiled branch wrapper without commands becomes an empty sub-script', () => {
      const [out] = normalize([{ cmd: 'parallel', branches: [{ type: 'class', propertytype: 'branch', value: {} }] }]);
      expect(out.branches).toEqual([[]]);
    });

    test('already-normalized { commands } wrappers unwrap to their commands', () => {
      const [out] = normalize([{ cmd: 'parallel', branches: [{ commands: [tiled('wait')] }] }]);
      expect(out.branches).toEqual([[{ cmd: 'wait' }]]);
    });

    test('single commands each become their own one-command branch', () => {
      const [out] = normalize([{ cmd: 'parallel', branches: [tiled('wait'), { cmd: 'text', text: 'b' }] }]);
      expect(out.branches).toEqual([[{ cmd: 'wait' }], [{ cmd: 'text', text: 'b' }]]);
    });

    test('parallel inside a Tiled class command is handled too', () => {
      const [out] = normalize([tiled('parallel', { branches: [tiledBranch([tiled('enable_input')])] })]);
      expect(out).toEqual({ cmd: 'parallel', branches: [[{ cmd: 'enable_input' }]] });
    });
  });
});

// ─── validate ─────────────────────────────────────────────────────────────────

describe('validate', () => {
  test('returns no warnings for well-formed known commands', () => {
    expect(validate([
      { cmd: 'text', text: 'Hi' },
      { cmd: 'set_flag', key: 'a' },
      { cmd: 'walk_to_char', character1: 'a', character2: 'b', side: 'left' },
      { cmd: 'open_shop' },
      { cmd: 'enable_input' },
    ])).toEqual([]);
  });

  test('warns about a missing cmd field', () => {
    expect(validate([{ text: 'Hi' }])).toEqual(['root[0]: missing "cmd" field']);
  });

  test('warns about unknown commands and skips their field checks', () => {
    expect(validate([{ cmd: 'dance' }])).toEqual(['root[0]: unknown command "dance"']);
  });

  test('warns once per missing required field', () => {
    expect(validate([{ cmd: 'walk_to_char', character1: 'a' }])).toEqual([
      'root[0] (walk_to_char): missing required field "character2"',
      'root[0] (walk_to_char): missing required field "side"',
    ]);
  });

  test('treats null as missing but accepts falsy values like 0, false and ""', () => {
    expect(validate([{ cmd: 'set_var', key: 'k', value: null }]))
      .toEqual(['root[0] (set_var): missing required field "value"']);
    expect(validate([
      { cmd: 'set_var', key: 'k', value: 0 },
      { cmd: 'set_var', key: 'k', value: false },
      { cmd: 'set_var', key: '', value: '' },
    ])).toEqual([]);
  });

  test('recurses into then/else/yes/no with a path to the nested command', () => {
    const warnings = validate([
      { cmd: 'if_flag', key: 'a', then: [{ cmd: 'nope' }], else: [{ cmd: 'text' }] },
      { cmd: 'yes_no', text: 'q', yes: [{}], no: [{ cmd: 'give_item' }] },
    ]);
    expect(warnings).toEqual([
      'root[0].then[0]: unknown command "nope"',
      'root[0].else[0] (text): missing required field "text"',
      'root[1].yes[0]: missing "cmd" field',
      'root[1].no[0] (give_item): missing required field "item"',
    ]);
  });

  test('recurses into parallel branches that are arrays', () => {
    const warnings = validate([{ cmd: 'parallel', branches: [[{ cmd: 'wait' }], [{ cmd: 'bogus' }]] }]);
    expect(warnings).toEqual(['root[0].branches[1][0]: unknown command "bogus"']);
  });

  test('ignores parallel branches that are not arrays (un-normalized wrappers)', () => {
    expect(validate([{ cmd: 'parallel', branches: [{ commands: [{ cmd: 'bogus' }] }] }])).toEqual([]);
  });

  test('uses the supplied path prefix in warning locations', () => {
    expect(validate([{ cmd: 'bogus' }], 'npc.script')).toEqual(['npc.script[0]: unknown command "bogus"']);
  });

  test('validates normalized Tiled output', () => {
    expect(validate(normalize([tiled('give_item', {})])))
      .toEqual(['root[0] (give_item): missing required field "item"']);
  });

  test('accepts warp_to_variant with a variant, including a blank one (the base map)', () => {
    expect(validate([
      { cmd: 'warp_to_variant', variant: 'night' },
      { cmd: 'warp_to_variant', variant: '' },
    ])).toEqual([]);
    expect(validate(normalize([tiled('warp_to_variant', { variant: '' })]))).toEqual([]);
  });

  test('warns about a warp_to_variant without a variant', () => {
    expect(validate([{ cmd: 'warp_to_variant' }]))
      .toEqual(['root[0] (warp_to_variant): missing required field "variant"']);
  });

  test('accepts flock (a handler in commands/spawn.js)', () => {
    expect(validate([{ cmd: 'flock', species: 'pidgey' }])).toEqual([]);
  });
});
