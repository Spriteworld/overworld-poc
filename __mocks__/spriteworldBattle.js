/**
 * Jest stand-in for `@spriteworld/battle`. The real package pulls in the whole
 * battle engine and its Phaser scenes; character tests only need the UI theme
 * registry, the party layout metrics and the list scroll rule (real, from battle) and inert widgets.
 */
const themes = require('../../battle/src/scenes/ui/themes.js');
const { PARTY_METRICS, partyLayout } = require('../../battle/src/scenes/party/partyLayout.js');
const { scrollTop } = require('../../battle/src/scenes/ui/cursor.js');

const noop = function () { return this; };
const inert = {
  setScale: noop, setPosition: noop, setScrollFactor: noop, setDepth: noop, setVisible: noop,
  setTheme: noop, resize: noop, setItems: noop, setIndex: noop, hide: noop, destroy() {},
  setOrigin: noop,
};

class Window {
  constructor(scene, x, y, w, h) {
    Object.assign(this, inert);
    this.windowWidth = w;
    this.windowHeight = h;
    this.inner = { x: 4, y: 4, width: w - 8, height: h - 8 };
  }
  getAt() { return this; }
}

class Menu extends Window {
  constructor(scene, rect = {}) { super(scene, rect.x ?? 0, rect.y ?? 0, rect.width ?? 0, rect.height ?? 0); }
}

/** Inert stand-in for the shared party screen (character's TeamScreen). */
class PartyScreen extends Window {
  constructor() { super(null, 0, 0, 0, 0); this.index = 0; this.mode = 'list'; }
  open() { return this; }
  setParty() { return this; }
  openSummary() { return this; }
  handle() { return true; }
}

const FIELD_PARTY_MENU = [{ label: 'SWITCH', value: 'switch' }, { label: 'SUMMARY', value: 'summary' }, { label: 'CANCEL', value: 'cancel' }];
const BATTLE_PARTY_MENU = [{ label: 'SHIFT', value: 'shift' }, { label: 'SUMMARY', value: 'summary' }, { label: 'CANCEL', value: 'cancel' }];

function addText() {
  return { ...inert, displayWidth: 0, displayHeight: 0 };
}

/** Texts are placed, not measured: centring leaves them where they are. */
const centreTextOn = text => text;
const capsInk = () => null;
const capsCentreY = (ink, height, fallback) => fallback;
/** Nothing loads in a test: the texture is never there yet. */
const ensureTexture = () => false;

module.exports = {
  ...themes,
  PARTY_METRICS,
  partyLayout,
  scrollTop,
  centreTextOn,
  capsInk,
  capsCentreY,
  ensureTexture,
  Window,
  Menu,
  MessageBox: Window,
  addText,
  PartyScreen,
  SummaryScreen: PartyScreen,
  FIELD_PARTY_MENU,
  BATTLE_PARTY_MENU,
  BattleScene: class BattleScene {},
  EvolutionScene: class EvolutionScene {},
  SCENE_KEY: 'BattleScenePR',
  EVOLUTION_SCENE_KEY: 'EvolutionScene',
};
