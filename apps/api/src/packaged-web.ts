import { createReadStream } from 'node:fs';
import { access, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';

const assetTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
]);

export async function registerPackagedWeb(app: FastifyInstance, directory: string) {
  const index = join(directory, 'index.html');
  await access(index);
  const shell = (_request: unknown, reply: FastifyReply) =>
    reply.type('text/html; charset=utf-8').send(createReadStream(index));

  app.get('/', shell);
  app.get('/guide', shell);
  app.get('/guide/:pageId', shell);
  app.get('/wiki/:wikiId', shell);
  app.get('/wiki/:wikiId/:pageId', shell);

  async function registerAssets(folder: string, prefix: string) {
    for (const file of await readdir(folder, { withFileTypes: true })) {
      if (prefix === '' && file.isDirectory() && file.name === 'media') {
        await registerAssets(join(folder, file.name), '/media');
      }
      const type = assetTypes.get(extname(file.name));
      if (!file.isFile() || !type) continue;
      app.get(`${prefix}/${file.name}`, (_request, reply) =>
        reply.type(type).send(createReadStream(join(folder, file.name))));
    }
  }
  await registerAssets(directory, '');
}
