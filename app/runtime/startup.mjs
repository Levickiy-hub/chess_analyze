import fs from 'node:fs';
import path from 'node:path';
import { ROOT as root } from '../config/paths.mjs';
import { createHttpLogger } from '../http/logging.mjs';
export async function startApplication(createApplication) {
  const lock = path.join(root, 'data', 'app.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  if (fs.existsSync(lock)) {
    let alive = false;
    try {
      const pid = Number(fs.readFileSync(lock, 'utf8'));
      if (Number.isInteger(pid) && pid > 0) {
        process.kill(pid, 0);
        alive = true;
      }
    } catch (error) {
      if (error.code === 'EPERM') alive = true;
    }
    if (alive)
      throw new Error(
        'Приложение уже запущено. Откройте существующий локальный адрес.',
      );
    fs.unlinkSync(lock);
  }
  const fd = fs.openSync(lock, 'wx');
  fs.writeFileSync(fd, String(process.pid));
  fs.closeSync(fd);
  const release = () => {
    try {
      if (fs.readFileSync(lock, 'utf8') === String(process.pid))
        fs.unlinkSync(lock);
    } catch {}
  };
  process.once('exit', release);
  let app, logger;
  try {
    logger = createHttpLogger({ directory: path.join(root, 'data', 'logs') });
    app = createApplication({ logger });
  } catch (error) {
    await logger?.close();
    release();
    throw error;
  }
  const port = Number(process.env.PORT ?? 3000);
  app.server.listen(port, '127.0.0.1', () =>
    console.log(`Персональная шахматная аналитика: http://127.0.0.1:${port}`),
  );
  app.server.on('error', async (error) => {
    console.error(error.message);
    process.exitCode = 1;
    await app.close();
    release();
  });
  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, async () => {
      if (closing) return;
      closing = true;
      await app.close();
      release();
    });
  return app;
}
