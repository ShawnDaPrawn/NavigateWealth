import { defineConfig, devices } from '@playwright/test';
import { APP, assertLocal } from './e2e/isolated/origins';

// This suite never reads e2e/.env.local or shares state with the opt-in live suite.
assertLocal(process.env.PLAYWRIGHT_BASE_URL ?? APP);

export default defineConfig({
  testDir: './e2e/isolated',
  testMatch: '**/*.pw.ts',
  globalSetup: './e2e/isolated/build.ts',
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: APP,
    serviceWorkers: 'block',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
    },
  },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'mobile', use: devices['Pixel 7'] },
  ],
});
