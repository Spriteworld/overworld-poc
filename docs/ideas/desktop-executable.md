# Desktop Executable — Windows & Linux Build

> **Status (2026-12-07):** not implemented for the game; this page is still a plan. The world editor
> (`../worldeditor`) does ship as a Tauri 2 desktop app (`src-tauri/`, `npm run tauri:build-win`, copied to
> `worldeditor.exe` in this project): see [world-editor.md](../world-editor.md). That build is a working example of
> the Tauri setup proposed here.

Spriteworld ships today as a Vite-built static bundle intended for a browser. That's the right default for a POC — drop `dist/` on a web server, share the URL. But several features only make sense (or feel native) in a standalone executable: filesystem saves that survive browser-cache clears, local game installs alongside mainline fan ROMs, true fullscreen without browser chrome, an offline-playable build, and eventual distribution through itch.io / Steam / Flathub.

The mechanical question is *which web-to-desktop wrapper*. The real question is how to do it without breaking the web build, inflating the repo with native toolchains, or locking the project into a framework that makes future changes (Steam SDK, auto-updates, controller support) painful. This doc lays out the options, picks one, and plans the migration.

---

## Candidate Wrappers

All options below run on both Windows and Linux (and generally macOS too). They take Vite's `dist/` output and wrap it in a window — the difference is what that window is made of.

