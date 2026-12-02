import { selectGames } from './selection.mjs';
import { prepareMoves, buildQuality, analysisCoverage } from './quality.mjs';
import { createGroupStats } from './groups.mjs';
import { buildResults } from './results.mjs';
import { buildRatings } from './ratings.mjs';
import { buildOpenings, buildOpeningTree } from './openings.mjs';
import { buildStages } from './stages.mjs';
import { buildTime } from './time.mjs';
import { buildSessions } from './sessions.mjs';
import { buildOpponents } from './opponents.mjs';
import { buildSkillProfile } from './skill-profile.mjs';
import { buildRecommendations } from './recommendations.mjs';
import { methodology } from './methodology.mjs';

export function analytics(store, profile, filter = {}, { view } = {}) {
  const selection = selectGames(store, profile, filter, { compact: true }),
    moves = prepareMoves(selection, filter);
  const context = {
    ...selection,
    ...moves,
    filter,
    minSample: selection.settings.minSample,
    groupStats: createGroupStats(moves.byGame),
  };
  if (view === 'tree')
    return {
      profile,
      timezone: selection.timezone,
      filter,
      sample: selection.games.length,
      coverage: analysisCoverage(context),
      tree: buildOpeningTree(selection.games),
    };
  const results = buildResults(context),
    ratings = buildRatings(context),
    openings = buildOpenings(context),
    stages = buildStages(context),
    time = buildTime(context);
  const sessions = buildSessions({
      ...context,
      allGames: store.sessionGames(profile),
    }),
    opponents = buildOpponents(context);
  const skillProfile = buildSkillProfile(context);
  const recommendations = buildRecommendations({
    ...context,
    ...stages,
    ...openings,
    ...time,
    ...sessions,
  });
  return {
    profile,
    timezone: selection.timezone,
    filter,
    sample: selection.games.length,
    strongestOpponent: opponents.strongestOpponent,
    strongestDefeatedOpponent: opponents.strongestDefeatedOpponent,
    ...buildQuality(context),
    ...results,
    ratings,
    ...openings,
    ...stages,
    time: time.time,
    sessions: sessions.sessions,
    sessionPosition: sessions.sessionPosition,
    afterResult: sessions.afterResult,
    heatmap: time.heatmap,
    opponents: opponents.opponents,
    ratingBands: opponents.ratingBands,
    differenceBands: opponents.differenceBands,
    skills: skillProfile.skills,
    skillProfile,
    recommendations,
    methodology: methodology(selection.settings),
  };
}
