# Master maps in the world editor

A world's playable maps (`worlds/<world>/maps/*.json`) are **generated** from a few large
**master** maps in `worlds/<world>/master/maps/`. Each master holds many zones side by side. An edit
made to a generated map is lost at the next rebuild, so the world editor edits the masters: it opens
a master, focuses on one zone, saves the master, and then regenerates the world's maps with
`worlds/_mapbuild/update_maps.py`.

| World    | Masters |
|----------|---------|
| kanto    | `kanto.json` (overworld), `kanto_inside.json` (interiors), `kanto_dungeons.json` |

A world without a `master/maps/` folder is edited as before, one `maps/` file at a time.

## Zones

A zone is a `location` object (a rectangle) in the master's object layer called `maps`. The
object's name (PascalCase, e.g. `PalletTown`) is the zone's name. The generated file for a zone
(`pallet.json`) is the file whose scene key is that name, with or without the world's name in front
(`KantoPalletTown`). The editor uses this to find which zone a `maps/` file came from (`zoneForMapFile`
in `worldeditor/App.vue`). In order, it tries:

1. the file's own location names;
2. its scene keys, as given and without the world prefix;
3. the file name, with case and punctuation ignored (`route1.json` → `Route1`).

All 223 of Kanto's files resolve this way. A file that belongs to no zone stays editable.

## Using it

- **Maps** window: for a world with masters, it lists each master with its zones. Click a master to
  open all of it, or click a zone to open the master focused on that zone. The search box filters
  zones. The generated files are listed under *Generated maps*, for viewing only.
- **Toolbar**: a master picker and a zone picker. *Whole master* shows everything. The zone also
  filters the sidebar's object list.
- **Focus**: the preview fits the zone, frames it, and dims the rest of the master. Clicks outside
  the zone select nothing.
- **Generated map opened directly** (from the list, or from a URL): it is shown read-only, with a
  banner naming its master and zone and an *Edit in master* button. Save is disabled.
- **Warp "go to target"**: in a world with masters, it opens the master zone that the warp's scene
  key leads to.
- **URL**: `#/{world}/master/{file}` or `#/{world}/master/{file}/{zone}`.

## Saving

Save runs in three steps:

1. **Write the master.** The editor writes the master exactly as Tiled 1.12 writes a map
   (`worldeditor/utils/tiledJson.js`), so a master saved by the editor and the same master saved by
   Tiled are the same file, and a save changes only the lines that were edited:
   - `{ "compressionlevel":-1,` on the first line, keys sorted and written `"key":value`, 4 spaces
     of indent per level (+1 for keys), objects below the root starting on their own line.
   - Array items separated by `, `, with a line break before every `width`-th item (the map's
     width), which is what puts tile data in rows.
   - `/` escaped as `\/`, non-ASCII text as `\u00e9`.
   - The file's own line endings are kept: CRLF and no final newline when Tiled saved it on Windows.

   Saving a master Tiled wrote, unchanged, rewrites it byte for byte; the tests check this on every
   master. The scripts that generate masters write the same layout with
   `worlds/_mapbuild/tiled_json.py` (the Python twin of `tiledJson.js`): `build_kanto_frlg.py` (the
   three Kanto masters). So whichever of Tiled, the editor
   or a script wrote a master last, its diff shows only what changed. To put any other map JSON in
   Tiled's layout (its content is checked to be unchanged):

   ```bash
   python3 worlds/_mapbuild/tiled_json.py worlds/<world>/master/maps/<file>.json ...
   ```

2. **Check the file wasn't changed meanwhile.** The read returns a *stamp* (a content hash), and the
   write sends it back. If the file on disk has changed since it was opened (by a rebuild script, or
   by Tiled), the save is refused with "changed on disk" and the editor offers *Reload from disk*.
3. **Regenerate the maps** by running the map pipeline for the whole world (below). The status bar
   under the toolbar shows the result:

   | Colour | Meaning |
   |---|---|
   | green | the maps were regenerated |
   | yellow | nothing is generated from this master (its world has no `mapbuild.json`) |
   | red | the pipeline failed; *Show log* and *Rebuild again* are offered |

   After a failure the toolbar says "rebuild pending" until a rebuild succeeds.

## Regenerating the maps

