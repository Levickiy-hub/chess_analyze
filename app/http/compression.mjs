import { gzipSync } from 'node:zlib';

export function acceptsGzip(header = '') {
  const encodings = new Map(
    String(header)
      .toLowerCase()
      .split(',')
      .map((entry) => {
        const [name, ...parameters] = entry.trim().split(';');
        const quality = parameters.find((value) =>
          value.trim().startsWith('q='),
        );
        return [
          name,
          quality === undefined ? 1 : Number(quality.trim().slice(2)),
        ];
      }),
  );
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

export function encodeResponse(body, acceptEncoding) {
  const bytes = Buffer.byteLength(body);
  const headers = { Vary: 'Accept-Encoding' };
  if (bytes >= 1024 && acceptsGzip(acceptEncoding)) {
    const compressed = gzipSync(body, { level: 4 });
    if (compressed.length < bytes) {
      body = compressed;
      headers['Content-Encoding'] = 'gzip';
    }
  }
  headers['Content-Length'] = Buffer.byteLength(body);
  return { body, headers };
}
