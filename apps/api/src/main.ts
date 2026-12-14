import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasCode } from './errors.js';
import { FilesystemStorage } from './filesystem.js';
import { defaultLocalPort, readLocalPort } from './local-config.js';
import { registerPackagedWeb } from './packaged-web.js';
import { createServer } from './server.js';

const packaged = process.argv.includes('--packaged');
let port = packaged ? defaultLocalPort : 3000;
const defaultRoot = packaged
  ? join(homedir(), 'EasyWiki', 'content')
  : fileURLToPath(new URL('../../../content/', import.meta.url));
const root = process.env['EASYWIKI_CONTENT_ROOT'] || defaultRoot;
try {
  if (packaged) port = await readLocalPort(new URL('../../../easywiki.config.json', import.meta.url));
  const app = createServer(await FilesystemStorage.open(root), true, packaged ? port : undefined);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void app.close().catch(error => {
        app.log.error(error);
        process.exitCode = 1;
      });
    });
  }
  if (packaged) await registerPackagedWeb(app, fileURLToPath(new URL('../../web/dist/browser/', import.meta.url)));
  const address = await app.listen({ host: '127.0.0.1', port });
  if (packaged) {
    console.log(`Open ${address} · Wiki files: ${root}`);
    if (!process.argv.includes('--no-open')) {
      const browser = process.platform === 'win32'
        ? spawn('rundll32.exe', ['url.dll,FileProtocolHandler', address], { stdio: 'ignore' })
        : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [address], { stdio: 'ignore' });
      browser.on('error', () => console.log(`Open ${address} in your browser.`));
      browser.unref();
    }
  }
} catch (error) {
  if (packaged && hasCode(error, 'EADDRINUSE')) {
    console.error(`Port ${port} is already in use. If an older EasyWiki is running, press Ctrl+C in its launcher window, then open this launcher again.`);
  }
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
