export const json = (res, status, data) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
};

export function respondError(res, error) {
  if (!res.headersSent) json(res, 400, { error: error.message });
  else res.end();
}
