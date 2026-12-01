import http from 'node:http';
import path from 'node:path';
import { Store } from './storage/database.mjs';
import { JobRunner } from './runtime/jobs.mjs';
import { ROOT } from './config/paths.mjs';
import { startApplication } from './runtime/startup.mjs';
import { opponentSelection } from './games/opponent-kind.mjs';
import { prepareRequest } from './http/security.mjs';
import { json, respondError } from './http/response.mjs';
import { serveStatic } from './http/static.mjs';
import { logRequest } from './http/logging.mjs';
import { createSettingsRoutes } from './routes/settings.mjs';
import { createOpeningsRoutes } from './routes/openings.mjs';
import { createTrainingRoutes } from './routes/training.mjs';
import { createAnalyticsRoutes } from './routes/analytics.mjs';
import { createGamesRoutes } from './routes/games.mjs';
import { createJobsRoutes } from './routes/jobs.mjs';
import { createPositionRoutes } from './routes/position.mjs';
import { createPositionAnalysis } from './services/position-analysis.mjs';
import { createReports } from './services/reports.mjs';
import { createJobEvents } from './services/job-events.mjs';

export function createApplication({
  filename = path.join(ROOT, 'data', 'chess.sqlite'),
  runJobs = true,
  logger = null,
} = {}) {
  const store = new Store(filename),
    runner = new JobRunner(store);

  const positionAnalysis = createPositionAnalysis(store),
    reports = createReports(store);
  const jobEvents = createJobEvents(store);

  const dependencies = {
    store,
    runner,
    root: ROOT,
    positionAnalysis,
    reports,
    jobEvents,
  };
  const settings = createSettingsRoutes(dependencies);

  const routes = [
    createOpeningsRoutes,
    createTrainingRoutes,
    createAnalyticsRoutes,
    createGamesRoutes,
    createJobsRoutes,
    createPositionRoutes,
  ].map((create) => create(dependencies));

  const server = http.createServer(async (req, res) => {
    const requestLog = logRequest(req, res, logger);
    try {
      const context = prepareRequest(req, res);

      if (!context) return;

      if (await settings(context)) return;

      const { query, route } = context;
      context.profile = query.profile ?? store.profiles()[0]?.username;
      context.opponents = opponentSelection(query.opponentType ?? 'all');
      query.opponentType = context.opponents;

      if (route.startsWith('/api/')) {
        if (
          route !== '/api/position' &&
          (!context.profile || !store.profile(context.profile))
        )
          throw new Error('Добавьте шахматный профиль.');
        for (const handle of routes) if (await handle(context)) return;
        json(res, 404, { error: 'Метод API не найден.' });
        return;
      }

      serveStatic(context, ROOT);
    } catch (error) {
      requestLog.error(error);
      respondError(res, error);
    }
  });

  if (runJobs) runner.start();

  let closing;

  return {
    server,
    store,
    runner,
    close() {
      return (closing ??= (async () => {
        jobEvents.close();
        positionAnalysis.close();
        await runner.stop();
        await new Promise((resolve) =>
          server.listening ? server.close(resolve) : resolve(),
        );
        reports.clear();
        store.close();
        await logger?.close?.();
      })());
    },
  };
}

export function start() {
  return startApplication(createApplication);
}
