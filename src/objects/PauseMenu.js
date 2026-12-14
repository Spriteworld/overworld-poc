import Phaser from 'phaser';
import { gameState } from '@Data/gameState.js';
import {
  MX, MY, MW, ITEM_H, PAD,
  SX, SY, SW, SH,
  TEXT_STYLE_BODY, TEXT_STYLE_BOLD, TEXT_STYLE_HINT,
} from './menus/layout.js';
import TeamScreen        from './menus/TeamScreen.js';
import PokedexScreen     from './menus/PokedexScreen.js';
import BagScreen         from './menus/BagScreen.js';
import BagTeamPickScreen from './menus/BagTeamPickScreen.js';
import UserScreen        from './menus/UserScreen.js';
import OptionScreen      from './menus/OptionScreen.js';
import DebugScreen       from './menus/DebugScreen.js';
import OnlineScreen      from './menus/OnlineScreen.js';
import QuestLogScreen, { questLogShown } from './menus/QuestLogScreen.js';
import QuestTracker      from './menus/QuestTracker.js';
import { kitMenu, kitWindow } from './menus/kit.js';
import { applyMenuTheme, currentWindowTheme } from '@Utilities/windowTheme.js';


const MENU_DEPTH = Number.MAX_SAFE_INTEGER - 100;

const MENU_KEYS   = ['pokedex', 'team', 'bag', 'quests', 'user', 'option', 'online', 'save', 'debug', 'close'];
const MENU_LABELS = ['POKÉDEX', 'POKÉMON', 'BAG', 'QUEST LOG', null /* playerName */, 'OPTION', 'ONLINE', 'SAVE', 'DEBUG', 'CLOSE'];

/**
 * Classic Pokémon-style pause menu living in OverworldUI's display list.
 *
 * Public API (called by OverworldUI keyboard handler):
 *   open(), close(), moveUp(), moveDown(), moveLeft(), moveRight(), confirm(), back()
 *
 * Windows and lists are battle UI kit widgets themed by the window theme
 * (docs/MenuThemes.md); `refreshTheme()` re-skins everything.
 *
 * Each sub-screen is a separate class in src/objects/menus/.
 * Screens call menu._transitionTo(name) when they need to navigate.
 * Screens use menu.reg(obj) to register display objects.
 */
export default class PauseMenu extends Phaser.GameObjects.Container {
  constructor(scene) {
    super(scene, 0, 0);
    this.name = 'PauseMenu';

    /** Shared Pokedex instance — created lazily, reused by all screens. */
    this.dex = null;

    // Bind reg so screens can safely destructure it without losing `this`
    this.reg = this.reg.bind(this);

    this._selectedIndex = 0;
    this._currentScreen = null; // null = main menu visible

    /** The resolved window theme the panels were built with. */
    this.theme = applyMenuTheme(currentWindowTheme());

    // ── Sub-screens ────────────────────────────────────────────────────
    this.teamScreen        = new TeamScreen(this);
    this.pokedexScreen     = new PokedexScreen(this);
    this.bagScreen         = new BagScreen(this);
    this.bagTeamPickScreen = new BagTeamPickScreen(this);
    this.userScreen        = new UserScreen(this);
    this.optionScreen      = new OptionScreen(this);
    this.debugScreen       = new DebugScreen(this);
    this.onlineScreen      = new OnlineScreen(this);
    this.questLogScreen    = new QuestLogScreen(this);
    /** Beside the main menu: the followed quests and this route's POKéMON. */
    this.questTracker      = new QuestTracker(this);

    /** Set by BagScreen.confirm() before transitioning to bag-team-pick. */
    this.pendingUseItem = null;

    // ── Persistent UI ──────────────────────────────────────────────────
    this._mainMenu   = null;
    this._subBg      = null;
    this._subTexts   = [];

    this._rebuildMainPanel();
    this._buildSubPanel();

    // Content container — added last so it renders on top of panel backgrounds.
    // Screens keep their own margins inside the sub panel's frame.
    this._content = new Phaser.GameObjects.Container(scene, 0, 0);
    this.add(this._content);

    this.setDepth(MENU_DEPTH);
    this.setVisible(false);
    scene.add.existing(this);
  }