### Tauri 2 — **recommended**
- **Runtime:** native OS WebView (WebView2 on Windows, WebKitGTK on Linux). Rust bridges JS to OS APIs.
- **Bundle size:** ~5–15 MB per platform (the app doesn't ship a browser — it uses the one the OS already has).
- **Build output:** Windows `.msi` / `.exe`, Linux `.AppImage` / `.deb` / `.rpm`, via Tauri's built-in bundler.
- **Dev loop:** `tauri dev` proxies Vite's dev server into the webview with HMR intact — same iteration speed as `npm run dev`.
- **Tradeoffs:** Rust toolchain required on build machines (not on end-user machines). Linux uses WebKitGTK which historically lags Chromium on WebGL performance — needs real-world testing with Phaser's renderer before committing.

### Electron
- **Runtime:** bundled Chromium + Node.js. Same engine as Chrome.
- **Bundle size:** ~80–150 MB per platform (every install ships a full Chromium).
- **Build output:** via `electron-builder` — Windows installer, Linux AppImage/deb/snap, macOS DMG.
- **Dev loop:** load the Vite dev server URL in the Electron window during development; HMR works.
- **Tradeoffs:** large installs, more memory, slower startup. But maximally predictable — whatever works in Chrome works here. Mature tooling, huge ecosystem, every Stack Overflow answer exists.

### NW.js
- **Runtime:** bundled Chromium + Node.js. Same approach as Electron, different lineage.
- **Bundle size:** ~100–180 MB per platform (a hair larger than Electron in practice).
- **Build output:** Windows `.exe`, Linux tarball, macOS `.app` — `nw-builder` adds installer wrappers.
- **Dev loop:** launch NW.js with a flag pointing at the Vite dev URL or local folder; reload is manual unless you wire Vite's HMR client.
- **Tradeoffs:** used by some indie games (notably the original *Undertale* Windows builds and the *RPG Maker MV/MZ* runtime), so it has a genuine gamedev track record. But the ecosystem has shrunk — Electron pulled most of the oxygen in the 2020s, npm install counts are ~50× smaller. Pick Electron unless you have a specific reason (e.g. cloning an RPG Maker workflow).

### Wails v2
- **Runtime:** native OS WebView (same as Tauri: WebView2 / WebKitGTK). Go backend instead of Rust.
- **Bundle size:** ~10–20 MB per platform.
- **Build output:** `wails build` produces Windows `.exe`, Linux binary, macOS `.app`. Installer wrappers are third-party.
- **Dev loop:** `wails dev` proxies Vite with HMR — same feel as `tauri dev`.
- **Tradeoffs:** a real Tauri alternative if you prefer Go over Rust. Smaller ecosystem of plugins, no first-party updater, less mature bundler (no native `.msi` / `.deb` — you layer something like `wix` or `nfpm` on top). No reason to pick it over Tauri for this project since there's no existing Go code in the repo to reuse; listed here so the comparison is honest.

### Ultralight
- **Runtime:** custom lightweight HTML renderer (not Chromium or WebKit) designed specifically for embedding in games.
- **Bundle size:** ~20–30 MB per platform.
- **Build output:** you ship the Ultralight runtime as a DLL/SO next to a thin native host you write yourself. No built-in bundler.
- **Dev loop:** not a hot-reload-first tool — you rebuild the native host and relaunch.
- **Tradeoffs:** purpose-built for Phaser-style use cases — meant to embed a HUD/menu system inside a native game engine, with low overhead and good GPU integration. But: CSS/HTML/JS compatibility is narrower than Chromium or WebKit (subset of web standards), licensing is *free for personal and indie under $100k/yr revenue, commercial tiers above that*, and there is no turnkey "wrap a Vite dist/ folder" workflow — you'd build your own launcher. Only worth considering if Tauri Linux performance cratered *and* Electron's install size is a hard no, which combined is unlikely.

### Pake
- **Runtime:** Tauri under the hood — it's a CLI that wraps *any* URL in a pre-configured Tauri app.
- **Bundle size:** ~5 MB, matching plain Tauri.
- **Build output:** a ready-to-run `.app` / `.msi` / `.AppImage` from a single command.
- **Tradeoffs:** zero-config way to turn a hosted web game into a desktop shortcut — `pake https://game.example.com --name Spriteworld` and you're done. But it gives up the custom window config, FS plugin, save-file control, and CI integration that make Tauri worth picking in the first place. Useful for sharing an unofficial "just open the game in its own window" build, not a real distribution story.

---

## Recommendation: Tauri 2

Phaser is WebGL-heavy and save-state-heavy. Tauri wins the balance:

- **Small downloads** matter for a fan project — 15 MB vs 150 MB is the difference between "sure, I'll try it" and "I'll get to it later."
- **Native filesystem** through Tauri's FS API is exactly what Spriteworld needs for robust saves (see Save Migration below).
- **Web build stays intact** — Tauri layers on top of the existing Vite build, it doesn't replace it. The same `npm run build` output still deploys to a web server unchanged.
- **Rust exposure is minimal** — 90% of the work is config and JS-side API calls. The `src-tauri/` directory has maybe 50 lines of Rust unless you want to add custom native commands.

The WebKitGTK performance risk is real but testable. Phase 1 below is "get a window showing the game on both platforms" — that doubles as a perf smoke-test. If Linux WebGL is unusable, fall back to Electron with a known 100 MB cost.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────┐
│  Tauri shell (Rust, ~50 lines)                      │
│  ┌───────────────────────────────────────────────┐  │
│  │  OS-native WebView                            │  │
│  │  ┌─────────────────────────────────────────┐  │  │
│  │  │  Vite-built static bundle (dist/)       │  │  │
│  │  │    Vue 3 HUD + Phaser 3 canvas          │  │  │
│  │  │    (unchanged from web build)           │  │  │
│  │  └─────────────────────────────────────────┘  │  │
│  └───────────────────────────────────────────────┘  │
│                                                     │
│  Tauri IPC bridge                                   │
│    FS: read/write save files                        │
│    Window: fullscreen, title, size                  │
│    Shell: open URLs in system browser               │
│    Updater: optional auto-update channel            │
└─────────────────────────────────────────────────────┘
```

The Vue/Phaser code doesn't need to know it's in a desktop window *except* where it touches persistence. Everything else — input, audio, canvas, assets — works unchanged.

---

## Directory Layout

Introduce a new sibling workspace next to `character/`, `battle/`, `data/`:

```
spriteworld-claude/
├── character/       (existing)
├── battle/          (existing — local workspace package)
├── data/            (existing — local workspace package)
└── desktop/         ← new
    ├── src-tauri/
    │   ├── Cargo.toml
    │   ├── tauri.conf.json
    │   ├── build.rs
    │   ├── icons/
    │   │   ├── icon.png
    │   │   ├── icon.ico     (Windows)
    │   │   └── icon.icns    (macOS, future)
    │   └── src/
    │       └── main.rs      (~50 lines)
    ├── package.json
    └── README.md
```

**Why a separate workspace rather than nesting inside `character/`?**

`character/` is the game. `desktop/` is a distribution target. Keeping them separate means:
- `character/` build stays identical for the web deploy.
- Tauri's Rust toolchain doesn't appear in `character/package.json`, where it'd annoy contributors on web-only work.
- A future `mobile/` (Capacitor) or `steam/` (electron-steam-boot) target slots into the same pattern.

`desktop/package.json` depends on `character/` workspace-style: its `tauri build` command points Tauri at `../character/dist/`. `tauri dev` points at `http://localhost:8085` (the Vite dev server).

---

## Save Migration — Filesystem vs localStorage

The game currently persists to `localStorage` under five keys (grep for them in `src/store/index.js:15-38` and `src/PhaserGame.vue:61`):

| Key | Contents |
|---|---|
| `sw_game` | playerName, money, currentMap, gameFlags, etc. |
| `sw_party` | Party Pokémon list |
| `sw_bag` | Items, balls, TMs, key items |
| `sw_pokedex` | Seen/caught entries |
| `sw_overworld` | Collected item tiles |

Plus two older `spriteworld_*` keys for gameflags/debug.

In a desktop build, `localStorage` still *works* — the webview has it — but it's tied to the webview's data directory, which is opaque, uncopyable between machines, and can get wiped on uninstall. A real save file under `%APPDATA%/Spriteworld/` (Windows) or `~/.local/share/spriteworld/` (Linux) is much better: it's user-readable, backup-able, and Steam Cloud / itch.io Manifest can sync it.

### Abstracting the storage layer

Introduce a thin storage interface:

```js
// src/utilities/storage.js (new)
const backend = window.__TAURI__ ? tauriBackend() : localStorageBackend();
export const storage = backend;

// localStorageBackend() wraps localStorage.getItem/setItem as-is.
// tauriBackend() wraps Tauri's fs plugin — reads/writes JSON files under appDataDir().
```

Then replace the direct `localStorage.getItem('sw_game')` calls in `src/store/index.js` with `await storage.get('sw_game')`, same for `set`. The store's `LOAD` mutation is already async-friendly (it's called after `loadGame()` returns), so going async is a one-line change.

