import { compareSortValues } from '../../shared/sort-values.mjs';
import {
  ANALYSIS_LABELS,
  withAnalysisJob,
} from '../../shared/analysis-status.mjs';
import { chesscomAccuracy } from '../../shared/game-quality.mjs';

export const GAME_SORT_KEYS = [
  'date',
  'opponent',
  'color',
  'rating',
  'result',
  'format',
  'accuracy',
  'opponentAccuracy',
  'chesscomAccuracy',
  'opponentChesscomAccuracy',
  'status',
  'moves',
  'opponentRating',
  'opening',
];

const LABELS = {
  w: 'Белые',
  b: 'Чёрные',
  win: 'Победа',
  draw: 'Ничья',
  loss: 'Поражение',
  unknown: 'Неизвестно',
};

export function gameListRow(game, analysis, job = null) {
  const moves =
    analysis?.moves.filter(
      (m) => m.color === game.color && Number.isFinite(m.accuracy),
    ) ?? [];

  const opponentMoves = (analysis?.moves ?? []).filter(
      (m) =>
        m.color === (game.color === 'w' ? 'b' : 'w') &&
        Number.isFinite(m.accuracy),
    ),
    official = chesscomAccuracy(game);

  const playerAccuracy = official[game.color === 'w' ? 'white' : 'black'],
    opponentAccuracy = official[game.color === 'w' ? 'black' : 'white'];

  const savedPreset =
    analysis?.source === 'verified' &&
    ['quick', 'standard', 'deep'].includes(analysis.preset)
      ? analysis.preset
      : null;

  let depths =
    analysis?.summaryDepths ??
    (analysis?.positions ?? [])
      .map((p) => p?.depth)
      .filter((n) => Number.isInteger(n) && n > 0);

  if (!depths.length)
    depths = (analysis?.moves ?? [])
      .map((m) => m.depth)
      .filter((n) => Number.isInteger(n) && n > 0);

  const analysisInfo = withAnalysisJob(
    {
      savedPreset,
      depth: depths.length
        ? {
            min: Math.min(...depths),
            max: Math.max(...depths),
            positions: depths.length,
          }
        : null,
    },
    job,
  );

  return {
    id: game.id,
    end: game.end,
    opponent: game.opponent,
    opponentType: game.opponentType ?? 'unknown',
    color: game.color,
    rating: game.rating,
    opponentRating: game.opponentRating,
    result: game.outcome,
    opening: game.opening,
    eco: game.eco,
    plies: game.plies,
    format: game.timeClass,
    control: game.timeControl,
    status: analysisInfo.state,
    analysisInfo,
    accuracy: moves.length
      ? moves.reduce((sum, m) => sum + m.accuracy, 0) / moves.length
      : null,
    opponentAccuracy: opponentMoves.length
      ? opponentMoves.reduce((sum, m) => sum + m.accuracy, 0) /
        opponentMoves.length
      : null,
    chesscomAccuracy: playerAccuracy,
    opponentChesscomAccuracy: opponentAccuracy,
  };
}

export function sortGameRows(rows, key = 'date', direction = 'desc') {
  key = GAME_SORT_KEYS.includes(key) ? key : 'date';

  const value = (row) =>
    key === 'date'
      ? row.end
      : key === 'moves'
        ? row.plies
        : key === 'status'
          ? (ANALYSIS_LABELS[row.status] ?? row.status)
          : ['color', 'result'].includes(key)
            ? (LABELS[row[key]] ?? row[key])
            : row[key];

  return [...rows].sort(
    (a, b) =>
      compareSortValues(value(a), value(b), direction) ||
      compareSortValues(a.id, b.id),
  );
}
