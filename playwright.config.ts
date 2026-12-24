import { defineConfig } from '@playwright/test';

const port = process.env['SUPERPOS_BROWSER_PORT'] || '4200';
if (!/^\d{1,5}$/.test(port)) throw new Error('SUPERPOS_BROWSER_PORT must be a port number');
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './test/browser',
  // The isolated browser fixture shares one administrator and one store settings row.
  workers: 1,
  use: {
    baseURL,
    launchOptions: { executablePath: process.env['SUPERPOS_CHROMIUM_PATH'] },
  },
  webServer: {
    command: `npm start -- --port ${port}`,
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: !process.env['CI'],
  },
});