  // ─── Display object registration ─────────────────────────────────────────

  /**
   * Add a display object to the container and track it for sub-screen cleanup.
   * @param {Phaser.GameObjects.GameObject} obj - The object to register.
   * @returns {Phaser.GameObjects.GameObject} The same object, for chaining.
   */
  reg(obj) {
    this._content.add(obj);
    this._subTexts.push(obj);
    return obj;
  }

  // ─── Panel builders ──────────────────────────────────────────────────────

  /** Returns the subset of menu items visible given current game flags and build env. */
  _activeItems() {
    const flags = gameState.game.gameFlags ?? {};
    return MENU_KEYS
      .map((key, i) => ({ key, label: MENU_LABELS[i] ?? gameState.game.playerName.toUpperCase() }))
      .filter(({ key }) => {
        if (key === 'pokedex') return !!flags.has_pokedex;
        if (key === 'quests')  return questLogShown();
        if (key === 'debug')   return !!import.meta.env.VITE_DEBUG;
        return true;
      });
  }

  /** Destroys any existing main-panel menu and rebuilds it from current game flags. */
  _rebuildMainPanel() {
    this._mainMenu?.destroy();
    const items  = this._activeItems();
    const panelH = items.length * ITEM_H + PAD * 2;
    this._selectedIndex = Math.min(this._selectedIndex, items.length - 1);
    this._mainMenu = kitMenu(this.scene, MX, MY, MW, panelH, {
      theme: this.theme,
      items: items.map(({ key, label }) => ({ label, value: key })),
      index: this._selectedIndex,
      rowHeight: ITEM_H,
    });
    this.add(this._mainMenu);
  }

  /** Builds the blank sub-panel window that sub-screens render inside. */
  _buildSubPanel() {
    this._subBg?.destroy();
    this._subBg = kitWindow(this.scene, SX, SY, SW, SH, { theme: this.theme });
    this.add(this._subBg);
    this._subBg.setVisible(false);
  }

  /**
   * Re-skin the menu with the current window theme (Options → Window Theme)
   * and rebuild whatever screen is open.
   */
  refreshTheme() {
    this.theme = applyMenuTheme(currentWindowTheme());
    const wasSubVisible = this._subBg?.visible;
    this._rebuildMainPanel();
    this._buildSubPanel();
    this.bringToTop(this._content);
    if (wasSubVisible) this._subBg.setVisible(true);
    if (this._currentScreen !== null) {
      this._showSubPanel();
      this._transitionTo(this._currentScreen, { keep: true });
    } else {
      this._clearSubTexts();
      this.questTracker.build();
      this._updateCursor();
    }
  }

  // ─── Visibility helpers ──────────────────────────────────────────────────

  /** Reveal the main item list (and the tracker beside it) and hide the sub-panel. */
  _showMainPanel() {
    this._mainMenu.setVisible(true);
    this._subBg.setAlpha(1);
    this._subBg.setVisible(false);
    this._clearSubTexts();
    this.questTracker.build();
    this._updateCursor();
  }

  /** Hide the main item list and reveal the sub-panel. */
  _showSubPanel() {
    this._mainMenu.setVisible(false);
    this._subBg.setVisible(true);
  }

  /** Destroy and reset all sub-screen display objects. */
  _clearSubTexts() {
    this._subTexts.forEach(t => t?.destroy?.());
    this._subTexts = [];
  }

  /** Move the main menu's cursor to the current selected index. */
  _updateCursor() {
    this._mainMenu.setIndex(this._selectedIndex);
  }

  // ─── Screen transitions ──────────────────────────────────────────────────

