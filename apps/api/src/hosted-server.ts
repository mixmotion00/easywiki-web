import { assetNameSchema, slugSchema } from '@easywiki/contracts';
import type { HostedPageDocument, HostedRepository } from '@easywiki/contracts';
import Fastify from 'fastify';
import { z } from 'zod';
import { ApiError } from './errors.js';
import { HostedAuth, tokenSchema } from './hosted-auth.js';
import type { HostedSettings } from './hosted-auth.js';
import { imageMediaType } from './images.js';
import { WikiReader } from './reader.js';

const repoIdSchema = z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(z.int().positive());
const wikiParams = z.object({ repoId: repoIdSchema, wikiId: slugSchema });
const pageParams = wikiParams.extend({ pageId: slugSchema });
const imageParams = wikiParams.extend({ name: assetNameSchema });
const callbackQuery = z.object({ state: tokenSchema, code: z.string().min(1).max(512).optional() });
const ticketBody = z.strictObject({ ticket: tokenSchema, verifier: tokenSchema });

export function createHostedServer(settings: HostedSettings, fetcher: typeof fetch = fetch) {
  const app = Fastify({ bodyLimit: 2048, exposeHeadRoutes: false });
  const auth = new HostedAuth(settings, fetcher);
  const secure = settings.api.protocol === 'https:';
  const cookieName = secure ? '__Host-easywiki-oauth' : 'easywiki-oauth';
  const cookieAttributes = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer').header('Vary', 'Origin');
    if (request.headers.host !== settings.api.host) throw new ApiError(403, 'invalid_host', 'Use the configured EasyWiki API address.');
    const origin = request.headers.origin;
    if (origin === settings.frontend.origin) reply.header('Access-Control-Allow-Origin', origin);
    const path = request.url.split('?')[0];
    const image = request.routeOptions.url === '/api/repos/:repoId/wikis/:wikiId/assets/:name';
    if (path.startsWith('/api/') && !image && origin !== settings.frontend.origin) {
      throw new ApiError(403, 'invalid_origin', 'Open the configured EasyWiki website to use this API.');
    }
  });

  app.options('/api/*', (_request, reply) => reply
    .header('Access-Control-Allow-Methods', 'GET, POST')
    .header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    .code(204).send());

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({
    error: { code: 'not_found', message: 'This hosted API route does not exist.' },
  }));
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    const status = error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' &&
      error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 502;
    const message = status < 500 ? 'The request could not be parsed.' : 'GitHub could not complete this request. Try again.';
    return reply.code(status).send({ error: { code: 'request_failed', message } });
  });

  app.get('/health', () => ({ status: 'ok' }));

  app.get('/auth/start', (request, reply) => {
    const { challenge } = validated(z.object({ challenge: tokenSchema }), request.query);
    const { state, url } = auth.begin(challenge);
    return reply.header('Set-Cookie', `${cookieName}=${state}; ${cookieAttributes}; Max-Age=600`).redirect(url.href);
  });
  app.get('/auth/callback', async (request, reply) => {
    const { state, code } = validated(callbackQuery, request.query);
    const cookie = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    const url = await auth.complete(state, cookie, code);
    return reply.header('Set-Cookie', `${cookieName}=; ${cookieAttributes}; Max-Age=0`).redirect(url.href);
  });
  app.post('/api/session', (request, reply) => {
    const { ticket, verifier } = validated(ticketBody, request.body);
    return reply.send(auth.redeem(ticket, verifier));
  });
  app.post('/api/session/logout', (request, reply) => {
    auth.signOut(request.headers.authorization);
    return reply.code(204).send();
  });
  app.get('/api/repos', async (request): Promise<HostedRepository[]> => {
    const repos = await auth.session(request.headers.authorization).account.listRepositories(true);
    return repos.map(repo => ({ id: repo.id, name: repo.full_name }));
  });
  app.get('/api/repos/:repoId/wikis', async request => {
    const { repoId } = validated(wikiParams.pick({ repoId: true }), request.params);
    const account = auth.session(request.headers.authorization).account;
    return new WikiReader(await account.storage(repoId)).listWikis();
  });
  app.get('/api/repos/:repoId/wikis/:wikiId', async request => {
    const { repoId, wikiId } = validated(wikiParams, request.params);
    const account = auth.session(request.headers.authorization).account;
    return new WikiReader(await account.storage(repoId)).getWiki(wikiId);
  });
  app.get('/api/repos/:repoId/wikis/:wikiId/pages/:pageId', async (request): Promise<HostedPageDocument> => {
    const { repoId, wikiId, pageId } = validated(pageParams, request.params);
    const session = auth.session(request.headers.authorization);
    const page = await new WikiReader(await session.account.storage(repoId)).getPage(wikiId, pageId);
    return { ...page, imageAccess: auth.imageAccess(session, repoId, wikiId) };
  });
  app.get('/api/repos/:repoId/wikis/:wikiId/assets/:name', async (request, reply) => {
    const { repoId, wikiId, name } = validated(imageParams, request.params);
    const { access } = validated(z.object({ access: z.string().max(100) }), request.query);
    const account = auth.imageAccount(access, repoId, wikiId);
    const bytes = await new WikiReader(await account.storage(repoId)).getAsset(wikiId, name);
    return reply.type(imageMediaType(name)).header('Content-Security-Policy', "sandbox; default-src 'none'")
      .send(Buffer.from(bytes));
  });
  return app;
}

function validated<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, 'validation_error', 'The request contains an invalid value.');
  return result.data;
}