Exact API surface:

```js
// src/utilities/storage.js
export const storage = {
  async get(key)          { /* returns parsed JSON or null */ },
  async set(key, value)   { /* stringifies and writes */ },
  async remove(key)       { /* deletes key */ },
  async listSaves()       { /* returns save slot metadata */ },
};
```

Tauri implementation uses `@tauri-apps/plugin-fs`:

```js
import { BaseDirectory, readTextFile, writeTextFile, remove } from '@tauri-apps/plugin-fs';

const opts = { baseDir: BaseDirectory.AppData };
async function get(key) {
  try {
    const raw = await readTextFile(`${key}.json`, opts);
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}
async function set(key, value) {
  await writeTextFile(`${key}.json`, JSON.stringify(value), opts);
}
```

### One-time migration on first desktop run

When the desktop build launches for the first time, the appdata dir is empty but the webview's `localStorage` may carry saves from earlier in-browser play. On first run, copy any present `localStorage` keys into the new filesystem location and leave a sentinel `migrated.json` so subsequent launches skip the copy. After migration, the filesystem is authoritative and `localStorage` is ignored.

---

## tauri.conf.json Essentials

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Spriteworld",
  "version": "0.1.0",
  "identifier": "com.spriteworld.game",
  "build": {
    "beforeDevCommand": "cd ../character && npm run dev",
    "beforeBuildCommand": "cd ../character && npm run build",
    "devUrl": "http://localhost:8085",
    "frontendDist": "../character/dist"
  },
  "app": {
    "windows": [{
      "title": "Spriteworld",
      "width": 800,
      "height": 600,
      "resizable": true,
      "fullscreen": false,
      "center": true,
      "minWidth": 640,
      "minHeight": 480
    }],
    "security": {
      "csp": "default-src 'self'; img-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:"
    }
  },
  "bundle": {
    "active": true,
    "targets": ["msi", "appimage", "deb"],
    "icon": ["icons/icon.png", "icons/icon.ico"],
    "category": "Game",
    "shortDescription": "Gen 3 Pokémon POC",
    "longDescription": "A Phaser 3 recreation of the Gen 3 Pokémon overworld and battle system."
  }
}
```

Key choices:
- **`identifier`** drives the app data directory name. Pick it once and never change it — changing later orphans everyone's saves.
- **`frontendDist`** points at `character/dist`, so `tauri build` invokes `npm run build` in character, then wraps the output.
- **`targets`** controls which installers/bundles are produced per OS. `msi` on Windows, `appimage` + `deb` on Linux.
- **CSP** is stricter than the web default because we know the origin is ourselves. No CDN scripts. This is a hardening freebie you get only in desktop mode.

---

## Build & Distribution

### Local developer builds

```bash
cd desktop/
npm install              # installs @tauri-apps/cli
cargo install tauri-cli  # or use the npm package's bundled binary
npm run tauri dev        # hot-reload against character/ Vite server
npm run tauri build      # produces an installer in src-tauri/target/release/bundle/
```

Output paths after `tauri build`:

| Platform | Bundle path |
|---|---|
| Windows | `src-tauri/target/release/bundle/msi/Spriteworld_0.1.0_x64_en-US.msi` |
| Linux | `src-tauri/target/release/bundle/appimage/Spriteworld_0.1.0_amd64.AppImage` |
| Linux | `src-tauri/target/release/bundle/deb/spriteworld_0.1.0_amd64.deb` |

### CI cross-platform builds

Tauri requires building on the target OS (no cross-compile for Rust+WebView). Use a GitHub Actions matrix:

```yaml
# .github/workflows/desktop-release.yml (sketch)
jobs:
  build:
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - name: Install Linux WebKit deps
        if: runner.os == 'Linux'
        run: sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential libxdo-dev
      - run: npm ci
        working-directory: character
      - run: npm ci
        working-directory: desktop
      - run: npm run tauri build
        working-directory: desktop
      - uses: actions/upload-artifact@v4
        with:
          name: spriteworld-${{ matrix.os }}
          path: desktop/src-tauri/target/release/bundle/
