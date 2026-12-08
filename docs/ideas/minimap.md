# Auto-Generated Gen3-Style Minimap

Status: **exploratory idea**, not committed to.

> **Status (2026-12-07):** not implemented; this page is still a plan. Paths below were updated for the `worlds/`
> layout (master maps in `worlds/kanto/master/maps/`, tilesets in `worlds/_base/tileset/`).

Rough thought: we already have the master Kanto tilemap and its per-tile GIDs. A Gen3-style minimap (FRLG Town Map / RSE PokéNav view) is basically that same world, quantised to one pixel per tile, pushed through a hand-picked palette that matches the retro "map" aesthetic. Since the world-map data changes only when someone edits `kanto.json` in Tiled, the minimap is a pure derivative artefact — cache it as a PNG + JSON sidecar, regenerate only when the source changes. A small Python script alongside the map pipeline (`worlds/_mapbuild/`) can own this.

---

## 1. What "Gen3-style" means concretely

Looking at official FRLG Town Map and RSE PokéNav Region Map references (the real references — described, not linked):

- Very low resolution — ~128–160 px wide for the whole region.
- Limited palette, ~8 colours: dark green (forests), light green (grass), sand/tan (routes), brown (mountain), blue (water), grey (buildings/cities), dark blue (cave mouths), black (outlines).
- Town shapes are simplified blobs, not faithful building outlines.
- Routes are narrow paths threading between regions.
- A one-pixel dark outline around the landmass to read cleanly on the menu background.

So it's more than "zoom out and alpha-blend"; it's a stylised summary. But most of the stylisation can fall out of a palette-mapping pass if we pick the palette well — the source Gen 3 tiles are already palette-limited.

---

## 2. Why auto-generate (vs. hand-paint once)

- `kanto.json` changes whenever a new route / town / zone is added or re-shaped. Hand-painted minimaps rot fast.
- Per-town `visited_*` flag highlighting (see `fly.md`) wants accurate zone rectangles — which we already author in the `maps` objectgroup of `kanto.json`. Auto-generating means the minimap inherits those rectangles for free.
- A new map added to the map pipeline should surface on the minimap without manual work.
- Hand-painted stays an option if the auto-generated output looks too mechanical; the two aren't mutually exclusive.

---

## 3. Inputs the script already has

- `worlds/kanto/master/maps/kanto.json` — full master tilemap edited in Tiled (tile layers + the `maps` objectgroup defining zone rectangles + a `location` objectgroup for sub-zones).
- `worlds/kanto/maps/kanto.world` (generated) — per-file offsets, though since we're drawing from the master directly that's secondary.
- `worlds/_base/tileset/gen3_outside.json`, `animated_grass.json` and `outside.json` (+ `.png`) — the tilesets the Kanto master uses. Each tile has properties (via the Tiled tile-properties system) for things like `collides`, `surf`, `grass`.
- `worlds/_base/tileset/gen3_outside.png` — the main outdoor tileset image.

The zone list is an explicit objectgroup — we don't have to segment the image, we can label a zone by the rectangle it lives in.

---

## 4. Generator pipeline (first cut)

A new script, e.g. `worlds/kanto/master/maps/generate_minimap.py`, run from the existing `npm run maps:kanto` flow (e.g. as a `postBuild` entry in `worlds/kanto/master/maps/mapbuild.json`, next to `export_scripts.py`):

```text
kanto.json ──► tile-grid (W × H of GIDs)
                 │
                 ▼
    classify_tile(gid, tile_props) ──► terrain category
                                           │
                                           ▼
                                    palette[category] ──► RGB pixel
                                                            │
                                                            ▼
                                                   raw minimap PNG (1 px per tile)
                                                                  │
                                                                  ▼
                                              post-process (outline, dilate, blur-then-quantise)
                                                                  │
                                                                  ▼
                               src/assets/minimap/kanto.png  +  kanto.meta.json
```

**Step 1 — Load and classify.** For each tile position in `kanto.json`'s outdoor layers (`ground`, `floor`, `top` — skip `sky`), look up the GID's tile properties in the tileset and pick one of ~8 terrain categories:

| Category | Source heuristic |
|----------|------------------|
| `water`    | tile has `surf` property, OR its GID falls in the blue water tile range of the tileset |
| `sand`     | GID range of the beach / path tiles |
| `grass`    | GID range of grass tiles + tiles tagged `encounter` (tall grass) fold in |
| `forest`   | GID range of tree tiles + dense tree clusters auto-darken after step 3 dilation |
| `mountain` | GID range of rock/cliff tiles, `collides` + certain top-layer tiles |
| `route`    | default fallback for walkable tiles that don't match the above |
| `building` | tiles belonging to town-building footprints (detected via zone rects + collides) |
| `cave`     | warp-tile locations that land on an indoor scene (cross-reference `interactions` layer) |

The GID ranges are read from the tileset JSON once and hard-coded as constants at the top of the script — simple, stable, easy to hand-tune when a new tile family lands.

**Step 2 — Palette map.** Apply a hand-picked Gen 3 palette keyed by category. Keep the palette at the top of the script so tweaking the look is a single-file edit. PIL's `ImageDraw` is enough for this; no need for PIL.Image.quantize — we output pre-quantised pixels directly.

**Step 3 — Post-process.** Still on the pixel grid:

1. **Dilate** forest/mountain blobs by 1 pixel to smooth jagged edges from scattered single-tile trees.
2. **Outline** the landmass: where a water pixel neighbours a non-water pixel, plant a 1-px dark outline. One 3×3 neighbour scan.
3. **Skeleton-thin routes** between towns so they read as lines, not strips. Optional v2.
4. **Anti-alias down-scale** (optional) from 1 px/tile to 0.5 px/tile if the output turns out too large. Gen 3 minimaps are closer to 0.5–1 px/tile depending on region size.

**Step 4 — Emit.** Two files:

- `src/assets/minimap/kanto.png` — the rendered minimap at whatever scale we settle on.
- `src/assets/minimap/kanto.meta.json` — machine-readable sidecar:

  ```json
  {
    "version": 1,
    "source_hash": "<sha256 of kanto.json + tileset>",
    "scale":  { "tilePx": 4, "mapTileSize": 32 },
    "size":   { "width": 340, "height": 260 },
    "zones":  [
      { "name": "PalletTown",    "rect": [24, 220, 52, 240], "scene": "KantoWorld", "flag": "visited_pallet"   },
      { "name": "Route1",        "rect": [24, 180, 52, 220], "scene": "KantoWorld" },
      { "name": "ViridianCity",  "rect": [12, 140, 48, 180], "scene": "KantoWorld", "flag": "visited_veridian" }
    ]
  }
  ```

  — `rect` is in minimap-pixel space, pre-resolved. Consumers (`TownMap` scene in `fly.md`, a PauseMenu map screen, Pokédex area pages) don't redo coordinate maths; they just look up zone-rect and flag.

**Step 5 — Cache key.** `source_hash` lets the script short-circuit: if the hash of `(kanto.json + its tilesets + palette.py)` hasn't changed, skip regeneration. CI and `npm run maps` can both call the script unconditionally and pay nothing when inputs are stable.

---

## 5. Runtime consumption

- `fly.md`'s `TownMap` scene loads `kanto.png` as the background (swaps out the "static image" v1 or the "mini-tilemap" v2 for this generated image as v1.5).
- Zone rects from `kanto.meta.json` drive cursor-selectable markers — no manual rectangle-authoring per town.
- The Pokédex area screen can reuse the same asset to highlight where each species appears.
- Because it's a PNG, a weather / time-of-day overlay (night palette shift, rain-darkened oceans) is a shader away.

---

## 6. When it falls short

- **New map "somewhere between" existing ones.** If a designer adds a cave or dungeon that only appears on an indoor map and has no outdoor footprint, the auto-minimap won't show it unless the `maps` objectgroup in `kanto.json` includes a representative rectangle (cave-mouth tile). That's fine — authoring a 1×1 rect is cheap. Same if two towns need a visible road that the landmass auto-pass didn't connect.
- **Stylisation limits.** The script can't invent the "slightly hand-drawn" wobble the real FRLG map has. It'll always look slightly grid-uniform. Mitigation: run a very small perlin-noise jitter on the outline-pass pixels. Optional.
- **Tiled GID reshuffles.** If the outdoor stage renumbers kanto-tileset GIDs (it can, when new tiles are added), the hard-coded GID ranges in the script become wrong. Mitigation: derive ranges from a `tag` written into the tileset JSON at authoring time, not from GID numbers. Or add a lint check that warns when an unknown GID appears in an outdoor layer.
- **Inside maps.** The script only handles outdoor layers. Interiors get no minimap — that matches the Gen 3 convention (interiors use the pause-menu "Area" / "Dungeon" entry, not the Town Map).

