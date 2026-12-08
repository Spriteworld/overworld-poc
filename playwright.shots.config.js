import { defineConfig, devices } from '@playwright/test';

// ─── UI screenshots (npm run shots:ui) ──────────────────────────────────────
// Runs shots/*.shots.js: every UI screen in every window theme and UI scale, saved as PNGs under
// docs/screenshots/ui/ with an index.html gallery (shots/gallery.mjs). The options are environment variables,
// listed in shots/options.js and docs/Screenshots.md. Vite on port 8091, so `npm run dev` (8085) and the e2e
// server (8090) can run at the same time; SHOTS_PORT picks another, and a server already on it is reused.

const PORT = Number(process.env.SHOTS_PORT ?? 8091);

export default defineConfig({
  testDir: 'shots',
  testMatch: '**/*.shots.js',
  fullyParallel: true,
  workers: process.env.SHOTS_WORKERS ? Number(process.env.SHOTS_WORKERS) : 3,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  globalTeardown: './shots/gallery.mjs',
  outputDir: 'test-results/shots',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/test.html`,
    reuseExistingServer: true,
    env: { VITE_ASSETS_URL: '/', VITE_MULTIPLAYER_AUTOCONNECT: 'false' }, // no relay in tests
    stdout: 'pipe',
    timeout: 120_000,
  },
});
