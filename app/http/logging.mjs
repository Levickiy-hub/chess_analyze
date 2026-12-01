import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import fs from 'node:fs';
import path from 'node:path';

const queryKeys = new Set([
  'profile',
  'opponentType',
  'format',
  'color',
  'from',
  'to',
  'status',
  'sort',
  'direction',
  'page',
  'limit',
  'preset',
  'ply',
]);

function address(req) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const query = {};
    for (const [key, value] of url.searchParams)
      if (queryKeys.has(key)) query[key] = value.slice(0, 160);
    return { path: url.pathname.slice(0, 512), query };
  } catch {
    return {
      path: String(req.url ?? '')
        .split('?')[0]
        .slice(0, 512),
      query: {},
    };
  }
}

export function logRequest(req, res, logger) {
  if (!logger) return { error() {} };
  const requestId = randomUUID(),
    started = performance.now();
  const request = { requestId, method: req.method, ...address(req) };
  let finished = false,
    failure;
  const write = (record) => {
    try {
      logger.write(record);
    } catch {
      /* Logging must not break HTTP handling. */
    }
  };
  res.setHeader('X-Request-Id', requestId);
  write({
    event: 'http.request',
    timestamp: new Date().toISOString(),
    ...request,
  });
  function complete(outcome) {
    if (finished) return;
    finished = true;
    res.removeListener('finish', onFinish);
    res.removeListener('close', onClose);
    const status = res.headersSent ? res.statusCode : null;
    const stream = String(res.getHeader?.('content-type') ?? '').startsWith(
      'text/event-stream',
    );
    if (stream && outcome === 'aborted') outcome = 'closed';
    write({
      event: 'http.response',
      timestamp: new Date().toISOString(),
      ...request,
      status,
      outcome,
      ...(stream ? { stream: 'sse' } : {}),
      durationMs: Math.round((performance.now() - started) * 100) / 100,
      level:
        outcome === 'aborted' || status >= 400
          ? status >= 500
            ? 'error'
            : 'warn'
          : 'info',
      ...(failure ? { error: failure } : {}),
    });
  }
  const onFinish = () => complete('finished'),
    onClose = () => complete('aborted');
  res.once('finish', onFinish);
  res.once('close', onClose);
  return {
    error(error) {
      failure = {
        name: String(error.name ?? 'Error').slice(0, 80),
        ...(error.code ? { code: String(error.code).slice(0, 80) } : {}),
      };
    },
  };
}

export function createHttpLogger({
  directory,
  output = process.stdout,
  errorOutput = process.stderr,
} = {}) {
  if (directory) fs.mkdirSync(directory, { recursive: true });
  let pending = Promise.resolve(),
    closed = false,
    warned = false;
  function warn() {
    if (warned) return;
    warned = true;
    try {
      errorOutput.write('HTTP logger: не удалось записать журнал.\n');
    } catch {}
  }
  return {
    write(record) {
      if (closed) return;
      const line = JSON.stringify(record) + '\n';
      try {
        output.write(line);
      } catch {
        warn();
      }
      if (directory) {
        const file = path.join(
          directory,
          'http-' + new Date().toISOString().slice(0, 10) + '.log',
        );
        pending = pending
          .then(() => fs.promises.appendFile(file, line, 'utf8'))
          .catch(warn);
      }
    },
    close() {
      closed = true;
      return pending;
    },
  };
}
