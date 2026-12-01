import fs from 'node:fs';
import path from 'node:path';
import { json } from './response.mjs';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export function serveStatic({ req, res, route }, root) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    json(res, 405, { error: 'Метод не поддерживается.' });
    return;
  }
  const shared = route.startsWith('/shared/');
  if (shared && !route.endsWith('.mjs')) {
    json(res, 404, { error: 'Файл не найден.' });
    return;
  }
  const file = shared
    ? path.join(root, decodeURIComponent(route))
    : route === '/vendor/chess.js'
      ? path.join(root, 'node_modules/chess.js/dist/esm/chess.js')
      : path.join(
          root,
          'public',
          route === '/' ? 'index.html' : decodeURIComponent(route),
        );
  const publicRoot = path.join(root, shared ? 'shared' : 'public');
  if (!file.startsWith(publicRoot + path.sep) && route !== '/vendor/chess.js') {
    json(res, 403, { error: 'Недопустимый путь.' });
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    json(res, 404, { error: 'Файл не найден.' });
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(file).pipe(res);
}
