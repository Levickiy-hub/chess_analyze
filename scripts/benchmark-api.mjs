import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup } from 'node:sqlite';
import { performance } from 'node:perf_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { ROOT } from '../app/config/paths.mjs';

const script = fileURLToPath(import.meta.url);
const modes = ['all-full', 'selected-full', 'compact'];
const endpoints = ['/api/analytics', '/api/habits', '/api/coach', '/api/games'];
const round = (value) => Math.round(value * 100) / 100;
const hash = (value) => createHash('sha256').update(value).digest('hex');

async function worker() {
  const [mode, endpoint, profile, filename, from, warmCount] =
    process.argv.slice(3);
  if (mode !== 'compact') {
    const baseline = new URL('./benchmark-history.mjs', import.meta.url).href;
    registerHooks({
      load(url, context, next) {
        const loaded = next(url, context);
        if (url.endsWith('/app/services/games.mjs'))
          return {
            ...loaded,
            source: String(loaded.source).replace(
              "export { historyPage } from '../storage/history-query.mjs';",
              `export {historyPage} from '${baseline}';`,
            ),
          };
        return loaded;
      },
    });
  }
  const { createApplication } = await import('../app/server.mjs');
  const parse = JSON.parse,
    stringify = JSON.stringify;
  let active;
  function timed(field, compute) {
    if (!active) return compute();
    const record = active,
      start = performance.now();
    try {
      return compute();
    } finally {
      record[field] += performance.now() - start;
    }
  }
  JSON.parse = (...args) => {
    if (active && typeof args[0] === 'string')
      active.parsedBytes += Buffer.byteLength(args[0]);
    return timed('parseMs', () => parse(...args));
  };
  JSON.stringify = (...args) =>
    timed(active?.response.headersSent ? 'responseJsonMs' : 'otherJsonMs', () =>
      stringify(...args),
    );
  const records = [],
    app = createApplication({ filename: ':memory:', runJobs: false });
  app.store.db.close();
  app.store.db = new DatabaseSync(filename, { readOnly: true });
  if (mode !== 'compact') {
    app.store.analysisSummaries = (name, games) =>
      app.store.analyses(name, mode === 'all-full' ? undefined : games);
    // Earlier coach reports already had the examples' full analyses in memory.
    const analysis = app.store.analysis.bind(app.store);
    app.store.analysis = (id, verifiedOnly = false) =>
      app.store.analysisCache.get(profile)?.get(id) ??
      analysis(id, verifiedOnly);
  }
  if (mode === 'all-full') {
    app.store.candidateGames = (name) => app.store.games(name);
    app.store.sessionGames = (name) => app.store.games(name);
  }
  const prepare = app.store.db.prepare.bind(app.store.db);
  app.store.db.prepare = (sql) =>
    timed('sqliteMs', () => {
      const statement = prepare(sql);
      return new Proxy(statement, {
        get(target, property) {
          const value = Reflect.get(target, property, target);
          if (['all', 'get', 'run'].includes(property))
            return (...args) => {
              if (active) active.sqlCalls++;
              return timed('sqliteMs', () => value.apply(target, args));
            };
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    });
  app.server.prependListener('request', (req, res) => {
    const started = performance.now(),
      record = {
        sqliteMs: 0,
        parseMs: 0,
        responseJsonMs: 0,
        otherJsonMs: 0,
        sendMs: 0,
        parsedBytes: 0,
        responseBytes: 0,
        sqlCalls: 0,
        response: res,
      };
    active = record;
    const end = res.end;
    res.end = function (...args) {
      record.responseBytes +=
        typeof args[0] === 'string'
          ? Buffer.byteLength(args[0])
          : (args[0]?.length ?? 0);
      return timed('sendMs', () => end.apply(this, args));
    };
    res.once('finish', () => {
      record.serverMs = performance.now() - started;
      record.computeMs = Math.max(
        0,
        record.serverMs -
          record.sqliteMs -
          record.parseMs -
          record.responseJsonMs -
          record.otherJsonMs -
          record.sendMs,
      );
      record.rssMb = process.memoryUsage().rss / 1048576;
      delete record.response;
      records.push(record);
      active = null;
    });
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const url =
    `http://127.0.0.1:${app.server.address().port}${endpoint}?` +
    new URLSearchParams({ profile, opponentType: 'humans', from });
  const results = [];
  try {
    for (let attempt = 0; attempt <= Number(warmCount); attempt++) {
      const start = performance.now(),
        response = await fetch(url),
        headersAt = performance.now(),
        body = await response.text();
      const clientMs = performance.now() - start;
      if (response.status !== 200)
        throw Error(
          `${endpoint}: HTTP ${response.status}: ${body.slice(0, 200)}`,
        );
      const record = records.at(-1);
      results.push({
        ...record,
        clientMs,
        headersMs: headersAt - start,
        bodyMs: clientMs - (headersAt - start),
        hash: hash(body),
        cache: attempt ? 'warm' : 'cold',
      });
    }
    if (results.some((result) => result.hash !== results[0].hash))
      throw Error('A repeated response changed.');
    console.log(stringify({ mode, endpoint, profile, results }));
  } finally {
    active = null;
    JSON.parse = parse;
    JSON.stringify = stringify;
    app.server.closeIdleConnections();
    await app.close();
  }
}

function runWorker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, '--worker', ...args], {
      cwd: ROOT,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '',
      errors = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (errors += data));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0)
        reject(Error(errors || output || `Worker exited: ${code}`));
      else {
        try {
          resolve(JSON.parse(output));
        } catch (error) {
          reject(error);
        }
      }
    });
  });
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function aggregate(records) {
  const groups = new Map();
  for (const record of records)
    for (const result of record.results) {
      const key = JSON.stringify([
        record.profile,
        record.endpoint,
        record.mode,
        result.cache,
      ]);
      if (!groups.has(key))
        groups.set(key, {
          profile: record.profile,
          endpoint: record.endpoint,
          mode: record.mode,
          cache: result.cache,
          samples: [],
        });
      groups.get(key).samples.push(result);
    }
  const fields = [
    'serverMs',
    'clientMs',
    'sqliteMs',
    'parseMs',
    'responseJsonMs',
    'otherJsonMs',
    'sendMs',
    'computeMs',
    'parsedBytes',
    'responseBytes',
    'sqlCalls',
    'rssMb',
  ];
  return [...groups.values()].map(({ samples, ...group }) => ({
    ...group,
    count: samples.length,
    minMs: round(Math.min(...samples.map((s) => s.serverMs))),
    maxMs: round(Math.max(...samples.map((s) => s.serverMs))),
    ...Object.fromEntries(
      fields.map((field) => [
        field,
        round(median(samples.map((sample) => sample[field]))),
      ]),
    ),
  }));
}