  /**
   * Called by sub-screens to trigger a navigation change.
   * Also used by showSubScreen() from OverworldUI.
   * @param {string} name
   * @param {{keep?: boolean}} [opts] keep: redraw the screen where it was (a theme change, back from the bag's
   *   team pick) rather than opening it afresh
   */
  _transitionTo(name, { keep = false } = {}) {
    this._currentScreen = name;
    this._clearSubTexts();
    this._subBg.setAlpha(1);

    switch (name) {
      case 'team':
        this.teamScreen.build();
        break;
      case 'team-detail':
        // Straight to the cursor Pokémon's summary; closing it shows the party.
        this._currentScreen = 'team';
        this.teamScreen.build({ summary: this.teamScreen.cursor });
        break;
      case 'pokedex':
        this.pokedexScreen.rebuild();
        break;
      case 'bag':
        if (keep) this.bagScreen.build();
        else this.bagScreen.show();
        break;
      case 'bag-team-pick':
        if (!keep) {
          this.bagTeamPickScreen.cursor      = 0;
          this.bagTeamPickScreen.movePickFor = null;
        }
        this.bagTeamPickScreen.build();
        break;
      case 'user':
        this.userScreen.build();
        break;
      case 'option':
        this.optionScreen.build();
        break;
      case 'debug':
        this.debugScreen.build();
        break;
      case 'online':
        this.onlineScreen.show();
        break;
      case 'quests':
        this.questLogScreen.build();
        break;
      default:
        this._buildPlaceholderScreen(name);
        break;
    }
  }

  /**
   * Render a "not yet implemented" placeholder for screens without a real class.
   * @param {string} name - The screen name to display in the heading.
   */
  _buildPlaceholderScreen(name) {
    this.reg(this.scene.add.text(SX + 16, SY + 16, name.toUpperCase(), TEXT_STYLE_BOLD));
    this.reg(this.scene.add.text(SX + 16, SY + 52, 'Not yet implemented.', TEXT_STYLE_BODY));
    this.reg(this.scene.add.text(SX + SW - 16, SY + SH - 32, 'X  back', TEXT_STYLE_HINT)).setOrigin(1, 0);
  }

  // ─── Public API ──────────────────────────────────────────────────────────

  /**
   * Open the pause menu, resetting selection to the top and showing the main panel.
   */
  open() {
    this._selectedIndex = 0;
    this._currentScreen = null;
    this._clearSubTexts();
    // The theme can change while the menu is closed ('auto' follows the
    // game's generation, which a new game can change).
    if (currentWindowTheme() !== this.theme) {
      this.theme = applyMenuTheme(currentWindowTheme());
      this._buildSubPanel();
    }
    // The tracker shows where the player is in its own toast; one still fading on the map would say it twice.
    this.scene.toast?.hide?.();
    this._rebuildMainPanel();
    this.bringToTop(this._content);
    this._showMainPanel();
    this.setVisible(true);
    // Every way of opening the menu blocks the player (close() re-enables).
    this.scene.registry.set('player_input', false);
  }

  /** Close the pause menu, hide all display objects, and re-enable player input. */
  close() {
    this._clearSubTexts();
    this._currentScreen = null;
    this.setVisible(false);
    this.scene.registry.set('player_input', true);
  }

  /** Navigate up in the current screen or main menu. */
  moveUp() {
    switch (this._currentScreen) {
      case 'team':        this.teamScreen.handle('up');   return;
      case 'pokedex':     this.pokedexScreen.nav(-1);     return;
      case 'bag':         this.bagScreen.nav(-1);             return;
      case 'bag-team-pick': this.bagTeamPickScreen.nav(-1);  return;
      case 'option':      this.optionScreen.nav(-1);         return;
      case 'debug':       this.debugScreen.nav(-1);          return;
      case 'online':      this.onlineScreen.nav(-1);         return;
      case 'user':        this.userScreen.nav(-1);           return;
      case 'quests':      this.questLogScreen.nav(-1);       return;
      case null: break;
      default: return;
    }
    const len = this._activeItems().length;
    this._selectedIndex = (this._selectedIndex - 1 + len) % len;
    this._updateCursor();
  }

  /** Navigate down in the current screen or main menu. */
  moveDown() {
    switch (this._currentScreen) {
      case 'team':        this.teamScreen.handle('down'); return;
      case 'pokedex':     this.pokedexScreen.nav(1);     return;
      case 'bag':         this.bagScreen.nav(1);              return;
      case 'bag-team-pick': this.bagTeamPickScreen.nav(1);   return;
      case 'option':      this.optionScreen.nav(1);          return;
      case 'debug':       this.debugScreen.nav(1);           return;
      case 'online':      this.onlineScreen.nav(1);          return;
      case 'user':        this.userScreen.nav(1);            return;
      case 'quests':      this.questLogScreen.nav(1);        return;
      case null: break;
      default: return;
    }
    this._selectedIndex = (this._selectedIndex + 1) % this._activeItems().length;
    this._updateCursor();
  }