---

## 7. Script skeleton — illustrative, not literal

```python
#!/usr/bin/env python3
"""Generate a Gen3-style minimap PNG + metadata sidecar from kanto.json."""

import json, hashlib, pathlib
from PIL import Image

PALETTE = {
    'water':    (72, 128, 216),
    'sand':     (232, 208, 144),
    'grass':    (120, 200, 104),
    'forest':   ( 56, 144,  72),
    'mountain': (168, 136, 112),
    'route':    (208, 192, 144),
    'building': (184, 184, 192),
    'cave':     ( 40,  40,  56),
    'outline':  ( 16,  24,  40),
}

TILE_PX = 4  # output pixels per source tile

def classify(gid, props):
    if props.get('surf'):      return 'water'
    if props.get('encounter'): return 'grass'
    # … GID-range lookups against the master's tileset tags (gen3_outside.json, outside.json)
    return 'route'

def hash_inputs(paths):
    h = hashlib.sha256()
    for p in paths:
        h.update(p.read_bytes())
    return h.hexdigest()

def render(world_json):
    W = world_json['width']; H = world_json['height']
    img = Image.new('RGB', (W * TILE_PX, H * TILE_PX))
    # 1. walk outdoor tile layers, classify each GID, blit a TILE_PX × TILE_PX block
    # 2. dilate forests/mountains
    # 3. outline landmass
    return img

def emit_meta(world_json, out_path):
    zones = [
        { 'name':  obj['name'],
          'rect':  [obj['x'] * TILE_PX, obj['y'] * TILE_PX,
                    (obj['x'] + obj['width']) * TILE_PX,
                    (obj['y'] + obj['height']) * TILE_PX],
        }
        for obj in world_json['layers']['maps']['objects']
    ]
    out_path.write_text(json.dumps({ 'version': 1, 'zones': zones, ... }, indent=2))

if __name__ == '__main__':
    root = pathlib.Path(__file__).parent
    src  = root / 'kanto.json'
    out_png  = root.parent.parent / 'assets/minimap/kanto.png'
    out_meta = out_png.with_suffix('.meta.json')
    # … hash check, early-return if unchanged …
    data = json.loads(src.read_text())
    render(data).save(out_png)
    emit_meta(data, out_meta)
```

This is shape, not code — the real version lives alongside `worlds/_mapbuild/` and shares `lib.py`'s helpers.

---

## 8. Where it integrates

- `worlds/kanto/master/maps/generate_minimap.py` — the new script.
- `worlds/kanto/master/maps/mapbuild.json` — add `generate_minimap.py` to the `postBuild` list.
- `src/assets/minimap/kanto.png` + `kanto.meta.json` — generated artefacts; commit them so non-Python dev machines don't have to regenerate.
- `src/scenes/misc/TownMap.js` (proposed in `fly.md`) — loads the PNG + meta at scene create.
- `src/objects/menus/` — any future Pokédex-area or pause-menu map screen can reuse the same asset.

No sibling-package rebuild (`@spriteworld/battle` / `@spriteworld/pokemon-data`) — this is purely a character-package concern.

---

## 9. Open questions

- **Python deps.** None new: the map pipeline already requires Pillow for tileset rebuilds.
- **Regeneration on CI.** If we expect non-Python devs to land Tiled changes via PRs, the cached PNG might get out of sync. Worth a pre-commit hook or a CI check that runs the script and fails if the output diverges from what's committed.
- **Scale.** Gen 3 maps are roughly 8×8 zones = 240×160 px. Our Kanto is wider (routes + towns). Pick an output scale once the first render comes out — probably `TILE_PX = 2` or `3`, not `4`.
- **Coupling to `fly.md`.** The `flyDestinations.js` registry in `fly.md` and `kanto.meta.json` cover overlapping ground — one names scenes + warp-anchors, the other names zones + rects. Keep them separate; one is UI-runtime data (fly targets), the other is art-pipeline data (where to draw markers).
