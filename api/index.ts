import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server/app';

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url && req.url.startsWith('/api/index')) {
    const urlObj = new URL(req.url, 'http://localhost');
    const originalPath = urlObj.searchParams.get('__path');
    if (originalPath) {
      urlObj.searchParams.delete('__path');
      const qs = urlObj.searchParams.toString();
      req.url = originalPath + (qs ? `?${qs}` : '');
    }
  }
  return app(req, res);
}