  /** Navigate left (tab/slot change) in screens that support it. */
  moveLeft() {
    if (this._currentScreen === 'team') {
      this.teamScreen.handle('left');
    }
    if (this._currentScreen === 'pokedex') {
      this.pokedexScreen.tabNav(-1);
    }
    if (this._currentScreen === 'bag') {
      this.bagScreen.tabNav(-1);
    }
    if (this._currentScreen === 'option') {
      this.optionScreen.cycle(-1);
    }
    if (this._currentScreen === 'debug') {
      this.debugScreen.tabNav(-1);
    }
    if (this._currentScreen === 'quests') {
      this.questLogScreen.tabNav(-1);
    }
  }

  /** Navigate right (tab/slot change) in screens that support it. */
  moveRight() {
    if (this._currentScreen === 'team') {
      this.teamScreen.handle('right');
    }
    if (this._currentScreen === 'pokedex') {
      this.pokedexScreen.tabNav(1);
    }
    if (this._currentScreen === 'bag') {
      this.bagScreen.tabNav(1);
    }
    if (this._currentScreen === 'option') {
      this.optionScreen.cycle(1);
    }
    if (this._currentScreen === 'debug') {
      this.debugScreen.tabNav(1);
    }
    if (this._currentScreen === 'quests') {
      this.questLogScreen.tabNav(1);
    }
  }

  /**
   * Returns the selected main-menu option key, or null when a sub-screen handles it.
   * @return {string|null}
   */
  confirm() {
    switch (this._currentScreen) {
      case 'team':           this.teamScreen.handle('confirm');  return null;
      case 'pokedex':        this.pokedexScreen.confirm();       return null;
      case 'bag':            this.bagScreen.confirm();           return null;
      case 'bag-team-pick':  this.bagTeamPickScreen.confirm();   return null;
      case 'option':         this.optionScreen.confirm();        return null;
      case 'debug':          this.debugScreen.confirm();         return null;
      case 'online':         this.onlineScreen.confirm();        return null;
      case 'user':           this.userScreen.confirm();          return null;
      case 'quests':         this.questLogScreen.confirm();      return null;
      case null:             return this._activeItems()[this._selectedIndex].key;
      default:             return null;
    }
  }

  /**
   * Navigate back one level.
   * @return {boolean} true if the whole menu was closed
   */
  back() {
    switch (this._currentScreen) {
      case 'team':
        // The screen backs out of its summary, sub-menu or swap itself; cancel on the list leaves.
        if (this.teamScreen.handle('cancel')) return false;
        break;
      case 'bag':
        if (this.bagScreen.back()) return false; // consumed by submenu
        break;
      case 'pokedex':
        if (this.pokedexScreen.back()) return false; // the entry's pages → the list
        break;
      case 'quests':
        if (this.questLogScreen.back()) return false; // a quest's page → the log
        break;
      case 'bag-team-pick':
        if (this.bagTeamPickScreen.back()) return false; // move pick → Pokémon pick
        this.pendingUseItem = null;
        this._transitionTo('bag', { keep: true });
        return false;
      case 'user':
        // The main menu's trainer row is the player's name, which may have just changed.
        this._rebuildMainPanel();
        this.bringToTop(this._content);
        break;
      case 'debug':
        if (this.debugScreen._dirty) {
          this.close();
          this.debugScreen._reloadMap();
          return true;
        }
        break;
    }
    if (this._currentScreen !== null) {
      this._currentScreen = null;
      this._showMainPanel();
      return false;
    }
    this.close();
    return true;
  }

  /** Called by OverworldUI when a main-menu item is confirmed. */
  showSubScreen(type) {
    if (type === 'team' || type === 'team-detail') this.teamScreen.reset();
    if (type === 'pokedex') this.pokedexScreen.reset();
    if (type === 'option')  this.optionScreen.reset();
    if (type === 'quests')  this.questLogScreen.reset();
    if (type === 'user')    this.userScreen.cursor = 0;
    this._showSubPanel();
    this._transitionTo(type);
  }
}
