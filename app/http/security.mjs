import { json } from './response.mjs';
export function prepareRequest(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data: https://images.chesscomfiles.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
  const host = req.headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
    json(res, 403, { error: 'Допускается только локальный доступ.' });
    return null;
  }
  const url = new URL(req.url, 'http://' + host),
    route = url.pathname,
    query = Object.fromEntries(url.searchParams);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    ) {
      json(res, 403, { error: 'Запрос с другого сайта отклонён.' });
      return null;
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      json(res, 415, { error: 'Ожидается application/json.' });
      return null;
    }
  }

  return { req, res, url, route, query };
}
