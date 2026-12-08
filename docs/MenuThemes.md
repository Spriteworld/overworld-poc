# Menus and window themes

The pause menu, its sub-screens, the dialogue textbox and the YES/NO prompt draw their windows and lists with
battle-pr's UI kit (`Window`, `Menu`, the theme registry; see [battle-pr UI.md](../../battle-pr/docs/UI.md)). One option, **Options →
Window Theme**, picks the theme for all of them and for battles.

## The option

| Store field | `game.windowTheme` (persisted with the other options in `OPTION_FIELDS`) |
|---|---|
| Values | `'auto'` (default) or a battle-pr theme key: `light`, `dark`, plus any theme registered later |
| Mutation | `game/SET_WINDOW_THEME` |
| Event | `window-theme-change` on `game.events` (payload: the new key) |

The two built-in themes are `light` (white windows, the Emerald message frame, cream battle info boxes) and `dark`
(PokeRogue's dark windows). `'auto'` resolves through battle-pr's `themeForGeneration`, which is `light` for every
generation. Battles get the stored value as their launch `theme`.

The per-generation themes `gen1`, `gen2` and `gen4` were removed, and `gen3` and `rogue` were renamed `light` and
`dark`. A save that still holds an old key reads as `'auto'` (`windowThemeKey()` ignores unknown keys).

It replaces the old hidden `windowStyle` option (a window skin from `windowSkins.json`). That option and the
`window-style-change` event are gone; old saves' `windowStyle` is ignored. The old window-style and nine-slice helpers
(windowStyles, tiledNineSlice) were deleted with it. `windowSkins.json` stays: Preload still loads every skin as `win_<key>`, which is
where the `light` theme's message window (`win_em`) comes from.

The skins in `worlds/_base/ui/windows/` (battle-pr's `public/ui` links to the same folder) are at the original
games' pixel size, and the slice sizes in `windowSkins.json` match. They used to be 2× upscales, which drew every
frame twice as thick as the menus and text around it. A new skin must be at that size too: halve 2× art, and its
slice sizes, before adding it.

## Code

| File | Role |
|---|---|
| `src/utilities/windowTheme.js` | `currentWindowTheme()` (the resolved theme), `windowThemeChoices()`, `windowThemeLabel()`, `battleThemeSpec()`, `applyMenuTheme()` |
| `src/objects/menus/kit.js` | `kitWindow` / `kitMenu`: battle-pr widgets scaled into the menu's 800×600 authored space |
| `src/objects/common/constants.js` | `TEXT_STYLE*` and `UI_COLORS`: recoloured in place from the theme by `applyMenuTheme` |

### Scale

battle-pr widgets are laid out in logical pixels (a 384×216 screen). The pause menu is authored at 800×600 and
scaled to the canvas by OverworldUI. `kit.js` puts each widget in the menu at `KIT_SCALE` (2): a widget's rect is
given in authored pixels and divided by 2 for the widget, so screens keep their authored coordinates. The textbox
and the YES/NO prompt live in screen pixels and use `2 × uiScale`.

### Input

The kit's `InputController` is not used here. OverworldUI's `InputManager` already turns keyboard, gamepad and the
mobile controls into actions, with hold-to-repeat, and calls the pause menu's `moveUp` / `confirm` / `back`
methods. The screens keep their cursor state and show it with `Menu.setIndex`; a list longer than its window is
scrolled by the screen (it passes the visible slice), so the scroll position survives rebuilds.

### What uses the kit

- **The POKéMON screen** is battle-pr's `PartyScreen` (cards, detail pane, prompt, action sub-menu, summary pages),
  the same widget as the battle's party menu, so all of it follows the theme (Architecture.md "Team Screen Flow";
  [battle-pr SharedPartyUI.md](../../battle-pr/docs/SharedPartyUI.md)).
- **Windows:** the main menu panel, the sub-screen panel, the bag key-item sub-menu,
  the textbox (the theme's `message` window: the Emerald frame for `light`, a drawn frame for `dark`) and the YES/NO
  prompt.
- **Menus:** the main menu, Options, the bag item list, the key-item sub-menu and the
  YES/NO prompt.
- **Everything else** (the bag team picker's cards, sprites, type pills, Pokédex detail) keeps its own
  drawing. Text drawn straight on a window uses `TEXT_STYLE*` and `UI_COLORS`, so it follows the theme; cards
  with their own fill keep their colours.

### Switching

`OptionScreen` commits the new key and emits `window-theme-change`. OverworldUI then calls
`pauseMenu.refreshTheme()` (re-skins the panels and rebuilds the open screen) and `textbox.setTheme()`.

## Adding a theme

Register it with battle-pr's `registerTheme` before the menus are built (e.g. in a world's setup); it then shows
up in the option's cycle. A theme can reuse a character window skin: `registerTheme({ key: 'hgss', extends:
'light', label: 'HGSS', windows: { message: skinWindow(skinEntry) } })`.

## Screenshots

`npm run shots:ui` takes every menu screen in every theme and UI scale and writes a gallery to compare them
([Screenshots.md](Screenshots.md)). Run it after changing a theme or a screen's layout.

## Tests

Jest maps `@spriteworld/battle` to `__mocks__/spriteworldBattle.js`: the real theme registry
(`battle-pr/src/scenes/ui/themes.js`) plus inert `Window` / `Menu` / `addText`, so suites that import the textbox or
the YES/NO prompt don't load the battle engine.
