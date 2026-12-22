import { defineConfig } from '@playwright/test'

/**
 * Standalone browser checks: no chomiii backend required. The dev server sits
 * in front of a port where nothing listens, so the page meets a real refused
 * connection. Real backend integration lives in playwright.integration.config.ts.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/smoke.spec.ts',
  timeout: 30_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:5174',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --host --port 5174 --strictPort',
    url: 'http://127.0.0.1:5174',
    env: { BACKEND_URL: 'http://127.0.0.1:51999' },
    reuseExistingServer: false,
  },
})