```

Total build time: ~3 minutes on Ubuntu, ~6 minutes on Windows (first run; cached Rust deps cut this to ~90 seconds).

### Distribution channels

Short-term (MVP):
1. **GitHub Releases** — attach MSI + AppImage + deb to each tagged version. Free, zero config, already integrated with CI.

Medium-term:
2. **itch.io** — upload the same artifacts via `butler` CLI, which itch.io's game page launcher can then auto-update. itch.io manifest supports save-sync if the game writes under the standard app-data paths (which Tauri does by default).

Long-term:
3. **Steam** — requires Steamworks SDK integration. Tauri doesn't ship this; you'd either add a Rust crate (e.g. `steamworks-rs`) and expose Steam commands via Tauri IPC, or add a minimal wrapper .exe that calls `steam_api.dll` before launching the Tauri binary. Defer until the game is actually worth selling.
4. **Flathub** — Linux-only, preferred over raw AppImage for discoverability. Requires a manifest repo PR; the AppImage can be repackaged as a Flatpak.

### Code signing

**Windows:** unsigned `.msi` files trigger SmartScreen "unrecognized app" warnings. Options:
- Skip signing for the POC — users can still click through.
- Sign with an Extended Validation certificate (~$300/year) to clear SmartScreen.
- Sign with a standard Authenticode cert (~$100/year) — still shows the warning initially but clears after accumulated downloads establish reputation.

**Linux:** no equivalent gatekeeper. AppImage files run as-is; `.deb` files warn about the repo origin but don't block.

For a free POC, skip signing and accept the SmartScreen warning in the README.

---

## Impact on the Existing Codebase

### Changes required
- **`src/store/index.js:15-73`** — replace direct `localStorage` calls with the storage abstraction.
- **`src/PhaserGame.vue:58-63`** — same, plus the `_loadStored` helper becomes async.
- **`src/scenes/misc/TitleScreen.js:107`** — "has save" check goes through the abstraction.
- **`src/objects/menus/DebugScreen.js`** — debug flag persistence uses the abstraction.
- New file: **`src/utilities/storage.js`** — thin wrapper with `get`/`set`/`remove`/`listSaves`.
- New package: **`desktop/`** — Tauri project, separate `package.json`.

### Untouched
- Phaser scenes, plugins, interactables — zero changes.
- Vue components — zero changes.
- Tilemap loading (Vite import → JSON) — zero changes.
- Audio, input, canvas rendering — zero changes.
- `@spriteworld/battle` (`../battle-pr`) and `@spriteworld/pokemon-data` (`../data`) local packages — zero changes.
- `npm run build` web deploy flow — zero changes.

The abstraction is deliberately minimal. Every other part of the game continues to behave exactly as it did in the browser.

### Build-time Python scripts

`npm run maps` (`worlds/_mapbuild/update_maps.py`) runs Python locally during development. Tauri builds don't invoke it (the `.json` files are already checked in and bundled by Vite). No Python is shipped to end users. Nothing to change here.

### Workspace package build order

Both local packages are consumed from source: `main` is `src/index.js` in `../data` (`@spriteworld/pokemon-data`)
and `../battle-pr` (`@spriteworld/battle`), so Vite bundles them straight from their `src/`. CI needs no build step
for them before `tauri build`, only the sibling checkouts and an install in each:

```yaml
- run: npm ci
  working-directory: data
