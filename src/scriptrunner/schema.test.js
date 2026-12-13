// The script commands the game runs must match the ones map authors can pick: the classes and the
// `command-list` enum in worlds/_base/tileset/objecttypes.json and in spriteworld.tiled-project
// (Tiled drops the class name of a type the project doesn't define). The world editor checks its
// own picker against objecttypes.json (worldeditor's utils/commandMeta.test.js).
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { KNOWN_COMMANDS } from './normalize.js';
import { HANDLERS } from './index.js';

const ROOT = resolve(__dirname, '../..');
const SCHEMAS = {
  'objecttypes.json':          () => JSON.parse(readFileSync(resolve(ROOT, 'worlds/_base/tileset/objecttypes.json'), 'utf8')),
  'spriteworld.tiled-project': () => JSON.parse(readFileSync(resolve(ROOT, 'spriteworld.tiled-project'), 'utf8')).propertyTypes,
};

// Known gaps, kept so that anything new is caught. Fix them by removing the entry here.
const NO_CLASS   = ['look'];      // authored as cmd-look-npc, which the game runs as look-npc
const NOT_IN_ENUM = ['look-npc'];
const NOT_IN_GAME = ['flag'];     // cmd-flag: the game rejects it as an unknown command
const ALIASES     = ['cmd-flag', 'cmd-look-npc']; // their cmd field defaults to set_flag / look

test('every command the game validates has a handler, and the reverse', () => {
  expect(Object.keys(HANDLERS).sort()).toEqual([...KNOWN_COMMANDS].sort());
});

describe.each(Object.keys(SCHEMAS))('%s', (file) => {
  const types = SCHEMAS[file]();
  const classes = types.filter(t => t.type === 'class' && t.name.startsWith('cmd-')).map(t => t.name.slice(4));
  const enumValues = types.find(t => t.name === 'command-list').values;

  test('has a cmd-<name> class for every game command', () => {
    expect([...KNOWN_COMMANDS].filter(c => !classes.includes(c))).toEqual(NO_CLASS);
  });

  test('lists every game command in the command-list enum', () => {
    expect([...KNOWN_COMMANDS].filter(c => !enumValues.includes(c))).toEqual(NOT_IN_ENUM);
  });

  test('has no command class the game does not know', () => {
    expect(classes.filter(c => !KNOWN_COMMANDS.has(c))).toEqual(NOT_IN_GAME);
  });

  test('gives each command class a cmd field defaulting to its own name', () => {
    const wrong = types
      .filter(t => t.type === 'class' && t.name.startsWith('cmd-'))
      .filter(t => {
        const cmd = t.members.find(m => m.name === 'cmd');
        return cmd && cmd.value !== t.name.slice(4);
      })
      .map(t => t.name);
    expect(wrong).toEqual(ALIASES);
  });

  test('defines warp_to_variant with a variant field', () => {
    const cls = types.find(t => t.name === 'cmd-warp_to_variant');
    expect(cls.members.map(m => m.name)).toEqual(['cmd', 'variant']);
    expect(cls.members.find(m => m.name === 'cmd')).toMatchObject({ propertyType: 'command-list', value: 'warp_to_variant' });
    expect(cls.useAs).toEqual(['property']);
  });
});
