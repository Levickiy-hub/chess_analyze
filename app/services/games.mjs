import { selectGames } from '../analytics/selection.mjs';
import { chesscomAccuracy } from '../../shared/game-quality.mjs';
export { historyPage } from '../storage/history-query.mjs';
import { openingTheory } from '../openings/opening-theory.mjs';
import { habitReport, habitEntries } from '../training/habits.mjs';
export function reviewGame(store, game, profile, opponents) {
  game.chesscomAccuracy = chesscomAccuracy(game);
  delete game.raw;
  game.theory = openingTheory(game);
  const insights = habitReport(
    selectGames(
      store,
      profile,
      {
        format: game.timeClass,
        opponentType: opponents,
      },
      { compact: true },
    ),
    { format: game.timeClass, opponentType: opponents },
  );
  game.habitTags = insights.priorities.flatMap((p) =>
    habitEntries(
      [game],
      new Map([[game.id, game.analysis]]),
      p.kind,
      p.format,
      p.preset,
      opponents,
    )
      .filter((e) => e.matches)
      .map((e) => ({
        ply: e.move.ply,
        title: p.title,
        key: p.key,
        evidence: e.evidence,
        format: p.format,
      })),
  );

  return game;
}
