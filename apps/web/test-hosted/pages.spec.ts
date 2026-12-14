import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createHostedProxy } from '../../api/src/hosted-proxy.js';
import { createHostedServer } from '../../api/src/hosted-server.js';
import { githubFixture } from '../../api/test/hosted-fixture.js';

const prefix = '/EasyWiki/';
const browser = resolve('apps/web/dist/pages/browser');
const types: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
};

test('signs in from a Pages deep link and reads a private wiki through the hosted API', async ({ page }) => {
  const api = new URL('http://127.0.0.1:0');
  const site = createServer(async (request, reply) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const file = path.startsWith(prefix) ? path.slice(prefix.length) || 'index.html' : '';
    if (file === 'easywiki-hosted.json') {
      reply.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ apiOrigin: api.origin }));
      return;
    }
    if (/^(?:media\/)?[\w.-]+\.(?:html|js|css|svg)$/.test(file)) {
      try {
        const content = await readFile(resolve(browser, file));
        reply.writeHead(200, { 'Content-Type': types[extname(file)] }).end(content);
        return;
      } catch { /* Static hosting returns 404 for missing files. */ }
    }
    reply.writeHead(404).end();
  });
  await new Promise<void>(done => site.listen(0, '127.0.0.1', done));
  const frontend = new URL(`http://127.0.0.1:${(site.address() as AddressInfo).port}${prefix}`);
  const app = createHostedServer({ frontend, api, clientId: 'fixture-client', clientSecret: 'fixture-secret' }, githubFixture().request);
  let proxy: ReturnType<typeof createHostedProxy> | undefined;
  try {
    const engine = new URL(await app.listen({ host: '127.0.0.1', port: 0 }));
    proxy = createHostedProxy(Number(engine.port));
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    api.port = String((proxy.address() as AddressInfo).port);
    expect((await page.request.get(`${api.origin}/health`)).ok()).toBe(true);
    await page.route(`${api.origin}/auth/start?**`, async route => {
      const start = await route.fetch({ maxRedirects: 0 });
      const authorization = new URL(start.headers().location);
      expect(authorization.origin).toBe('https://github.com');
      const callback = new URL('/auth/callback', api);
      callback.searchParams.set('code', 'fixture-code');
      callback.searchParams.set('state', authorization.searchParams.get('state')!);
      await route.fulfill({ response: start, headers: { ...start.headers(), location: callback.href } });
    });
    let externalImage = false;
    await page.route('https://example.invalid/**', async route => {
      externalImage = true;
      await route.abort();
    });
    const direct = new URL('#/repo/42/wiki/cqrs/intro', frontend).href;
    await page.goto(direct);
    await page.getByRole('button', { name: 'Sign in with GitHub' }).click();
    await expect(page).toHaveURL(direct);
    await expect(page.getByRole('heading', { name: 'Introduction' })).toBeVisible();
    await expect(page.getByText('Private repository text.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Edit|New page|Open Project Folder/ })).toHaveCount(0);
    await expect(page.getByText('Image unavailable: External')).toBeVisible();
    expect(externalImage).toBe(false);
    expect(await page.evaluate(() => (window as Window & { markdownScriptRan?: boolean }).markdownScriptRan)).toBeUndefined();
    const image = page.getByRole('img', { name: 'Diagram' });
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(10);

    await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Details' }).click();
    await expect(page).toHaveURL(direct + '#section-details');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Details' })).toBeFocused();
    await page.getByRole('link', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/\/next#section-outcome$/);
    await expect(page.getByRole('heading', { name: 'Outcome' })).toBeFocused();

    await page.getByRole('link', { name: 'All wikis' }).first().click();
    await expect(page.getByRole('link', { name: /Python automation/ })).toBeVisible();
    await page.getByRole('link', { name: 'Repositories', exact: true }).click();
    await expect(page.getByRole('link', { name: 'example/wiki-content' })).toBeVisible();
    await page.getByRole('link', { name: 'example/wiki-content' }).click();
    await page.getByRole('link', { name: /Python automation/ }).click();
    await expect(page).toHaveURL(/\/python-automation\/intro$/);

    const guide = page.waitForEvent('popup');
    await page.getByRole('link', { name: /Markdown Guide/ }).click();
    const guidePage = await guide;
    await expect(guidePage).toHaveURL(/\/EasyWiki\/#\/guide\/how-to-use-easywiki$/);
    await expect(guidePage.getByRole('heading', { name: 'How to use EasyWiki', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
    await page.goto(direct);
    await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
    await expect(page.getByText('Private repository text.')).toHaveCount(0);
  } finally {
    proxy?.close();
    await app.close();
    await new Promise<void>((done, fail) => site.close(error => error ? fail(error) : done()));
  }
});
