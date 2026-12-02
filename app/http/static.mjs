import fs from 'node:fs';
import path from 'node:path';
import { json } from './response.mjs';
import { acceptsGzip, encodeResponse } from './compression.mjs';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const assets = new Map();
function staticBody(file, stat, acceptEncoding) {
  const version = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
  let saved = assets.get(file);
  if (!saved || saved.version !== version) {
    if (assets.size >= 64) assets.delete(assets.keys().next().value);
    saved = { version, raw: fs.readFileSync(file), variants: new Map() };
    assets.set(file, saved);
  }
  const encoding = acceptsGzip(acceptEncoding) ? 'gzip' : '';
  if (!saved.variants.has(encoding))
    saved.variants.set(encoding, encodeResponse(saved.raw, encoding));
  return saved.variants.get(encoding);
}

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
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) {
    json(res, 404, { error: 'Файл не найден.' });
    return;
  }
  // Large downloads stay streamed; browser assets are cached with bounded memory.
  const encoded =
    stat.size <= 1024 * 1024
      ? staticBody(file, stat, req.headers['accept-encoding'])
      : null;
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache',
    ...(encoded?.headers ?? { 'Content-Length': stat.size }),
  });
  if (req.method === 'HEAD') res.end();
  else if (encoded) res.end(encoded.body);
  else fs.createReadStream(file).pipe(res);
}