- run: npm ci
  working-directory: battle-pr
- run: npm ci
  working-directory: character
```

---

## Networked Features — Multiplayer & Archipelago

Two proposed features need the network: the [multiplayer relay](multiplayer.md) (WebSocket room server — position sync, trades, PvP) and [Archipelago integration](archipelago-support.md) (WebSocket to `archipelago.gg` or a self-hosted AP server). Both are client-only — they call `new WebSocket(url)` from browser-side JS and don't require any native networking bridge. The desktop wrapper mostly just needs to not get in their way.

### What works unchanged
- **Standard WebSocket API** — WebView2 and WebKitGTK both ship the full HTML5 WebSocket implementation. `ws://` and `wss://` work identically to Chrome. Zero native glue required.
- **HTTPS / TLS** — both webviews use the OS certificate store for `wss://`, which is exactly what you want. AP's public server uses a valid cert; private multiplayer relays can use Let's Encrypt and Just Work.
- **Persistent connections across scene changes** — the `Client.js` singletons in both specs already live above the Phaser scene tree, so they survive warps. Desktop doesn't change scene lifecycle.
- **Reconnect loops** — exponential-backoff reconnect with `ping`/`pong` liveness is already in both designs. Webviews don't close idle sockets aggressively; Tauri and Electron both follow Chromium/WebKit defaults (~no idle timeout from the client side).

