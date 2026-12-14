import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
import { seedWorkspace } from './apps/api/test/workspace-fixture';

const baseURL = 'http://localhost:4200';
const workerRoot = process.env['TEST_WORKER_INDEX'] === undefined ? undefined : process.env['EASYWIKI_BROWSER_ROOT'];
const root = workerRoot ?? mkdtempSync(join(tmpdir(), 'easywiki-browser-'));
if (!workerRoot) {
  process.once('exit', () => rmSync(root, { recursive: true, force: true }));
  seedWorkspace(root, join('content', 'easywiki-guide'));
  process.env['EASYWIKI_BROWSER_ROOT'] = root;
}
const chromeOnMac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export default defineConfig({
  testDir: './apps/web/test',
  workers: 1,
  use: { baseURL, colorScheme: 'light', channel: process.env['EASYWIKI_BROWSER_CHANNEL'] ?? (existsSync(chromeOnMac) ? 'chrome' : undefined) },
  webServer: {
    command: 'npm run dev',
    env: { EASYWIKI_CONTENT_ROOT: root },
    // Wait for both processes started here so a stale listener cannot satisfy the check.
    wait: { stdout: /(?=[\s\S]*Server listening at http:\/\/127\.0\.0\.1:3000)(?=[\s\S]*Local:\s+http:\/\/localhost:4200\/)/ },
    timeout: 60_000,
  },
});
