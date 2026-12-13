# Audio

All game sound goes through `src/utilities/AudioManager.js`. It has two channels:

- **BGM:** one music track at a time (`playBgm`, `lazyLoadBgm`), at the *BGM volume* option.
- **SFX:** any number of sound effects (`playSfx`), at the *SFX volume* option.

Both options run 0–20. At 0 nothing on that channel loads or plays. Battle music belongs to battle-pr's battle scene (`@spriteworld/battle`; [Scene.md](../../battle/docs/Scene.md)), which gets its volumes from `src/battle/toBattleConfig.js`.

## Where the music comes from

Tracks are listed by key in `worlds/_base/sounds.json` and each world's `sounds.json` (`worlds/kanto/sounds.json`). `src/worlds/registry.js` merges them into `SOUND_REGISTRY.bgm`. A key may be written with or without its extension (`pallet` or `pallet.mp3`).

| Where | Set by | Played by |
|---|---|---|
| A map | `bgm` in the map's `map-settings` (or the scene config's `bgm`) | `GameMap.loadMap` → `lazyLoadBgm` |
| A zone of a merged world (`KantoWorld`) | `bgm` in the zone's `map-settings` on the `maps` objectgroup | `KantoWorld._checkForBGM`, when the player enters the zone |
| A script | `bgm_start` / `play_sound` with `"channel": "bgm"` | `src/scriptrunner/commands/audio.js` |

`lazyLoadBgm` loads a track the first time it's asked for, then plays it. If another track is asked for while it is still loading, the first one never starts. A zone with no `bgm` keeps whatever is playing, so walking from Pallet Town onto Route 1 keeps Pallet Town's music.

## Changing track (cross-fade)

When a new track starts while another is playing, the two **cross-fade** over `BGM_FADE_MS` (1000 ms, in `AudioManager.js`). The old track fades out and is destroyed when it reaches silence. The new one starts silent and fades in.

- **Turning back:** asking for a track that is still fading out fades that same sound back up, from wherever it had got to, instead of restarting it. A fade that is reversed takes only as long as the distance it has to go back.
- **Timing:** fades run on the game's `step` event, not a scene's tweens, so they finish even while the map scene sleeps under a battle.
- **Volume:** a track's volume is the BGM option × its own fade (0–1), so changing the option mid-fade keeps the fade. Muting (volume 0) stops the fading track too.
- **No fade:**
  - With nothing playing, a track starts at full volume. That is the case after a warp, because the old map's shutdown stops its music.
  - Asking for the track that is already playing restarts it.
  - `{ fade: 0 }` (`playBgm` / `lazyLoadBgm`, or `"fade": 0` in a script) cuts straight over.
- **Stopping:** `stopBgm`, `stopByKey`, `stopAll` and scene shutdown also stop a track that is fading out. `stopSfx` leaves it alone.

## Jingles (item-get fanfare)

Getting an item plays the `item_get` SE (`worlds/_base/soundfx/item_get.wav`), PokéRogue's item fanfare (`assets/audio/se/item_fanfare.wav`), while the item's box shows for `ITEM_GET_MS` (2.1 s, the fanfare's audible length) (`src/utilities/itemGet.js`). A key item plays `key_item_get` instead (`worlds/_base/soundfx/key_item_get.mp3`, PokéRogue's BW minor fanfare, `assets/audio/bgm/bw/minor_fanfare.mp3`), and its box shows for `KEY_ITEM_GET_MS` (1.7 s; heard for about 1.57 s of its 1.91). `fanfareFor(id)` picks the SE and length. Getting the Pokédex (`set_flag has_pokedex`, `FLAG_GETS`) plays the key-item fanfare too. `duckBgm(scene, ms)` fades the music out under it (120 ms) and back in (600 ms) once `ms` have passed. It is timed on `step` like the fades. A track started meanwhile plays as usual.

Tests: `src/utilities/AudioManager.test.js` (unit). In `e2e/movement.spec.js`, *zone music* gives Route 1 a track and walks over the Pallet Town boundary and back. Its per-frame log reads `sound.currentConfig.volume`, because Phaser's `sound.volume` getter returns the Web Audio gain, which lags behind on the audio thread.

Weather changes between zones cross-fade the same way; see [Weather.md](Weather.md#changing-weather-fades).
