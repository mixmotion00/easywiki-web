import { createHostedServer } from './hosted-server.js';

function required(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Set ${key} before starting the hosted API.`);
  return value;
}

function urlSetting(key: string): URL {
  const url = new URL(required(key));
  const loopback = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!loopback && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
    throw new Error(`${key} needs an HTTPS URL without credentials, query parameters or a fragment.`);
  }
  return url;
}

try {
  const frontend = urlSetting('EASYWIKI_HOSTED_FRONTEND_URL');
  const api = urlSetting('EASYWIKI_HOSTED_API_URL');
  if (!frontend.pathname.endsWith('/') || api.pathname !== '/') {
    throw new Error('The frontend URL needs a trailing slash, and the API URL must be an origin.');
  }
  const port = Number(process.env['EASYWIKI_HOSTED_PORT'] ?? '3001');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set EASYWIKI_HOSTED_PORT to a port from 1 to 65535.');
  const app = createHostedServer({
    frontend, api, clientId: required('EASYWIKI_GITHUB_CLIENT_ID'), clientSecret: required('EASYWIKI_GITHUB_CLIENT_SECRET'),
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void app.close().catch(() => { process.exitCode = 1; }));
  }
  console.log(`EasyWiki hosted API listening at ${await app.listen({ host: '127.0.0.1', port })}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'The hosted API could not start.');
  process.exitCode = 1;
}
