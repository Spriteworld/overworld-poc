import '@Worlds/kanto/index.js';

import { createApp } from 'vue';
import store from './store/index.js';
import { getGameDef, setGameDef } from '@Data/gameDef.js';
import TestMapPage from './test-map/TestMapPage.vue';

import '@/assets/app.css';

import Phaser from 'phaser';
import registerTiledJSONExternalLoader from 'phaser-tiled-json-external-loader';

registerTiledJSONExternalLoader(Phaser);

// Hook for the Playwright tests (e2e/, docs/E2E.md): the store, and the Phaser game once PhaserGame mounts.
window.__sw = { store, game: null, getGameDef, setGameDef };

createApp(TestMapPage)
  .use(store)
  .mount('#app');
