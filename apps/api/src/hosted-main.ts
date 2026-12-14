import { once } from 'node:events';
import { createHostedProxy } from './hosted-proxy.js';
import { createHostedServer } from './hosted-server.js';

function required(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Set ${key} before starting the hosted API.`);
  return value;
}

function urlSetting(key: string, fallback?: string): URL {
  const url = new URL(process.env[key]?.trim() || fallback || required(key));
  const loopback = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!loopback && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
    throw new Error(`${key} needs an HTTPS URL without credentials, query parameters or a fragment.`);
  }
  return url;
}

function portSetting(key: string, fallback: number): number {
  const port = Number(process.env[key] ?? fallback);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Set ${key} to a port from 1 to 65535.`);
  return port;
}

try {
  const proxied = process.argv.includes('--platform-proxy');
  const frontend = urlSetting('EASYWIKI_HOSTED_FRONTEND_URL');
  const api = urlSetting('EASYWIKI_HOSTED_API_URL', proxied ? process.env['RENDER_EXTERNAL_URL'] : undefined);
  if (!frontend.pathname.endsWith('/') || api.pathname !== '/') {
    throw new Error('The frontend URL needs a trailing slash, and the API URL must be an origin.');
  }
  const port = portSetting('EASYWIKI_HOSTED_PORT', 3001);
  const publicPort = proxied ? portSetting('PORT', 10000) : undefined;
  const app = createHostedServer({
    frontend, api, clientId: required('EASYWIKI_GITHUB_CLIENT_ID'), clientSecret: required('EASYWIKI_GITHUB_CLIENT_SECRET'),
  });
  const proxy = publicPort === undefined ? undefined : createHostedProxy(port);
  try {
    console.log(`EasyWiki hosted API listening at ${await app.listen({ host: '127.0.0.1', port })}`);
    if (proxy && publicPort !== undefined) {
      proxy.listen(publicPort, '0.0.0.0');
      await once(proxy, 'listening');
      console.log(`EasyWiki public proxy listening on port ${publicPort}`);
    }
  } catch (error) {
    proxy?.close();
    await app.close();
    throw error;
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      proxy?.close();
      void app.close().catch(() => { process.exitCode = 1; });
    });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'The hosted API could not start.');
  process.exitCode = 1;
}
