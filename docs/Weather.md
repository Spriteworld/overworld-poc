# Weather Effects

Per-map atmospheric effects driven by post-FX shader pipelines. Each weather type is a self-contained `*Fx` controller that owns a Phaser pipeline instance on the scene's main camera (or, in the case of fog, also touches pointlight radii). Weather is selected by a `weather_type` enum on the map's Tiled `map-settings`, with optional per-zone swapping in the merged-world scene (cross-faded, see [Changing weather](#changing-weather-fades)) and a debug-flag override for testing.

## Quick reference

| `weather_type` | Effect | Drift / motion | Notable interactions |
|---|---|---|---|
| `none` | (no effect) | — | — |
| `light_rain` | Sparse rain streaks, soft slate-blue tint | Wind gusts via layered sines | Bigger ripples on `sw_water` tiles |
| `heavy_rain` | Dense rain, deep tint, faster fall | Stronger wind, ~30% scene desat | As above; faster cycle |
| `light_fog` | Thin tileable cloud-noise field | Right-to-left, ~2 px/s | **Pointlights ×1.5 radius** |
| `fog` | Thicker cloud-noise field | Right-to-left, ~3 px/s | **Pointlights ×1.5 radius** |
| `harsh_sunlight` | Contrast boost + warm tint, no animation | Static grade | **Forces TimeOverlay → Day** |
| `sandstorm` | Muddy-orange wash + warm sand specks | Right-to-left, 80 px/s | Texture-driven particle layer |
| `snow` | Three layered flake pools (~225 flakes), cool tint | Slow fall, light drift | Texture-stamped flakes (`snow0`, `snow1`) |
| `heavy_snow` | All 408 flakes, deeper tint, contrast boost | Fast fall, strong slant | As above |

Defaults live in each Fx controller's `*_VARIANTS` table — copy a row and tweak to define a new variant.

This is overworld weather only. It is not passed into battles (`src/battle/toBattleConfig.js` sets no `field.weather`).
Battle weather belongs to battle-pr ([Generations.md](../../battle-pr/docs/Generations.md)).

## File layout

```
worlds/_base/shaders/
  rain-post-fx-pipeline.ts       — procedural rain shader
  fog-post-fx-pipeline.ts        — texture-tiled fog shader
  sandstorm-post-fx-pipeline.ts  — texture-tiled sand particle shader
  snow-post-fx-pipeline.ts       — texture-stamped snowflake shader (snow and heavy_snow)
  sunlight-post-fx-pipeline.ts   — static colour grade
  keys.js                        — SHADER_KEYS.RAIN / HEAVY_RAIN / FOG / SANDSTORM / SNOW / HEAVY_SNOW / SUNLIGHT …
  index.js                       — pipeline registration

src/objects/
  RainFx.js                      — controller + RAIN_VARIANTS
  FogFx.js                       — controller + FOG_VARIANTS
  SandstormFx.js                 — controller + SANDSTORM_VARIANTS
  SnowFx.js                      — controller + SNOW_VARIANTS
  SunlightFx.js                  — controller + SUNLIGHT_VARIANTS
  weatherFx.js                   — weather_type → controller dispatch (spawnWeather, WEATHER_SLOTS)
  fxFade.js                      — attachPostPipeline, fadeWeatherFx, WEATHER_FADE_MS

worlds/_base/shaders/ (textures)
  fog_diagonal.png               — cloud-noise texture
  fog_horizontal.png             — cloud-noise texture (FogFx randomises)
  sandstorm.png                  — sand-particle texture
  snow0.png, snow1.png           — snowflake stamps
```

The pipeline keys are registered in `worlds/_base/shaders/index.js` once at boot. Each controller adds its shader to the scene's main camera at construction time with `attachPostPipeline(camera, key)` (`fxFade.js`). That keeps the pipeline *instance* and removes only that instance on `destroy()`. Use it rather than `setPostPipeline` + `getPostPipeline(key)`, because during a fade two instances of the same shader can be on the camera at once.

## Authoring weather on a map

Weather is a single string on the map's `map-settings` property. Edit in Tiled or directly in the JSON:

```json
"properties": [{
  "name": "map-settings",
  "type": "class",
  "value": {
    "weather_type": "fog"
  }
}]
```

Valid values are listed in `spriteworld.tiled-project` and mirrored in `worlds/_base/tileset/objecttypes.json` (the Tiled enum is `weather-type`, id `93`; it currently lists `none`, `light_rain`, `heavy_rain`, `fog`, `light_fog` and `harsh_sunlight`, so `sandstorm`, `snow` and `heavy_snow` have to be typed in). They must match the keys in the relevant `*_VARIANTS` table — this lookup is how dispatch resolves which controller to spin up:

```js
// GameMap.loadMap
this.currentWeatherType = this.game.config.debug.forceWeatherType
  ?? this.getMapSetting('weather_type', 'none');
spawnWeather(this, this.currentWeatherType, { rainCfg: /* debug.rain override */ });

// weatherFx.js — spawnWeather looks the type up in every *_VARIANTS table
// and puts the controller on its scene slot (rainFx, fogFx, sandstormFx,
// snowFx, sunlightFx).
```

Variant tables are intentionally disjoint, so at most one weather effect fires per map.

### Per-zone weather (merged world only)

`KantoWorld` is a single Phaser scene rendering the merged Kanto map; "zones" are objects on the `maps` objectgroup in `worlds/kanto/master/maps/kanto.json`, each carrying their own `map-settings`. `KantoWorld._initLocationZones` records every zone's `weather_type`. When the player starts a step into another zone, `_checkForWeather` calls `GameMap.setWeather(next)`, which fades the old weather out and the new one in (next section). The check on the spawn tile passes `{ duration: 0 }`, so the weather you arrive in starts at full strength; a warp arrival is already fading in from black.

Standalone scenes (e.g. the `KantoCeruleanCity` direct-launch path) read the map's top-level `weather_type` once in `GameMap.loadMap` and never swap. Any `GameMap` scene can still call `setWeather(type)` (from a script, say) and gets the same fade.

### Changing weather (fades)

`GameMap.setWeather(type, { duration = WEATHER_FADE_MS })` changes the map-level weather. `WEATHER_FADE_MS` is 1500 ms (`src/objects/fxFade.js`).

- **Every weather shader has a `uFade` uniform** (0–1). The last line of each shader mixes the finished effect against the untouched source: `gl_FragColor = vec4(mix(src.rgb, col, uFade), src.a)`. Each pipeline has `setFade(v)`. Each controller has `setFade(v)` and a `fade` property; RainFx passes the value on to its puddle pipeline too.
- **The old weather fades out, the new one fades in, at the same time.** The old controller comes off its scene slot straight away, so `scene.sunlightFx` and the others only ever name the *current* weather. It waits in `scene._retiringWeather` until `fadeWeatherFx` (a Phaser counter tween, `Sine.easeInOut`) reaches 0, and is then destroyed. GameMap keeps updating retiring controllers each frame, so rain keeps falling while it fades. Scene shutdown destroys any that are still fading.
- **Turning back mid-fade:** a fade restarts from the controller's current value and takes a proportional share of the duration, so walking back and forth over a boundary never pops.
- **Same effect, two variants** (light rain → heavy rain): two instances of one shader are on the camera together. That works because controllers hold their own pipeline instance (`attachPostPipeline`), and RainFx numbers its puddle-mask texture per instance.
- **Fog's light boost follows the fade.** Lights are scaled by `1 + (boost − 1) × fade`, taking the strongest of the scene's live fogs (`applyFogLightBoost` in `FogFx.js`). Each light stores the multiplier it currently has in `_fogBoosted`, so cross-fading two fogs hands the lights over without a jump.
- **Time-of-day tint eases too.** Harsh sunlight pins TimeOverlay to `day`, so entering or leaving it at night changes the tint. `TimeOverlayFx` eases between presets over the same `WEATHER_FADE_MS` instead of snapping, which also smooths the clock rolling from one period to the next.
- **Pipeline order:** `attachPostPipeline` puts a camera pipeline that's added after the map has loaded *before* the time-of-day tint, so weather that fades in at night is still tinted.

Effect-zone weather (`effect_zone` objects, `heavyRainFx` / `heavySnowFx`) is static: it's masked to its zone and never swapped or faded.

### Effect zones

An `effect_zone` object (the `effectzone` map plugin, `src/objects/interactables/effectzone.js`) puts an effect on
part of a map. Its `effect_type` is one of `darkness`, `light_rain`, `heavy_rain`, `fog`, `light_fog`, `sandstorm`,
`snow`, `heavy_snow` or `harsh_sunlight`. Zones of one type share a mask (see [Mask textures](#mask-textures)), and
`feather` softens its edge.

### Cave darkness and Flash

`src/objects/Darkness.js` is a camera shader that blacks out everything outside a circle of light round the player
(2.5 tiles). A map gets it when its `can_see` map flag is `false` (the same flag stops trainers seeing you), or inside a
`darkness` effect zone. `light` objects on the map register their own circles with it. When the `has_flash` game flag
is set, **F** uses Flash: the circle grows to 7 tiles over 500 ms. Scripts can change it with `darkness_enable`,
`darkness_disable` and `darkness_set_radius` (docs/scriptables.md).

## Debug overrides

Two flags on `game.config.debug` short-circuit the authored value:

- `debug.forceWeatherType` (string) — pins the active weather to a single variant. Test-harness scenarios in `src/test-map/maps.js` use this to stage every weather type from the same Cerulean spawn.
- `debug.rain` (boolean) — legacy global toggle, forces the `heavy_rain` preset everywhere.

Both are honoured in `GameMap.loadMap` and `KantoWorld._checkForWeather`. Per-scenario debug state is plumbed through `setStartDebug` in the test harness — see `docs/editing-maps.md` if you're extending that.

## Pipeline stack order

The post-FX pipelines all attach to the same camera, so order matters. Each controller attaches its pipeline in its constructor (`attachPostPipeline`); Phaser executes them in list order, which is the order they were added, except that a weather pipeline added after load is moved in front of the time-of-day tint. `GameMap.loadMap` adds them like this:

```
source → water-mask (floor layer) → rain → fog → sandstorm → sunlight → time-overlay
                                    └─ camera-attached ─────────────────────────────┘
```

Practical implications:

- **WaterFx** runs on the floor *layer*, not the camera, so it doesn't share the stack.
- **RainFx / FogFx / SandstormFx** all paint over the source before time-of-day tinting. A foggy night looks foggy *and* tinted blue, not vice versa.
- **TimeOverlay** is the last pass, so it tints the entire weather composite. **SunlightFx forces TimeOverlay to the `day` preset** (see `src/scenes/misc/TimeOverlay.js`'s `update` resolution order) — otherwise harsh sunlight at 3 AM would look incoherent.

## Mask textures

The shaders find water, puddle ground and weather zones by sampling mask textures. Each mask covers the whole map at **one pixel per tile**, not one per world pixel. They are built with `buildTileMask()` in `src/objects/tileMask.js` (the `effectzone` zone masks use the same idea). Shaders sample a mask at `worldPx / uMapSize`, with `uMapSize` given in world pixels, so the texture's resolution doesn't affect the UV maths. Nearest filtering keeps tile edges hard.

Never build a texture at world-pixel size. The stitched `KantoWorld` is 13984×13344 px, and a texture that big fails to allocate (`framebuffer incomplete`) or uses about 750 MB of GPU memory. Its masks are 437×417.

The surf trail is the exception, because its rings need real pixels. `WaterFx` draws it into a texture the size of the camera view plus a 64 px margin. Every frame it tells the water pipeline where that rectangle sits in the world (`setTrailRect` → `uTrailOrigin` / `uTrailSize`). If the zoom changes, the texture is resized and rebound with `setTrailTexture`.

| Surf trail (`waterfx-compare`: shader on the left, raw tiles on the right) | Rain on the stitched `KantoWorld` (437×417 masks) |
|---|---|
| ![Surf trail and water shader](screenshots/waterfx-surf-trail.gif) | ![Rain over Pallet Town in KantoWorld](screenshots/kantoworld-rain.gif) |

## Per-effect notes

### RainFx

Procedural — no texture asset. Two-phase per cell-grid drop: streak then ring splash. Splash variant on `sw_water` tiles is a longer-lived expanding ring (mirrors the surf-trail look in `WaterFx`). Wind comes from three layered slow sines. See the comment block at the top of `rain-post-fx-pipeline.ts` for the cell-grid randomization scheme — anti-pattern fixes (per-cycle re-randomization, brick-row stagger, mediump precision wraps) all live in there.

| Light rain | Heavy rain (darker puddle ground) |
|---|---|
| ![Light rain in Cerulean City](screenshots/weather-light-rain.gif) | ![Heavy rain in Cerulean City](screenshots/weather-heavy-rain.gif) |

### FogFx

Two-layer texture sample with `fract()` UV wrap (no GL `REPEAT` setup needed). The texture key randomises between `FOG_TEXTURES` at construction so back-to-back zones look different — pin a specific one via `opts.texture` if needed. **Fog also applies a `lightRadiusBoost` (×1.5) to every pointlight on the map** to suggest scattered glow; the boost is applied on the first `update()` tick (after `plugin.init()` has created the lights) and restored on `destroy()` via a `_fogBoosted` tag stamped on each light.

Caveat: glowing lights (`glow: true` in Tiled) have an active tween targeting `radius * 3` (computed once at creation). The boost shifts the base radius but not the tween's endpoints, so glowing lights pulse between (boosted base) and (original peak). Static lights pulse cleanly.

### SandstormFx

Same texture-tiling pattern as fog but with a much faster drift (80 px/s) and `max(layer1, layer2)` blending so individual sand specks stay crisp rather than smearing into a haze. The texture's brightness drives an *additive* warm-coloured overlay on top of a muddy-orange scene-wide tint, so specks read as bright streaks rather than darkening pixels.

### SunlightFx

Static colour grade only — no animation, no per-frame state, an empty `update()` for parity with the others. Pipeline applies contrast boost (`1.55`), brightness lift (`0.05`), warm highlight tint (gated on `smoothstep(0.35, 0.85, lum)` so shadows keep their cool chroma), all blended against source by `uIntensity`. Tunable per-variant in `SUNLIGHT_VARIANTS`.

The Day-override hook in `TimeOverlay.update` checks `scene.sunlightFx` on any active scene and pins `time.day = true` — keeps the time-of-day shader from layering an evening or night tint on top, and also stops the Light plugin's `time.day` gate from firing torches.

## Adding a new weather variant

Two cases: a **new variant of an existing effect** (cheap), or a **new effect entirely** (more plumbing).

### New variant of an existing effect

1. Add a row to the relevant `*_VARIANTS` table in `src/objects/<Effect>Fx.js`. Use a unique key like `freezing_rain` or `dense_fog`.
2. Add the same key to the `weather-type` enum in both `spriteworld.tiled-project` and `worlds/_base/tileset/objecttypes.json`.
3. (Optional) Add a scenario in `src/test-map/maps.js` under the **Shaders / Effects** category for one-click testing.

That's it — `spawnWeather` (`weatherFx.js`) looks up by key for both `GameMap.loadMap` and `GameMap.setWeather`, so dispatch and fading are automatic.

### New effect entirely

1. Add `SHADER_KEYS.<NAME>` in `worlds/_base/shaders/keys.js`.
2. Write `worlds/_base/shaders/<name>-post-fx-pipeline.ts`. Cribbing from `fog-post-fx-pipeline.ts` (textured) or `sunlight-post-fx-pipeline.ts` (static grade) covers most cases.
3. Register the pipeline class in `worlds/_base/shaders/index.js`'s `PIPELINES` array.
4. (Optional) Add an asset to `worlds/_base/shaders/`, register a key in `src/asset-key.js`, and load it in `src/scenes/misc/Preload.js` alongside the existing shader assets.
5. Write `src/objects/<Name>Fx.js` exporting both the controller class and a `<NAME>_VARIANTS` table. Lifecycle hooks: constructor (`this.pipeline = attachPostPipeline(camera, key)`, set uniforms, `this.setFade(opts.fade ?? 1)`), `setFade(v)` (store `this.fade`, pass to the pipeline), `update(time, delta)` (per-frame uniforms, can be empty), `destroy()` (`camera.removePostPipeline(this.pipeline)` — the instance, not the key — plus any cleanup of side-effects like FogFx's light radius boost).
   The shader needs a `uFade` uniform, a `setFade` on the pipeline, and the `mix(src.rgb, col, uFade)` final line (copy any existing weather shader).
6. Add a `[slot, VARIANTS, Fx]` row to `WEATHER_TYPES` in `src/objects/weatherFx.js`, then tick the slot in `GameMap.updateCharacters` and destroy it on shutdown.
7. Add the new keys to the Tiled `weather-type` enum (`spriteworld.tiled-project` + `worlds/_base/tileset/objecttypes.json`).
8. Add scenarios in `src/test-map/maps.js`.

If your effect needs to interact with other systems (lights, mask textures, time of day), prefer reading them at `update()` time rather than coupling at construction — controllers are constructed before plugin.init() runs, so lights / mask textures may not exist yet. See `FogFx.update`'s `_lightsBoosted` flag for the deferred-application pattern.

## Testing

`e2e/movement.spec.js` → *zone weather* walks out of Pallet Town's rain onto Route 1 and back in `KantoWorld`, and checks the rain fades out and in over several frames (recorded per frame, since headless Chromium renders in software at about 10 fps). It also checks the rain sits before the time-of-day tint and that no pipeline is left behind.

Test-harness scenarios live in `src/test-map/maps.js` under the **Shaders / Effects** category. Each scenario:

- Launches `KantoCeruleanCity` (water tiles for rain interaction, lights at the gym for fog/night testing).
- Pins the player at `(22, 20)` — one tile south of the Pokémon Center door.
- Sets `debug.forceWeatherType` (or `debug.forceTimeOfDay`) via `setStartDebug`.
- Has a unique `id` so the URL hash round-trips correctly across reloads.

Combine `forceWeatherType` and `forceTimeOfDay` in a single scenario's `debug` block to stage compound conditions (e.g. heavy rain at night).

### Effect GIFs

`npm run gifs:fx` re-records the GIFs in `docs/screenshots/`. Run it after changing an effect. `npm run gifs:fx -- water` records only the clips whose name contains `water`.

`npm run gifs:fx:gpu` records on the real GPU for smoother clips. It works on Windows, Linux and macOS.

**One-time setup on a new machine (Windows included):**
- `npm install`. The sibling `../data` and `../battle-pr` checkouts must be present.
- Install Playwright's Chromium: `npx playwright install chromium`. If that prints nothing, which can happen on Windows when `node_modules` came from Linux, run `node node_modules/playwright/cli.js install chromium`.
- Python 3 with Pillow: `pip install -r worlds/_mapbuild/requirements.txt`. The script tries `python3`, then `python` (on Windows it tries `py -3`, then `python`, then `python3`).

**Windows on the server's checkout (the `Y:` share):** that `node_modules` was installed on Linux, so it only has the Linux builds of esbuild and Rollup, and Vite can't start on Windows. Run the dev server on the Linux box and point the script at it. Only Chromium and the GIF step then run on Windows:

```
# on the server
npm run dev                      # listens on 0.0.0.0:8085

# on Windows, in the character folder
npm run gifs:fx:gpu -- --url=http://<server>:8085
npm run gifs:fx:gpu -- water --url=http://<server>:8085
```

The GIFs are written to `docs/screenshots/` in the checkout the script runs from, which is the share. If Vite fails to start, the script prints Vite's own error and suggests `--url`.

**How it works:**
- `scripts/fx-gifs.mjs` holds the clip list. Each clip gives a `test.html` hash (a test-map id, or `scene:<Key>` such as `scene:KantoWorld`), how long to record, keys to hold, and optionally a time of day.
- Without `--url`, the script starts one Vite server on a free port, so it can't clash with a dev server or another session.
- For each clip it waits until the map is actually ready. It uses the same check as `waitForMap` in `e2e/fixtures.js`, with no fixed sleeps.
- It then pins the time of day (default `day`, so the GIFs don't depend on the clock) and clears the map-name toast. After a 4 s settle it records the game canvas through the DevTools screencast.
- `scripts/frames_to_gif.py` assembles the frames. Each frame keeps its real duration, so the GIF plays at game speed. Frames are capped at 12 fps (`MAX_FPS` in `fx-gifs.mjs`).
- **Default mode** is headless with software WebGL (SwiftShader). It works anywhere, including servers with no GPU, but the game only reaches about 5–15 fps, so clips are choppy.
- **`--gpu` mode** drops SwiftShader and opens a visible Chromium window, because headless Chromium often falls back to software rendering even when a GPU is present. Leave the window uncovered and unminimised while it records, or Chromium may throttle rendering. If the GIFs come out no smoother, the GPU was blocklisted or the drivers aren't exposed to Chromium. Open `chrome://gpu` in the Playwright Chromium to check.
- Water clips are the expensive ones. The shader changes almost every pixel in every frame, so the 6 s surf-trail GIF is about 4 MB, compared with 120 KB–1.5 MB for the rest. Keep water clips short, or lower `MAX_FPS`.