async function main() {
  const options = Object.fromEntries(
    process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')),
  );
  const runs = Number(options.runs ?? 5),
    warm = Number(options.warm ?? 3),
    from =
      options.from ??
      new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  if (
    !Number.isInteger(runs) ||
    runs < 1 ||
    runs > 20 ||
    !Number.isInteger(warm) ||
    warm < 1 ||
    warm > 20
  )
    throw Error('runs and warm must be integers from 1 to 20.');
  const dataDirectory = path.join(ROOT, 'data'),
    snapshot = path.join(
      dataDirectory,
      `benchmark-snapshot-${randomUUID()}.sqlite`,
    );
  const source = new DatabaseSync(path.join(dataDirectory, 'chess.sqlite'), {
    readOnly: true,
  });
  const records = [];
  try {
    console.log('Preparing a consistent database snapshot…');
    await backup(source, snapshot);
    const snapshotDb = new DatabaseSync(snapshot, { readOnly: true });
    const available = snapshotDb
      .prepare('SELECT username FROM profiles ORDER BY username')
      .all()
      .map((row) => row.username);
    const profiles = options.profiles ? options.profiles.split(',') : available;
    if (profiles.some((profile) => !available.includes(profile)))
      throw Error('Unknown profile.');
    const metadata = {
      createdAt: new Date().toISOString(),
      node: process.version,
      platform: process.platform,
      cpu: os.cpus()[0]?.model,
      runs,
      warm,
      from,
      profiles,
      snapshotBytes: fs.statSync(snapshot).size,
      games: snapshotDb
        .prepare('SELECT profile,count(*) games FROM games GROUP BY profile')
        .all(),
      note: 'Cold means a fresh application process, not a cleared operating-system disk cache. Logging to disk and browser rendering are excluded. Baselines emulate data-loading strategies within the current code, not historical builds.',
    };
    snapshotDb.close();
    for (let iteration = 0; iteration < runs; iteration++) {
      for (const profile of profiles)
        for (const endpoint of endpoints) {
          for (const mode of iteration % 2 ? modes.slice().reverse() : modes) {
            const record = await runWorker([
              mode,
              endpoint,
              profile,
              snapshot,
              from,
              String(warm),
            ]);
            const previous = records.find(
              (r) => r.profile === profile && r.endpoint === endpoint,
            );
            if (previous && previous.results[0].hash !== record.results[0].hash)
              throw Error(`Responses differ: ${profile} ${endpoint} ${mode}`);
            records.push({ ...record, iteration });
            console.log(
              JSON.stringify({
                run: iteration + 1,
                profile,
                endpoint,
                mode,
                coldMs: round(record.results[0].serverMs),
              }),
            );
          }
        }
    }
    const summary = aggregate(records);
    const report = { metadata, summary, records };
    fs.writeFileSync(
      path.join(dataDirectory, 'performance-comparison.log'),
      JSON.stringify(report, null, 2),
    );
    const text = [
      '# Сравнение производительности API',
      '',
      `Дата UTC: ${metadata.createdAt}. Node.js ${metadata.node}. Период: с ${from}; соперники: люди.`,
      `Каждый сценарий: ${runs} отдельных процессов, по одному первому и ${warm} повторным запросам. Режимы чередовались. Ответы совпали побайтно.`,
      '',
      '«До» — вся история и полные анализы; «Выборочно» — выбранные партии и полные анализы; «После» — выбранные партии и компактные сводки. Это сравнение способов загрузки в текущем коде, а не запуск старых коммитов.',
      '',
      'Пустой кэш означает кэш приложения. Кэш диска ОС не очищался. Запросы последовательные, нагрузка многих пользователей и отрисовка браузера не измерялись. Запись HTTP-журнала на диск отключена.',
      '',
    ];
    for (const profile of profiles)
      for (const cache of ['cold', 'warm']) {
        text.push(
          `## ${profile} — ${cache === 'cold' ? 'первый запрос' : 'повторные запросы'}`,
          '',
          '| API | До, мс | Выборочно, мс | После, мс | Ускорение до/после |',
          '|---|---:|---:|---:|---:|',
        );
        for (const endpoint of endpoints) {
          const lookup = (mode) =>
            summary.find(
              (row) =>
                row.profile === profile &&
                row.endpoint === endpoint &&
                row.mode === mode &&
                row.cache === cache,
            );
          const before = lookup('all-full'),
            selected = lookup('selected-full'),
            after = lookup('compact');
          text.push(
            `| ${endpoint} | ${before.serverMs} | ${selected.serverMs} | ${after.serverMs} | ${round(before.serverMs / after.serverMs)}× |`,
          );
        }
        text.push(
          '',
          'Медианы времени сервера. Минимум, максимум, этапы обработки и все отдельные замеры сохранены в performance-comparison.log.',
          '',
        );
      }
    text.push(
      '## Этапы первого запроса после оптимизаций',
      '',
      '| Профиль | API | SQLite, мс | JSON.parse, мс | Расчёты и прочее, мс | JSON ответа, мс | Передача в HTTP, мс | Разобрано JSON, МиБ |',
      '|---|---|---:|---:|---:|---:|---:|---:|',
    );
    for (const row of summary.filter(
      (row) => row.mode === 'compact' && row.cache === 'cold',
    ))
      text.push(
        `| ${row.profile} | ${row.endpoint} | ${row.sqliteMs} | ${row.parseMs} | ${row.computeMs} | ${row.responseJsonMs} | ${row.sendMs} | ${round(row.parsedBytes / 1048576)} |`,
      );
    text.push(
      '',
      'SQLite включает получение строк в Node.js. «Расчёты и прочее» — остаток серверного времени после измеренных этапов, включая ожидание событий и накладные расходы. Передача в HTTP означает вызов res.end(), а не время передачи по внешней сети. Медианы отдельных этапов не обязаны суммироваться в медиану общего времени.',
      '',
    );
    fs.writeFileSync(
      path.join(dataDirectory, 'performance-comparison.md'),
      text.join('\n'),
    );
    console.log('Completed: data/performance-comparison.md');
  } finally {
    source.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = path.resolve(snapshot + suffix);
      if (!target.startsWith(path.resolve(dataDirectory) + path.sep))
        throw Error('Invalid snapshot cleanup path.');
      try {
        fs.unlinkSync(target);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
}

if (process.argv[2] === '--worker') await worker();
else await main();
