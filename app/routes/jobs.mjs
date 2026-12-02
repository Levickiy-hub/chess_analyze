import { json } from '../http/response.mjs';
import { body } from '../http/request.mjs';
import { selectGames } from '../analytics/selection.mjs';
export function createJobsRoutes({ store, runner, jobEvents }) {
  return async function handle({ req, res, route, query, profile, opponents }) {
    if (route === '/api/jobs/events' && req.method === 'GET') {
      jobEvents.subscribe(profile, res);
      return true;
    }
    if (route === '/api/jobs' && req.method === 'GET') {
      json(res, 200, store.jobs(profile));
      return true;
    }
    if (route === '/api/jobs' && req.method === 'POST') {
      const input = await body(req);
      let job;
      if (input.kind === 'sync') job = runner.enqueueSync(profile);
      else if (input.kind === 'puzzles')
        job = runner.enqueuePuzzles(profile, {
          mode: input.mode ?? 'cycle',
          opponentType: opponents,
        });
      else if (input.kind === 'analysis') {
        const ids = Array.isArray(input.gameIds)
          ? input.gameIds
          : selectGames(store, profile, query, { compact: true }).games.map(
              (g) => g.id,
            );
        if (ids.length > 100000)
          throw new Error('Не более 100 000 партий в задании.');
        job = runner.enqueueAnalysis(profile, ids, {
          preset: input.preset ?? store.settings().preset,
          mode: input.mode ?? 'pending',
        });
      } else throw new Error('Неизвестный тип задания.');
      json(res, 201, job);
      return true;
    }
    const jobMatch = /^\/api\/jobs\/([^/]+)\/(pause|resume|cancel|retry)$/.exec(
      route,
    );
    if (jobMatch && req.method === 'POST') {
      if (store.job(jobMatch[1])?.profile !== profile)
        throw new Error('Задание не найдено.');
      json(res, 200, runner.action(jobMatch[1], jobMatch[2]));
      return true;
    }

    return false;
  };
}
