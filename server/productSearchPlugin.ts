import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { productSearchResponse } from './productSearch';

export function productSearchPlugin(): Plugin {
  const middleware = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url?.split('?')[0] !== '/api/product-search') return next();
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 8000) { res.writeHead(413).end(); return; }
      }
      const headers = new Headers();
      if (req.headers.origin) headers.set('origin', req.headers.origin);
      const response = await productSearchResponse(new Request(`http://${req.headers.host}/api/product-search`, {
        method: req.method, headers, ...(req.method !== 'GET' && req.method !== 'HEAD' ? { body } : {}),
      }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    } catch { res.writeHead(500, { 'Content-Type': 'application/json' }).end('{"error":"Search failed"}'); }
  };
  return { name: 'product-search', configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); } };
}
