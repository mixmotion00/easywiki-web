import { createServer, request } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';

const hopByHop = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

function forwardHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const connectionHeaders = new Set(headers.connection?.toLowerCase().split(',').map(name => name.trim()));
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !hopByHop.has(name) && !connectionHeaders.has(name)));
}

export function createHostedProxy(apiPort: number) {
  return createServer({ requestTimeout: 30_000 }, (incoming, outgoing) => {
    const path = incoming.url;
    if (!path?.startsWith('/') || path.startsWith('//')) {
      outgoing.writeHead(400).end();
      return;
    }

    const upstream = request({
      hostname: '127.0.0.1', port: apiPort, method: incoming.method, path,
      headers: forwardHeaders(incoming.headers),
    }, reply => {
      outgoing.writeHead(reply.statusCode ?? 502, forwardHeaders(reply.headers));
      reply.once('error', () => outgoing.destroy());
      reply.pipe(outgoing);
    });
    upstream.once('error', () => {
      if (outgoing.destroyed) return;
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502, { 'Cache-Control': 'no-store' }).end();
    });
    incoming.once('error', () => upstream.destroy());
    outgoing.once('close', () => {
      if (!outgoing.writableFinished) upstream.destroy();
    });
    incoming.pipe(upstream);
  });
}
