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
  retentionDays = 30,
  now = () => new Date(),
} = {}) {
  if (!Number.isInteger(retentionDays) || retentionDays < 1)
    throw new Error(
      'Срок хранения журналов должен быть целым числом дней от 1.',
    );
  if (directory) fs.mkdirSync(directory, { recursive: true });
  let pending = Promise.resolve(),
    closed = false,
    warned = false,
    cleanupDay;
  function warn() {
    if (warned) return;
    warned = true;
    try {
      errorOutput.write(
        'HTTP logger: не удалось записать или очистить журнал.\n',
      );
    } catch {}
  }
  function scheduleCleanup(day) {
    if (!directory || cleanupDay === day) return;
    cleanupDay = day;
    pending = pending
      .then(async () => {
        const cutoff = new Date(day + 'T00:00:00.000Z');
        cutoff.setUTCDate(cutoff.getUTCDate() - retentionDays + 1);
        const oldest = cutoff.toISOString().slice(0, 10);
        const entries = await fs.promises.readdir(directory, {
          withFileTypes: true,
        });
        for (const entry of entries) {
          const match = /^http-(\d{4}-\d{2}-\d{2})\.log$/.exec(entry.name);
          if (!entry.isFile() || !match || match[1] >= oldest) continue;
          const date = new Date(match[1] + 'T00:00:00.000Z');
          if (
            !Number.isFinite(date.getTime()) ||
            date.toISOString().slice(0, 10) !== match[1]
          )
            continue;
          try {
            await fs.promises.unlink(path.join(directory, entry.name));
          } catch (error) {
            if (error.code !== 'ENOENT') warn();
          }
        }
      })
      .catch(warn);
  }
  scheduleCleanup(now().toISOString().slice(0, 10));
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
        const day = now().toISOString().slice(0, 10);
        scheduleCleanup(day);
        const file = path.join(directory, 'http-' + day + '.log');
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