After a save, the editor runs the map pipeline
([editing-maps.md](editing-maps.md#the-rebuild-pipeline)) from the project root (`character/`):

```
<python> worlds/_mapbuild/update_maps.py <world>
```

- **Which masters.** Only the masters the pipeline builds from: `<name>.json`, `<name>_inside.json` and
  `<name>_dungeons.json`, where `<name>` comes from the world's `master/maps/mapbuild.json`. Saving a
  master in a world without a `mapbuild.json`, or a master with another name, runs nothing.
  The editor says no maps were regenerated, which is not an error.
- **The whole world, every time.** A save runs every stage, then the world's `postBuild` scripts. It
  doesn't run just the saved master's stage, as the game's dev server does when Tiled saves a master,
  for two reasons. The outdoor stage numbers the tiles shared with interiors (`gid_map.json`), and the
  dungeons stage starts its numbers after the outdoor tileset's. So a change to one master can
  renumber the maps of another. A full run takes about 5 seconds for Kanto.
- **Zones** don't narrow the run: the pipeline has no per-zone option.
- **Result.** Exit code 0 means success. The editor shows stdout and stderr together as the log.
  Python gets `PYTHONIOENCODING=utf-8` and `PYTHONUNBUFFERED=1`; on Windows no console window opens.
  After 10 minutes the process is killed and the run reported as failed.
- **Packages.** The pipeline needs Pillow, listed in `worlds/_mapbuild/requirements.txt`. Without Pillow it still
  exits 0 but leaves the compiled tileset PNGs as they were.
- **The game's dev server.** `npm run dev` in `character/` watches the masters too, so a save made in
  the editor also starts the game's own rebuild of that master's stage. The two runs write the same
  files at the same time. If one of them reports a JSON error, run *Rebuild again*.

`runRebuild` in `worldeditor/server/worldsApi.js` (web) and `run_pipeline` in
`worldeditor/src-tauri/src/masters.rs` (desktop) run it. `worldeditor/server/rebuild.test.js` covers
the arguments, the working directory, failure, and masters the pipeline doesn't build from.

## Which Python runs the pipeline

| Runtime | Python, first found of |
|---|---|
| Web (`npm run dev`) | `WORLDEDITOR_PYTHON`, else `python3` (`python` on Windows) |
| Desktop | `WORLDEDITOR_PYTHON`; `python/` in the app's resources; a `python/` folder next to the executable; `python3`/`python` on the PATH |

The desktop app is meant to carry its own Python, so the Windows exe works on a machine with none
installed. It is a portable [python-build-standalone](https://github.com/astral-sh/python-build-standalone)
build (`install_only_stripped`), fetched by a script. With Pillow it is about 87 MB unpacked for
Windows:

```bash
cd worldeditor
npm run python:fetch        # for this machine → src-tauri/target/release/python/
npm run python:fetch-win    # for the Windows exe → src-tauri/target/x86_64-pc-windows-msvc/release/python/
# options: --target <triple> --out <dir> --python 3.12 --release <tag> --requirements <file>... --if-missing
```

The script installs `worlds/_mapbuild/requirements.txt` into the runtime. For another platform
(such as Windows from Linux), it fetches that platform's wheels with this machine's pip
(`--only-binary=:all: --platform win_amd64`), so the packages must publish wheels.

To ship the Windows build, copy `python/` next to `worldeditor.exe`:

```
worldeditor.exe
python/
  python.exe
  Lib/...
worlds/
  _base/
  _mapbuild/
    update_maps.py
  <world>/...
```

The runtime is not a Tauri resource: `tauri-build` checks resource paths when it compiles, which
would force every build to fetch Python first. The folder beside the exe is found at run time
instead.

## API

| Method | Web endpoint | Tauri command | |
|---|---|---|---|
| GET | `/api/worlds/{world}/masters` | `list_masters` | `[{ file, width, height, tilewidth, tileheight, zones: [{ name, x, y, width, height }] }]`; only files that are Tiled maps |
| GET | `/api/worlds/{world}/masters/{file}` | `read_master` | `{ text, stamp }`: the raw file text, so its layout can be kept |
| PUT | `/api/worlds/{world}/masters/{file}` | `write_master` | `{ text, stamp }` → `{ ok, stamp }`; 409 (Tauri: error) if the stamp is stale; the text must be a Tiled map |
| GET | `/api/worlds/{world}/masters/{file}/tilesets` | `get_master_tilesets` | as for maps |
| POST | `/api/worlds/{world}/masters/{file}/rebuild` | `rebuild_master` | → `{ ran, ok, code, log }`: runs `worlds/_mapbuild/update_maps.py <world>`. `ran` is false (and `ok` true) for a master the pipeline doesn't build from |

The web stamp is a SHA-1 hash and the Tauri stamp a 64-bit hash plus the length. The client only
compares stamps from the backend that issued them.

## Rendering large masters

`kanto.json` is 536×445 tiles (17152×14240 px), too big for the single full-map canvas the preview
used before. `MapPreview.vue` now draws the tile layers in chunks of 64×64 tiles:

- Each chunk is drawn at a power-of-two scale near the current zoom.
- Chunks are built a few per frame and kept in an LRU cache of about 96 megapixels.
- While a chunk is being built at the new scale, the nearest cached scale is shown.
- Chunk edges are rounded to device pixels, so chunks meet without seams at any zoom or display
  scaling.
- Objects outside the view are skipped.
