import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

const systemChromium = process.env.PLAYWRIGHT_EXECUTABLE || (!process.env.CI && fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);

export default defineConfig({
  testDir: './apps/web/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 75_000,
  expect: { timeout: 12_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['line'], ['html', { outputFolder: 'playwright-report', open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: systemChromium ? { executablePath: systemChromium } : undefined,
  },
  webServer: [
    {
      command: 'rm -rf /tmp/ded-e2e-data && DATA_DIR=/tmp/ded-e2e-data DB_PATH=/tmp/ded-e2e-data/ded.sqlite UPLOAD_DIR=/tmp/ded-e2e-data/uploads NODE_ENV=test PORT=8400 HOST=127.0.0.1 WEB_ORIGINS=http://localhost:5173,http://127.0.0.1:5173 EXPOSE_DEV_TOKENS=true APP_SECRET=e2e-secret-key-e2e-secret-key-e2e-secret-key node apps/api/dist/index.js',
      url: 'http://localhost:8400/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'VITE_API_PROXY=http://127.0.0.1:8400 npm run preview -w @ded/web -- --host 127.0.0.1 --port 5173 --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
