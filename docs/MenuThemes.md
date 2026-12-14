# Menus and window themes

The pause menu, its sub-screens, the dialogue textbox and the YES/NO prompt draw their windows and lists with
battle's UI kit (`Window`, `Menu`, the theme registry; see [battle UI.md](../../battle/docs/UI.md)). One option, **Options →
Window Theme**, picks the theme for all of them and for battles.

## The option

| Store field | `game.windowTheme` (persisted with the other options in `OPTION_FIELDS`) |
|---|---|
| Values | `'auto'` (default) or a battle theme key: `light`, `dark`, plus any theme registered later |
| Mutation | `game/SET_WINDOW_THEME` |
| Event | `window-theme-change` on `game.events` (payload: the new key) |

The two built-in themes are `light` (white windows, the Emerald message frame, cream battle info boxes) and `dark`
(PokeRogue's dark windows). `'auto'` resolves through battle's `themeForGeneration`, which is `light` for every
generation. Battles get the stored value as their launch `theme`.

The per-generation themes `gen1`, `gen2` and `gen4` were removed, and `gen3` and `rogue` were renamed `light` and
`dark`. A save that still holds an old key reads as `'auto'` (`windowThemeKey()` ignores unknown keys).

It replaces the old hidden `windowStyle` option (a window skin from `windowSkins.json`). That option and the
`window-style-change` event are gone; old saves' `windowStyle` is ignored. The old window-style and nine-slice helpers
(windowStyles, tiledNineSlice) were deleted with it. `windowSkins.json` stays: Preload still loads every skin as `win_<key>`, which is
where the `light` theme's message window (`win_em`) comes from.

The skins in `worlds/_base/ui/windows/` (battle's `public/ui` links to the same folder) are at the original
games' pixel size, and the slice sizes in `windowSkins.json` match. They used to be 2× upscales, which drew every
frame twice as thick as the menus and text around it. A new skin must be at that size too: halve 2× art, and its
slice sizes, before adding it.

## Code

| File | Role |
|---|---|
| `src/utilities/windowTheme.js` | `currentWindowTheme()` (the resolved theme), `windowThemeChoices()`, `windowThemeLabel()`, `battleThemeSpec()`, `applyMenuTheme()` |
| `src/objects/menus/kit.js` | `kitWindow` / `kitMenu`: battle widgets scaled into the menu's 800×600 authored space |
| `src/objects/menus/kitPanel.js` | `KitPanel`, the pieces the bag, TRAINER, OPTION, ONLINE and DEBUG are drawn from (pager, tab strip, list, keys box, message box, pixel art, bars), and `columnLayout` |
| `src/objects/menus/TabCursor.js` | `TabCursor`, a tabbed screen's cursor: the open tab and the cursor row in its list. With a strip (`KitPanel.tabs`; OPTION, DEBUG) the strip is a stop of its own: ▲▼ go through the rows and the strip, ◄► change the tab on it (from the list too with `sidesInList`, as DEBUG), A goes in. Without one (`strip: false`; the bag's pockets, on `KitPanel.pager`) the cursor is always in the list, ▲▼ stop at its ends and ◄► change the tab |
| `src/objects/common/constants.js` | `TEXT_STYLE*` and `UI_COLORS`: recoloured in place from the theme by `applyMenuTheme` |

### Scale

battle widgets are laid out in logical pixels (a 384×216 screen). The pause menu is authored at 800×600 and
scaled to the canvas by OverworldUI. `kit.js` puts each widget in the menu at `KIT_SCALE` (2): a widget's rect is
given in authored pixels and divided by 2 for the widget, so screens keep their authored coordinates. The textbox
and the YES/NO prompt live in screen pixels and use `2 × uiScale`.

### Input

The kit's `InputController` is not used here. OverworldUI's `InputManager` already turns keyboard, gamepad and the
mobile controls into actions, with hold-to-repeat, and calls the pause menu's `moveUp` / `confirm` / `back`
methods. The screens keep their cursor state and show it with `Menu.setIndex`; a list longer than its window is
scrolled by the screen (it passes the visible slice), so the scroll position survives rebuilds.

### What uses the kit

- **The POKéMON screen** is battle's `PartyScreen` (cards, detail pane, prompt, action sub-menu, summary pages),
  the same widget as the battle's party menu, so all of it follows the theme (Architecture.md "Team Screen Flow";
  [battle SharedPartyUI.md](../../battle/docs/SharedPartyUI.md)).
