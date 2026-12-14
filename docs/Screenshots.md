# UI screenshots

`npm run shots:ui` screenshots every UI screen in every window theme (Options → Window Theme) at several UI scales
(Options → UI Scale). It writes the PNGs and a gallery page, `docs/screenshots/ui/index.html`, that shows each screen
with a row per theme and a column per scale. Use it to check a menu or theme change on every combination at once.

```bash
npm run shots:ui                                  # every theme, scales 0.8 / 1 / 1.5, 1920x1080
SHOTS_SCALES=all npm run shots:ui                 # every UI scale step (0.8 … 2.0)
SHOTS_THEMES=light SHOTS_SCREENS=bag npm run shots:ui  # one theme, only the bag screens
SHOTS_VIEWPORTS=1920x1080,1280x720 npm run shots:ui # several window sizes (the gallery has a picker)
npm run shots:gallery                             # rewrite index.html from the PNGs already there
```

Open `docs/screenshots/ui/index.html` straight from disk. It uses relative links. The run writes it at the end, as
Playwright's `globalTeardown`. The slider sets the thumbnail width, and a click opens the full image.

## Options

All options are environment variables (`shots/options.js`).

| Variable | Default | Meaning |
|---|---|---|
| `SHOTS_THEMES` | `dark,light` | Window themes, comma-separated |
| `SHOTS_SCALES` | `0.8,1,1.5` | UI scales; `all` = every step the option offers (0.8 to 2.0 in 0.1 steps) |
| `SHOTS_VIEWPORTS` | `1920x1080` | Browser window sizes, `WIDTHxHEIGHT`, comma-separated |
| `SHOTS_SCREENS` | (all) | Only screens whose name contains one of these words, e.g. `bag,battle,pc-` |
| `SHOTS_OUT` | `docs/screenshots/ui` | Output folder, relative to the project |
| `SHOTS_PORT` | `8091` | Port for the Vite server the run starts |
| `SHOTS_WORKERS` | `3` | Browsers in parallel |

A run with `SHOTS_SCREENS` set only overwrites the screens it takes and leaves the other PNGs alone. A full run first
clears each folder it writes, so screens that were renamed or removed don't linger.

The default run takes about 7 minutes with 3 workers and writes 217 images (about 9 MB). `SHOTS_SCALES=all` multiplies
the overworld part by 8/3. Each theme × scale × viewport is one test, so Playwright's own options work too:
`npm run shots:ui -- -g "light @ ×1:"`.

## Output

```
docs/screenshots/ui/
  index.html
  <viewport>/                   1920x1080
    <theme>/                    dark, light
      scale-<s>/NN-<screen>.png overworld UI, one folder per UI scale
      battle/NN-<screen>.png    battle and evolution, at scale 1
    title/NN-<screen>.png       title screen, once per viewport
```

Each image is the game canvas alone, without the Vue panel around it, so it is a little shorter than the window
(1920×1012 at 1920x1080).

## Screens

The overworld screens run on the `Test` map (`test.html#Test`) with a fixed save: a six-Pokémon party, three
Pokémon in the box, a bag with something in every pocket, a registered Bicycle, ¥3456 and some Pokédex entries
(`shots/ui.shots.js` `PARTY`, `BOX`, `BAG`, `SEEN`). Time of day is pinned to day, the map-name toast is off, and the
wild Pokémon that wander the map are removed, so a screen looks the same on every run.

| Group | Screens |
|---|---|
| Text | `textbox`, `yes-no` (the save prompt), `toast` |
| Pause menu | `menu`, `pokedex` and each `pokedex-tab<n>`, `team` (the shared party screen), `team-submenu` (SWITCH / SUMMARY / CANCEL), `team-summary-moves`, `team-summary-stats`, `team-summary-info`, `bag-items`, `bag-medicine`, `bag-pokeballs`, `bag-tms`, `bag-keyItems`, `bag-key-item-menu`, `bag-team-pick` (using a Rare Candy), `quests-accepted`, `quests-detail`, `quests-completed` (Oak's Parcel started), `user`, `option-game`, `option-battle`, `option-graphics`, `option-sound`, `online`, `debug` (when the debug screen exists) |
| Shop | `shop-prompt` (the clerk's BUY / SELL / CANCEL), `shop`, `shop-quantity` |
| Bedroom PC | `pc-player`, `pc-item-storage`, `pc-deposit-item`, `pc-quantity` |
| Pokémon Center PC | `pc-center`, `pc-storage`, `pc-withdraw` |
| Battle | `battle-command`, `battle-fight`, `battle-bag`, `battle-party`, `battle-message` (a wild Pidgey, started with the `start_battle` script command) |
| Evolution | `evolution-intro`, `evolution-morph`, `evolution-cancelled` (Bulbasaur, from `overworld-item-result`) |
| Title | `title`, `title-menu`, `title-options` (after F1) |

The screens are reached with keys (Enter, arrows, Z, X), as a player would, through the same InputManager. When one
screen fails, the run records it, goes back to the map and carries on. The test then fails and lists every screen that
failed. The first overworld test also fails if battle-pr registers a window theme that is not in `ALL_THEMES`
(`shots/options.js`), so a new theme isn't silently left out. Add it there.

### Adding a screen

Add a `screen('name', async () => { …; await shot(n, 'name'); }, recover)` block to `overworldScreens` (or the battle
or title test) in `shots/ui.shots.js`. `n` is the file number, which sets the order in the gallery. `recover` brings
the game back to the map if the screen fails half-way. `backToMap` handles most cases. Keep the save fixture
unchanged at the end of the block (or put it back in `recover`), because the next screen expects it.

## What doesn't change with the theme or scale

The gallery shows these as they are. They are not mistakes in the screenshots:

- **The shop** draws with its own Gen 3 fonts and colours. It follows neither option.
- **The title screen** follows neither option. It is taken once per viewport, with the theme on `auto`.
- **Battles** take the window theme but not the UI scale. They are taken at scale 1 only.
- **The pause menu** is fitted to the window. At 1024 px wide or more it already fills the height, so scales above 1
  look the same as 1 (`OverworldUI._updateUILayout`). The textbox, the YES/NO prompt and the PC menus still grow.
- **`bag-tms` is empty.** Kanto registers no TMs, and its HMs are key items.

## Server

The config (`playwright.shots.config.js`) starts Vite on port 8091, or reuses a server already on that port. A
watching dev server reloads the page when a source file changes, which breaks the screens being taken at that moment. If
you edit while a run is going, start a server without file watching on 8091 first. The run will use it.

## Files

| File | Role |
|---|---|
| `playwright.shots.config.js` | Playwright config: `shots/`, `*.shots.js`, port, workers, the gallery as `globalTeardown` |
| `shots/options.js` | The environment options above, `ALL_THEMES`, `ALL_SCALES` |
| `shots/ui.shots.js` | The save fixture and the screens |
| `shots/gallery.mjs` | Writes `index.html` (`npm run shots:gallery`) |

The shots reuse the e2e fixtures (`e2e/fixtures.js`, see [E2E.md](E2E.md)) and are not part of `npm run test:e2e`.
