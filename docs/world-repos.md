# World repos (submodules)

Every world, the shared assets and the map pipeline are separate git repos. The game (`character/worlds/`) and the
world editor (`worldeditor/worlds/`) each check them out as git submodules at the same paths, so code that says
`worlds/kanto/...`, `@Worlds/kanto/...` or `worlds/_mapbuild/update_maps.py` works unchanged in both.

| Repo (working folder) | Submodule path | What it is |
|---|---|---|
| `world-kanto` | `worlds/kanto` | Kanto: masters, generated maps, scenes, items, gameDef |
| `world-base` | `worlds/_base` | Assets shared by every world and the engine (tilesets, sprites, shaders, UI, sounds, `objecttypes.json`) |
| `_mapbuild` | `worlds/_mapbuild` | The map pipeline: `update_maps.py`, `requirements.txt` and the stage modules |

`character/worlds/manifest.js` stays in the character repo: it is the game's list of worlds, not world content.

## Rules

- **The worlds are not standalone packages.** World code imports the game through character's aliases (`@Objects`,
  `@Data`, `@Utilities`, `@Tileset`, `@`) and `@spriteworld/data`, so a world only builds when it is checked out
  at `character/worlds/<id>`. A world on its own is content, not something you can run.
- **No relative imports from one repo into another.** Reach another world or `_base` through `@Worlds/<id>/...` (or
  `@Tileset`), never `../../../kanto/...`.
- **The pipeline lives in `_mapbuild`.** Run it as `python3 worlds/_mapbuild/update_maps.py <world> [stage]` (or
  `npm run maps:kanto`). It still finds `worlds/` as the parent of `_mapbuild/` and the project root as the parent of
  `worlds/`. Kanto's `extras` stage writes character's test maps (`src/maps/random`). In the editor there are no test
  maps, so the stage finds nothing and skips.
- **Character imports Kanto directly** (`src/data/gameDefs/`, `src/test-main.js`) and `_base` (shaders, sounds), so
  both submodules must be checked out for the game, its build and its tests to work. The nuzlocke and randomizer
  presets are Kanto's definition with rule changes.
- **A world tests its own content.** Tests of what a world defines (its `items.js`, its `gameDef.js`) sit in the world
  repo beside the file, as `worlds/<id>/<name>.test.js`. They are not runnable on their own: character's Jest has
  `worlds/` as a root, so `npm test` runs the tests of every world that is checked out. Character's own tests use
  no world's content: they register `src/testing/itemDefsFixture.js` (every data item plus a test key item) instead
  of a world's items, and a stand-in game definition where they need one. The world editor's vitest leaves
  `worlds/**` out (its `vite.config.js`), so world tests run only in character's Jest.

## Setting it up (one time)

The repos were moved out to sibling folders (`../world-kanto`, …, `../world-base`, `../world-mapbuild`), each with a
`.gitignore`. They are not git repos yet, and `character/worlds/` holds only `manifest.js`. The game, the editor and
their tests won't run until step 3 or 4 below puts the submodules back.

### 1. Make each folder a repo

For a fresh start (no history):

```bash
cd ../world-mapbuild && git init -b master && git add -A && git commit -m "Map pipeline, from character/worlds/_mapbuild"
```

Kanto and `_base` were tracked in the character repo (`_mapbuild` never
was). To keep their history, split it out of character first, then lay the current files on top:

```bash
cd character
git subtree split --prefix=worlds/kanto -b split-kanto
git subtree split --prefix=worlds/_base -b split-base

cd ../world-kanto
git init -b master
git fetch ../character split-kanto
git reset FETCH_HEAD          # history from character; the working files (current Kanto) are left as they are
git add -A && git commit -m "Kanto: changes since the split"
# same in ../world-base with split-base; then `git branch -D split-kanto split-base` in character
```

### 2. Publish them

Create the repos on GitHub (for example `Spriteworld/world-kanto`) and push each one:

```bash
cd ../world-kanto && git remote add origin git@github.com:Spriteworld/world-kanto.git && git push -u origin master
```

### 3. Submodule them into character

`worlds/kanto` and `worlds/_base` are still in character's index. Drop them from it first:

```bash
cd character
git rm -r --cached -q worlds/kanto worlds/_base
git submodule add git@github.com:Spriteworld/world-kanto.git worlds/kanto
git submodule add git@github.com:Spriteworld/world-base.git worlds/_base
git submodule add git@github.com:Spriteworld/_mapbuild.git worlds/_mapbuild
```

### 4. Submodule them into the world editor

```bash
cd worldeditor
git submodule add git@github.com:Spriteworld/world-kanto.git worlds/kanto
git submodule add git@github.com:Spriteworld/world-base.git worlds/_base
git submodule add git@github.com:Spriteworld/_mapbuild.git worlds/_mapbuild
```

To submodule before publishing, use the local folder as the URL
(`git -c protocol.file.allow=always submodule add /srv/www/linky/spriteworld-claude/world-kanto worlds/kanto`). Point
it at GitHub later with `git submodule set-url worlds/kanto <url>`.

After the submodules are in, the `../world-*` folders are only extra clones. Keep them for working on a world
outside both projects, or delete them.

## Day to day

- Clone with `git clone --recurse-submodules`, or run `git submodule update --init` after a plain clone.
- Changing a world: commit inside `worlds/<id>` (it is its own repo), push it, then commit the updated submodule
  pointer in character (and in the editor) so they pick up the new version.
- The editor writes into its own `worldeditor/worlds/<id>` checkout. A save there reaches the game only after that
  commit is pushed and character's submodule is updated.
- The desktop editor (`character/worldeditor.exe`) uses the `worlds/` folder next to the exe, which is character's
  submodules. Its zip ships a copy of `worlds/` in the same layout (`_mapbuild/update_maps.py`).

## Adding a world

Create a `world-<id>` repo, submodule it at `worlds/<id>` in character (and the editor), then register it in
`character/worlds/manifest.js` ([worlds.md](worlds.md)). The editor's "create world" makes a plain folder under
`worlds/`. Turn that folder into a repo and a submodule yourself.
