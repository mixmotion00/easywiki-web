import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './apps/web/test-hosted',
  workers: 1,
  use: { channel: process.env['EASYWIKI_BROWSER_CHANNEL'] },
});
