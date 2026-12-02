import { encodeResponse } from './compression.mjs';

export const json = (res, status, data) => {
  const encoded = encodeResponse(
    JSON.stringify(data),
    res.req?.headers['accept-encoding'],
  );
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...encoded.headers,
  });
  res.end(encoded.body);
};

export function respondError(res, error) {
  if (!res.headersSent) json(res, 400, { error: error.message });
  else res.end();
}
