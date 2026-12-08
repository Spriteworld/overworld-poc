import { defineConfig, devices } from '@playwright/test';

// ─── Browser tests (npm run test:e2e) ───────────────────────────────────────
// Runs e2e/*.spec.js in headless Chromium against the Vite dev server on port 8090
// (8085 stays free for `npm run dev`). The tests drive test.html (the map test harness)
// through window.__sw; see docs/E2E.md.

const PORT = 8090;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? 'line' : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    viewport: { width: 1024, height: 768 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 } } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/test.html`,
    reuseExistingServer: !process.env.CI,
    // .env.local points the battle and sprite assets at the dev host; the tests load them from this server's
    // public/ instead (a process env var wins over .env files), so no request is cross-origin.
    env: { VITE_ASSETS_URL: '/', VITE_MULTIPLAYER_AUTOCONNECT: 'false' }, // no relay in tests
    stdout: 'pipe',
    timeout: 120_000,
  },
});
