import { matchesOpponent, opponentSelection } from '../games/opponent-kind.mjs';
import {
  analysisQueue,
  withAnalysisJob,
} from '../../shared/analysis-status.mjs';
import { ratingDifference } from './helpers.mjs';
import { localTime } from './helpers.mjs';
export function selectGames(
  store,
  profile,
  filter = {},
  { compact = false } = {},
) {
  const settings = store.settings(),
    timezone = filter.timezone ?? settings.timezone,
    all = store.candidateGames(profile, filter);
  const opponents = opponentSelection(filter.opponentType ?? 'all');
  const byAnalysis = [
      'pending',
      'queued',
      'running',
      'quick',
      'standard',
      'deep',
    ].includes(filter.status),
    queue = byAnalysis ? analysisQueue(store.jobs(profile)) : null;
  const candidates = all.filter((g) => {
    if (!matchesOpponent(g, opponents)) return false;
    const date = localTime(g.end, timezone);
    if (
      (filter.from && (!date || date.date < filter.from)) ||
      (filter.to && (!date || date.date > filter.to))
    )
      return false;
    for (const [key, prop] of [
      ['color', 'color'],
      ['format', 'timeClass'],
      ['result', 'outcome'],
      ['reason', 'reason'],
    ])
      if (filter[key] && g[prop] !== filter[key]) return false;
    if (filter.control && g.timeControl !== filter.control) return false;
    if (
      filter.opponent &&
      !g.opponent.toLowerCase().includes(filter.opponent.toLowerCase())
    )
      return false;
    if (
      filter.opening &&
      !(g.opening + ' ' + g.eco)
        .toLowerCase()
        .includes(filter.opening.toLowerCase())
    )
      return false;
    if (filter.rated && g.rated !== (filter.rated === 'true')) return false;
    for (const [key, val] of [
      ['minRating', g.rating],
      ['minOpponent', g.opponentRating],
      ['minDifference', ratingDifference(g)],
    ])
      if (
        filter[key] !== undefined &&
        filter[key] !== '' &&
        (!Number.isFinite(val) || val < Number(filter[key]))
      )
        return false;
    for (const [key, val] of [
      ['maxRating', g.rating],
      ['maxOpponent', g.opponentRating],
      ['maxDifference', ratingDifference(g)],
    ])
      if (
        filter[key] !== undefined &&
        filter[key] !== '' &&
        (!Number.isFinite(val) || val > Number(filter[key]))
      )
        return false;
    if (
      filter.hour !== undefined &&
      filter.hour !== '' &&
      date?.hour !== Number(filter.hour)
    )
      return false;
    if (
      filter.hourFrom !== undefined &&
      filter.hourFrom !== '' &&
      (!date ||
        date.hour < Number(filter.hourFrom) ||
        date.hour >= Number(filter.hourFrom) + 3)
    )
      return false;
    if (
      filter.weekday !== undefined &&
      filter.weekday !== '' &&
      date?.weekday !== Number(filter.weekday)
    )
      return false;
    if (filter.phase && !g.moves.some((m) => m.features.phase === filter.phase))
      return false;
    return true;
  });
  const analyses = compact
    ? store.analysisSummaries(profile, candidates)
    : store.analyses(profile, candidates);
  const games = candidates.filter((g) => {
    const a = analyses.get(g.id);
    if (
      byAnalysis &&
      withAnalysisJob(
        {
          savedPreset:
            a?.source === 'verified' &&
            ['quick', 'standard', 'deep'].includes(a.preset)
              ? a.preset
              : null,
        },
        queue.get(g.id),
      ).state !== filter.status
    )
      return false;
    if (
      !byAnalysis &&
      filter.status &&
      ((filter.status === 'verified' && a?.source !== 'verified') ||
        (filter.status === 'recovered' && a?.source !== 'recovered') ||
        (filter.status === 'pending' && a?.source === 'verified'))
    )
      return false;
    if (filter.version && a?.version !== filter.version) return false;
    if (
      filter.category &&
      !a?.moves.some(
        (m) => m.color === g.color && m.category === filter.category,
      )
    )
      return false;
    if (
      filter.motif &&
      !a?.moves.some(
        (m) => m.color === g.color && m.motifs.includes(filter.motif),
      )
    )
      return false;
    return true;
  });
  const details = new Map();
  return {
    games,
    analyses,
    settings,
    timezone,
    ...(compact
      ? {
          loadAnalysis: (game) => {
            if (!details.has(game.id))
              details.set(game.id, store.analysis(game.id));
            return details.get(game.id);
          },
        }
      : {}),
  };
}