### What the desktop build needs to enable
- **CSP `connect-src`** — the web build (served over HTTPS) inherits the page's origin and can only WebSocket to same-origin unless CSP allows more. The Tauri snippet above is already loosened to `connect-src 'self' ws: wss:` — broad enough for both features. If you want to tighten it in production, replace `ws: wss:` with the explicit hosts (e.g. `wss://multiplayer.spriteworld.example.com wss://archipelago.gg`). Keep `ws:` in dev for `localhost` testing; drop it in the release CSP.
- **`connect-src` for AP's dynamic server list** — Archipelago lets users paste arbitrary `host:port` into the connect dialog. A CSP that locks to specific hosts breaks that UX. Either keep `wss:` unrestricted, or use the allowlist approach and document "only these servers are reachable" in the UI. Pragmatic MVP: leave `wss:` open.
- **Windows Defender Firewall prompt** — on first outbound connection, Defender may surface a "Allow Spriteworld to communicate on private networks" dialog. This only appears if the firewall is configured strictly; most home installs won't see it. It's *outbound-only* — the game never listens on a port, so no inbound rule is needed. Not shipping a signed binary makes this prompt scarier-looking; mention it in the README.
- **AP save state under the new storage abstraction** — the Archipelago doc stores per-seed state under `sw_archipelago`. The filesystem-backed storage from the Save Migration section above treats this as just another key → `sw_archipelago.json` coexists with `sw_game.json` et al. No extra work.
- **Focus throttling** — webviews throttle `setInterval` / `requestAnimationFrame` when the window is minimized or backgrounded. Multiplayer ping loops (30s interval per §3 of the multiplayer doc) still fire, just less precisely. If this becomes a problem, move the ping loop to `Worker` (both webviews support shared workers). Not needed for MVP.
- **Mixed http/ws content** — if you ever host the web build on HTTPS but want to connect to a bare `ws://` multiplayer server, browsers block it. Tauri/Electron don't have an origin to mix *from*, so `tauri://localhost/` → `ws://` works. Translation: the desktop build is strictly *looser* on mixed-content than the web build. Plan the server with `wss://` anyway so both builds behave the same.

### What the desktop build explicitly does NOT ship
- **No bundled Node/server** — the multiplayer relay is a separate hosted service; the desktop client just connects to it. Bundling a local Node server so players could self-host from the game is technically doable (Tauri can spawn a `sidecar` binary) but noisy — adds ~30 MB of Node runtime, needs a port picker and firewall-rule request, and only makes sense if LAN play becomes a priority. Defer.
- **No AP text client sidecar** — stock Archipelago games sometimes bundle a Python "text client" helper binary. The Spriteworld AP integration lives inside the game UI (`OnlineScreen`-style panel), so there's no helper process to ship.
- **No inbound ports** — both features are client-initiated. No firewall rule, no UPnP, no STUN/TURN (game is turn-based + position-relay, no WebRTC). The desktop build is purely a consumer of WebSockets.

### Identity across launches
Both systems want a persistent player identity. The multiplayer doc stores a `multiplayerId` UUID in `sw_game`; the AP doc stores `slotName` + `serverHost` in `sw_archipelago`. Both of these sit in the filesystem save on desktop, which is better than localStorage — users can back up and restore their identity, and Steam Cloud (if integrated later) would sync it across machines automatically.

### MAC address / fingerprinting
None of this requires the app to read the MAC address, hostname, or any machine identifier. The desktop wrapper doesn't open any native privileges that the web build didn't already have. Good from a privacy perspective, and it means there's nothing to reject in app-store reviews if you ever go that route.

---

## Known Risks & Mitigations

- **WebKitGTK WebGL perf on Linux** — Phaser can drop from 60fps to 30fps or worse on older WebKit builds. Mitigation: test on Phase 1, and if it's a problem, fall back to Electron for the Linux target only (Tauri for Windows, Electron for Linux is ugly but shippable).
- **WebView2 missing on old Windows** — Windows 11 ships WebView2. Windows 10 usually has it but not always. Tauri installer handles the bootstrap but it adds ~30s to first-run on a missing install. Document this in the README.
- **Filesystem permissions on Linux AppImage** — AppImages sometimes fail to write to `~/.local/share/` if `$XDG_DATA_HOME` is unusual. Tauri's `BaseDirectory.AppData` resolves correctly in 99% of cases; the 1% gets a toast warning and falls back to `localStorage`.
- **Audio on sandboxed webviews** — autoplay policies differ between Chromium (Electron) and WebKit (Tauri/Linux). Spriteworld already triggers audio after first user interaction (title screen button press), which satisfies both, but worth verifying audio starts on every platform after the first click.
- **Custom fonts & shader assets** — Vite's base path in the built bundle is `./` (relative). Tauri's webview loads from `tauri://localhost/` which treats the frontend dist as the root, so relative paths resolve correctly. No changes needed unless a hardcoded `/absolute/` URL is introduced.

