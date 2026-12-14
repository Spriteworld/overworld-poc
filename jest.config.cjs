const fs = require('fs');
const path = require('path');

// Each checked-out world's real folder. worlds/<id> is a symlink to ../worlds/<repo>, and Jest's crawler doesn't
// follow a symlinked folder, so `roots: ['<rootDir>/worlds']` found no world tests: list the real folders instead.
const worldRoots = fs.readdirSync(path.join(__dirname, 'worlds'))
  .map(name => path.join(__dirname, 'worlds', name))
  .filter(p => fs.statSync(p).isDirectory())
  .map(p => fs.realpathSync(p));

module.exports = {
  testEnvironment: 'node',
  transform: {
    '^.+\\.js$': 'babel-jest',
  },
  moduleNameMapper: {
    '^phaser$': '<rootDir>/__mocks__/phaser.js',
    '^@spriteworld/battle$': '<rootDir>/__mocks__/spriteworldBattle.js',
    '^@spriteworld/battle/engine$': '<rootDir>/__mocks__/spriteworldBattleEngine.js',
    '^phaser3-rex-plugins(.*)$': '<rootDir>/__mocks__/phaser3-rex-plugins.js',
    '^@$': '<rootDir>/src/index.js',
    '^@/multiplayer/.*': '<rootDir>/__mocks__/multiplayer.js',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@Data(.*)$': '<rootDir>/src/data$1',
    '^@Maps(.*)$': '<rootDir>/src/maps$1',
    '\\?raw$': '<rootDir>/__mocks__/rawFile.js',
    '^@Objects(.*)$': '<rootDir>/src/objects$1',
    '.*[\\/]PauseMenu\\.js$': '<rootDir>/__mocks__/PauseMenu.js',
    '.*[\\/]PokemonSprite\\.js$': '<rootDir>/__mocks__/PokemonSprite.js',
    '(^|[\\/])assetsBase\\.js$': '<rootDir>/__mocks__/assetsBase.js',
    '^@Tileset$': '<rootDir>/__mocks__/tileset.js',
    '^@Tileset/(.*)$': '<rootDir>/worlds/_base/tileset/$1',
    '^@Scenes(.*)$': '<rootDir>/src/scenes$1',
    '^@Utilities(.*)$': '<rootDir>/src/utilities$1',
    '^@Worlds/(.*)$': '<rootDir>/worlds/$1',
  },
  // worlds/* are symlinks to ../worlds/<repo>; jest resolves them to their real path, where no
  // node_modules sits above, so bare imports from a world (@spriteworld/data) fall back to ours.
  modulePaths: ['<rootDir>/node_modules'],
  // Transform all files including ESM node_modules (@spriteworld/data etc.)
  transformIgnorePatterns: [],
  // worlds/: each world repo keeps tests of its own content (items.test.js, gameDef.test.js) beside it.
  roots: ['<rootDir>/src', ...worldRoots],
};
