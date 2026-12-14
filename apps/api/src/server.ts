import multipart from '@fastify/multipart';
import {
  MAX_IMAGE_BYTES, MAX_MARKDOWN_BYTES, assetNameSchema, createChapterSchema, createPageSchema,
  createWikiSchema, planPageSaveSchema, savePageSchema, selectProjectSchema, slugSchema,
} from '@easywiki/contracts';
import Fastify from 'fastify';
import type { FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';
import { openProjectFolder, pickProjectFolder } from './folder-picker.js';
import { imageMediaType, validateImage } from './images.js';
import { WikiService } from './service.js';
import type { WikiStorage } from './storage.js';

const allowedHosts = new Set(['localhost:4200', '127.0.0.1:4200', 'localhost:3000', '127.0.0.1:3000']);
const jsonContentType = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;

interface Schema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: { issues: readonly { message: string }[] } };
}

function validated<T>(schema: Schema<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, 'validation_error', result.error.issues[0]?.message ?? 'Invalid request.');
  return result.data;
}

function wikiId(request: { params: { wikiId: string } }): string {
  return validated(slugSchema, request.params.wikiId);
}

async function readUpload(request: FastifyRequest) {
  let upload: { bytes: Buffer; mimetype: string } | undefined;
  for await (const part of request.parts()) {
    if (upload || part.type !== 'file' || part.fieldname !== 'image') {
      throw new ApiError(400, 'invalid_upload', 'Send one file in the image field.');
    }
    upload = { bytes: await part.toBuffer(), mimetype: part.mimetype };
  }
  if (!upload) throw new ApiError(400, 'invalid_upload', 'Choose an image to upload.');
  return upload;
}

export function createServer(storage: WikiStorage, logger = false, packagedPort?: number, pickFolder = pickProjectFolder,
  openFolder = openProjectFolder) {
  const app = Fastify({ logger, bodyLimit: MAX_MARKDOWN_BYTES * 6 + 1024 });
  const service = new WikiService(storage, pickFolder, openFolder);
  const localHosts = packagedPort === undefined ? allowedHosts : new Set([`127.0.0.1:${packagedPort}`]);
  void app.register(multipart, { limits: { files: 1, fields: 0, parts: 2, fileSize: MAX_IMAGE_BYTES + 1 } });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'no-store');
    const { host, origin, 'sec-fetch-site': site } = request.headers;
    const mutates = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (!host || !localHosts.has(host)) throw new ApiError(403, 'invalid_host', 'Use the local EasyWiki address.');
    if ((origin !== undefined && origin !== `http://${host}`) || (mutates && (!origin || (site && site !== 'same-origin')))) {
      throw new ApiError(403, 'invalid_origin', 'This request must come from the same local EasyWiki origin.');
    }

    if (mutates) {
      const type = request.headers['content-type'] ?? '';
      const upload = request.method === 'POST' && request.routeOptions.url === '/api/wikis/:wikiId/assets';
      if (upload ? !/^multipart\/form-data\s*;/i.test(type) : !jsonContentType.test(type)) {
        throw new ApiError(415, 'unsupported_content_type', upload ? 'Send an image as multipart form data.' : 'Send an application/json request.');
      }
    }
  });

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({
    error: { code: 'not_found', message: 'This API route does not exist.' },
  }));
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      if (error.cause && error.statusCode >= 500) request.log.error(error.cause);
      return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    const status = error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
      ? error.statusCode
      : 500;
    if (status >= 400 && status < 500) {
      const message = status === 413 ? 'The request exceeds the upload or text limit.' : 'The request could not be parsed.';
      return reply.code(status).send({ error: { code: 'invalid_request', message } });
    }
    request.log.error(error);
    return reply.code(500).send({ error: { code: 'storage_error', message: 'The local operation failed. Check the API log and content directory permissions.' } });
  });

  app.get('/api/wikis', () => service.listWikis());
  app.post('/api/projects/select', async (request, reply) => {
    const { mode } = validated(selectProjectSchema, request.body);
    const project = await service.selectProject(mode);
    if (!project) return reply.code(204).send();
    return reply.code(mode === 'create' ? 201 : 200).send(project);
  });
  app.post('/api/wikis', async (request, reply) => {
    return reply.code(201).send(await service.createWiki(validated(createWikiSchema, request.body)));
  });

  type WikiParams = { wikiId: string };
  type PageParams = WikiParams & { pageId: string };

  app.get<{ Params: WikiParams }>('/api/wikis/:wikiId', request => service.getWikiDocument(wikiId(request)));
  app.post<{ Params: WikiParams }>('/api/wikis/:wikiId/open-folder', async (request, reply) => {
    await service.revealProject(wikiId(request));
    return reply.code(204).send();
  });
  app.post<{ Params: WikiParams }>('/api/wikis/:wikiId/chapters', async (request, reply) => {
    return reply.code(201).send(await service.createChapter(wikiId(request), validated(createChapterSchema, request.body)));
  });
  app.post<{ Params: WikiParams }>('/api/wikis/:wikiId/pages', async (request, reply) => {
    return reply.code(201).send(await service.createPage(wikiId(request), validated(createPageSchema, request.body)));
  });
  app.get<{ Params: PageParams }>('/api/wikis/:wikiId/pages/:pageId', request =>
    service.getPage(wikiId(request), validated(slugSchema, request.params.pageId)));
  app.post<{ Params: PageParams }>('/api/wikis/:wikiId/pages/:pageId/save-plan', request =>
    service.planPageSave(wikiId(request), validated(slugSchema, request.params.pageId), validated(planPageSaveSchema, request.body)));
  app.put<{ Params: PageParams }>('/api/wikis/:wikiId/pages/:pageId', request =>
    service.savePage(wikiId(request), validated(slugSchema, request.params.pageId), validated(savePageSchema, request.body)));

  app.post<{ Params: WikiParams }>('/api/wikis/:wikiId/assets', async (request, reply) => {
    const id = wikiId(request);
    const { bytes, mimetype } = await readUpload(request);
    const extension = await validateImage(bytes, mimetype);
    return reply.code(201).send(await service.addAsset(id, extension, bytes));
  });
  app.get<{ Params: WikiParams & { name: string } }>('/api/wikis/:wikiId/assets/:name', async (request, reply) => {
    const name = validated(assetNameSchema, request.params.name);
    const bytes = await service.getAsset(wikiId(request), name);
    return reply.type(imageMediaType(name))
      .header('Content-Security-Policy', "sandbox; default-src 'none'")
      .send(Buffer.from(bytes));
  });
  return app;
}