---

## Implementation Roadmap

### Phase 1 — Smoke test (1 day)
1. Create `desktop/` workspace with minimal Tauri 2 config.
2. Point `tauri dev` at the existing `character/` Vite server.
3. Verify the title screen renders and the game plays on both Windows (WebView2) and Linux (WebKitGTK).
4. Measure frame time across a typical battle on both platforms. Decision gate: if Linux FPS < 45, reevaluate Tauri vs Electron.

### Phase 2 — Storage abstraction (1–2 days)
5. Add `src/utilities/storage.js` with `localStorageBackend` (default) and a Tauri-detected `tauriBackend`.
6. Migrate `src/store/index.js` reads/writes to `storage.get` / `storage.set`.
7. Migrate `src/PhaserGame.vue` `_loadStored`.
8. Write a one-shot `migrate_localStorage_to_fs.js` that runs on first desktop launch.
9. Test: delete appdata dir, start desktop build, verify save migrates; delete migration sentinel, verify migration is idempotent.

### Phase 3 — Bundle & distribute (1 day)
10. Icons: export 1024×1024 source PNG; Tauri CLI generates `.ico` / `.icns` / scaled PNGs via `tauri icon`.
11. `tauri.conf.json` window settings: resizable, centered, 800×600 default, no menu bar.
12. Run `tauri build` locally on both Windows and Linux, manually install and verify launch.

### Phase 4 — CI release pipeline (half day)
13. `.github/workflows/desktop-release.yml` matrix build, triggered on tag push.
14. Upload artifacts to the GitHub Release for that tag.
15. Document "download the installer for your OS" in the main README.

### Phase 5 — Optional polish (as wanted)
16. Auto-updater via Tauri's updater plugin — signed update manifests published to a GitHub Pages static host.
17. Custom window chrome (frameless window with Tauri's `decorations: false`) if you want to draw your own title bar.
18. Fullscreen toggle wired to a hotkey via Tauri's window API.
19. `itch.io` `butler` upload step appended to the release workflow.

---

## Open Questions

- **Offline assets:** some features might later depend on fetching assets from a CDN (sprite atlas updates, etc.). Desktop builds should work offline — decide now to keep all assets bundled, or flag which features require an internet connection in gameDef.
- **Single-instance lock:** should a second launch attempt focus the existing window, or allow two copies? Tauri's `single-instance` plugin handles this trivially, but it's a product decision.
- **macOS:** not requested in the prompt, but Tauri supports it with ~zero additional code. Defer until someone asks, but the config already makes room (`.icns`, `dmg` target).
- **ARM Linux / Windows:** Raspberry Pi or Surface Pro X. Tauri cross-compiles to ARM with `cargo-zigbuild`, but this is Phase 5+ work.
- **Save-format versioning:** once saves move to files on disk, users will back them up and restore them across game versions. The save format needs a `version` field now (if it doesn't have one) so future migrations can be scripted.
- **Steam integration when/if:** the choice between "Tauri + steamworks-rs Rust crate" vs "separate wrapper .exe" hinges on whether you want rich presence, achievements, cloud saves. For plain distribution, Steam's own launcher wraps any .exe fine — no integration required.
- **CSP strictness for networking:** keep `wss:` wide-open so Archipelago's arbitrary-host connect dialog works, or tighten to an allowlist and document the constraint in the UI? Starting permissive is cheapest; tighten only if it becomes a compliance / security requirement.
- **LAN multiplayer via bundled server:** spawning a Node relay as a Tauri sidecar (~30 MB bundle bloat) would let players host LAN games directly from the client. Worth it only if multiplayer takes off; until then every mode goes through the hosted relay.
- **Archipelago autoreconnect vs app launch:** should the desktop build reopen the last AP session on launch if the server/slot are stored? Nice UX, but means the game dials out at boot. Add a "reconnect on launch" checkbox in the AP connection UI rather than defaulting either way.
