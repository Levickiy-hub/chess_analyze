import { json } from '../http/response.mjs';
import { body } from '../http/request.mjs';
import {
  habitReport,
  startHabit,
  habitTrainingReport,
  habitAction,
} from '../training/habits.mjs';
import {
  startLearning,
  learningReport,
  learningAction,
} from '../training/learning.mjs';
import {
  practiceAction,
  practiceDashboard,
  randomPracticePuzzle,
} from '../training/practice.mjs';
import { selectGames } from '../analytics/selection.mjs';
import { matchesOpponent } from '../games/opponent-kind.mjs';
export function createTrainingRoutes({ store, runner, reports }) {
  return async function handle({
    req,
    res,
    route,
    query,
    url,
    profile,
    opponents,
  }) {
    const trainingAction =
      /^\/api\/(learning|habits)\/([^/]+)\/(pause|resume|complete)$/.exec(
        route,
      );
    if (trainingAction && req.method === 'POST') {
      json(
        res,
        200,
        (trainingAction[1] === 'learning' ? learningAction : habitAction)(
          store,
          profile,
          trainingAction[2],
          trainingAction[3],
        ),
      );
      return true;
    }
    if (route === '/api/habits' && req.method === 'GET') {
      const compute = () =>
        habitReport(
          selectGames(store, profile, query, { compact: true }),
          query,
        );
      // Job status can change without a data revision, so do not cache that filter.
      const report = query.status
        ? compute()
        : reports.get(
            'habits:' + profile + ':' + url.searchParams.toString(),
            compute,
          );
      json(res, 200, report);
      return true;
    }
    if (route === '/api/habits/training' && req.method === 'GET') {
      json(
        res,
        200,
        habitTrainingReport(store, profile, Date.now(), opponents),
      );
      return true;
    }
    const habitRefill = /^\/api\/habits\/([^/]+)\/refill$/.exec(route);
    if (habitRefill && req.method === 'POST') {
      json(
        res,
        201,
        runner.enqueuePuzzles(profile, {
          mode: 'habit',
          trainingId: habitRefill[1],
        }),
      );
      return true;
    }
    if (route === '/api/habits/start' && req.method === 'POST') {
      const input = await body(req);
      if (
        typeof input.key !== 'string' ||
        !input.filter ||
        typeof input.filter !== 'object' ||
        Array.isArray(input.filter)
      )
        throw new Error('Выберите вывод тренера.');
      const training = startHabit(store, profile, input.key, {
          ...input.filter,
          opponentType: opponents,
        }),
        job = runner.enqueuePuzzles(profile, {
          mode: 'habit',
          trainingId: training.id,
        });
      json(res, 201, { trainingId: training.id, job });
      return true;
    }

    if (route === '/api/learning' && req.method === 'GET') {
      json(res, 200, learningReport(store, profile, Date.now(), opponents));
      return true;
    }
    if (route === '/api/learning/start' && req.method === 'POST') {
      const input = await body(req),
        cycle = startLearning(store, profile, {
          ...input,
          opponentType: opponents,
        }),
        job = runner.enqueuePuzzles(profile, { opponentType: opponents });
      json(res, 201, { cycle, job });
      return true;
    }
    if (route === '/api/puzzles/random' && req.method === 'GET') {
      json(
        res,
        200,
        randomPracticePuzzle(
          store,
          profile,
          (query.exclude ?? '').split(',').filter(Boolean),
          Math.random,
          opponents,
        ),
      );
      return true;
    }
    if (route === '/api/puzzles' && req.method === 'GET') {
      json(
        res,
        200,
        practiceDashboard(store, profile, Date.now(), 100, opponents),
      );
      return true;
    }
    const puzzleMatch =
      /^\/api\/puzzles\/([^/]+)\/(start|attempt|hint|solution|reset)$/.exec(
        route,
      );
    if (puzzleMatch && req.method === 'POST') {
      const puzzle = store.db
        .prepare('SELECT game_id FROM puzzles WHERE id=? AND profile=?')
        .get(puzzleMatch[1], profile);
      if (
        !puzzle ||
        !matchesOpponent(store.game(puzzle.game_id, false), opponents)
      )
        throw new Error('Задача не входит в выбранный тип соперников.');
      json(
        res,
        200,
        practiceAction(store, profile, puzzleMatch[1], puzzleMatch[2], {
          ...(await body(req)),
          opponentType: opponents,
        }),
      );
      return true;
    }

    return false;
  };
}
