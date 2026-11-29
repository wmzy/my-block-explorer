// Thin real-browser smoke tier. The jsdom suite mocks all of haze-ui and
// never renders the real component library; several regressions (Dialog
// control semantics, the SSE stream mount order, the missing motion scope
// class, the hosted-page ↔ localhost connection) were only visible in a
// real browser. This tier covers the golden shell journeys against a real
// built server on a throwaway DuckDB file — no network RPC assertions, so it
// stays deterministic.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
});