- **The bag** (`BagScreen`) is kit windows in the same frame (`bagLayout`): the pocket (◄ name ►, over a row
  of Pokémon Essentials' pocket icons, the open pocket's in colour: `pocketIcon`, `KitPanel.iconRow`; the icons
  are `worlds/_base/ui/bag/`, cut from Essentials' `icon_pocket.png` by `scripts/extract_pocket_icons.py`), the cursor item's icon card and the keys on the left, the item list on the right (highlight bar, icon,
  name, count; ★ on the registered key item) and the item's description in the message box. A key item's USE /
  REGISTER / CANCEL is a kit `Menu` where the POKéMON screen's action menu goes. Using an item on a Pokémon
  (`BagTeamPickScreen`) opens battle's `PartyScreen` with the question in its prompt; PP Up / PP Max then list
  the moves over the prompt. Backing out, or using the item, returns to the bag where it was.
- **The other sub-screens** are built from the same pieces (`KitPanel` in `kitPanel.js`: one container at
  `KIT_SCALE` holding kit windows in logical px), so they match the bag. Each says what the cursor choice does in
  the message box:
  - **TRAINER** (`UserScreen`) is a trainer card: the player's battle picture, name and ID No. on the left; rival,
    money, Pokédex (once `has_pokedex` is set), play time, place and a pip per badge (`badgeFlags`) on the right;
    CHANGE NAME / CHANGE RIVAL'S NAME under them.
  - **OPTION** (`OptionScreen`) has a tab strip (`KitPanel.tabs`, its cursor a `TabCursor`) across the top (GAME, BATTLE, GRAPHICS, SOUND), the open tab on the
    cursor bar, over the open tab's options: the value at the right with ◄ ► round the cursor row's, the volumes as
    bars. It opens on the strip, where ◄ ► change the tab and ▼ or A go into it; ▲ from the first option goes back
    up.
  - **ONLINE** (`OnlineScreen`) has the connection on a card (a light, the room, a private room's code), the
    choices and keys under it and the room's players on the right.
  - **QUEST LOG** (`QuestLogScreen`) has OPTION's tab strip (ACCEPTED, COMPLETED) over a list of quests, the
    cursor quest's summary in the message box. A opens a quest: its stage, objectives, giver and receiver on the
    left and a Town Map with their marks on the right ([Quests.md](Quests.md) "Screens").
  - **DEBUG** (`DebugScreen`) has OPTION's tab strip across the top (WARP, DEBUG, FLAGS) over the bag's columns:
    the cursor entry on the card (where a warp goes, or a setting and ON / OFF; the tab's first entry with the cursor
    on the strip) and the tab's entries in the list. ◄ ► change the tab from the list too.
- **The pause-screen tracker** (`QuestTracker`) is kit windows beside the main menu, redrawn with it: where the
  player is (in the toast's window), the place's wild POKéMON and the tracked quests, each of the last two only
  when there are some.
- **Windows:** the main menu panel, the sub-screen panel, the textbox (the theme's `message` window: the Emerald
  frame for `light`, a drawn frame for `dark`), the YES/NO prompt, the item-get box (`itemGet.js`) and the toast
  (`toast.js`: a location's name, "Progress saved!", a pad connected; one line in a `window` window in the top-left
  corner, taking the theme and the UI scale for each message).
- **Menus:** the main menu, the key-item menu and the YES/NO prompt.
- **The Pokédex** draws its list, entry pane and message box as kit windows in the POKéMON screen's frame
  (`partyLayout`), with the summary's tab bar (Architecture.md "Pokédex screen").
- **Everything else** (sprites) keeps its own drawing. Text drawn straight on a window uses `TEXT_STYLE*` and
  `UI_COLORS`, so it follows the theme; cards with their own fill keep their colours.

### Item icons

The bag's icons are FRLG's, one PNG per item in `worlds/_base/items/icons/<item id>.png` (a TM or HM by its number,
`tm24.png`, `hm01.png`), loaded on demand. An item without one shows `question_mark.png`. They are made from the
pokefirered decomp by `scripts/extract_item_icons.py` (indexed PNGs, each with its own palette, colour 0
transparent); run it again after adding items: `python3 scripts/extract_item_icons.py --decomp <pokefirered>`.

### Switching

`OptionScreen` commits the new key and emits `window-theme-change`. OverworldUI then calls
`pauseMenu.refreshTheme()` (re-skins the panels and rebuilds the open screen) and `textbox.setTheme()`.

## Adding a theme

Register it with battle's `registerTheme` before the menus are built (e.g. in a world's setup); it then shows
up in the option's cycle. A theme can reuse a character window skin: `registerTheme({ key: 'hgss', extends:
'light', label: 'HGSS', windows: { message: skinWindow(skinEntry) } })`.

## Screenshots

`npm run shots:ui` takes every menu screen in every theme and UI scale and writes a gallery to compare them
([Screenshots.md](Screenshots.md)). Run it after changing a theme or a screen's layout.

## Tests

Jest maps `@spriteworld/battle` to `__mocks__/spriteworldBattle.js`: the real theme registry
(`battle/src/scenes/ui/themes.js`), `PARTY_METRICS` / `partyLayout` and `scrollTop`, plus inert `Window` / `Menu` /
`addText` / `PartyScreen` and text-centring and texture stand-ins, so suites that import the textbox or
the YES/NO prompt don't load the battle engine.
