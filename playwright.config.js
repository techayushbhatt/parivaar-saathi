import { defineConfig } from '@playwright/test';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:./test.db';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/globalSetup.js',
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3010',
    headless: true,
    channel: process.env.PW_CHANNEL || 'chrome',
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
      ],
    },
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node server/index.js',
      port: 4010,
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        NODE_ENV: 'test',
        PORT: '4010',
        CLIENT_ORIGIN: 'http://localhost:3010',
        DATABASE_URL: 'file:./test.db',
        EMAIL_VERIFY_MX: 'false',
        ENABLE_BACKGROUND_WORKERS: 'false',
      },
    },
    {
      command: 'npx vite --port 3010',
      port: 3010,
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        VITE_PROXY_TARGET: 'http://localhost:4010',
      },
    },
  ],
});
