import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { Store } from '../app/storage/database.mjs';
import { ROOT } from '../app/config/paths.mjs';

const store = new Store(path.join(ROOT, 'data', 'chess.sqlite'));
try {
  const requested = process.argv[2];
  const profiles =
    requested && requested !== '--all'
      ? [requested]
      : store.profiles().map((profile) => profile.username);
  for (const profile of profiles) {
    if (!store.profile(profile)) throw Error('Профиль не найден: ' + profile);
    const games = store.games(profile);
    for (let offset = 0; offset < games.length; offset += 25) {
      store.analysisSummaries(profile, games.slice(offset, offset + 25));
      if (offset % 100 === 0)
        console.log(
          JSON.stringify({
            profile,
            processed: Math.min(offset + 25, games.length),
            total: games.length,
          }),
        );
      await setImmediate();
    }
    console.log(
      JSON.stringify({
        profile,
        games: games.length,
        summaries: store.db
          .prepare(
            `SELECT count(*) n FROM analysis_summaries s JOIN analyses a ON a.id=s.analysis_id JOIN games g ON g.id=a.game_id WHERE g.profile=?`,
          )
          .get(profile).n,
      }),
    );
    store.summaryCache.clear();
  }
} finally {
  store.close();
}
