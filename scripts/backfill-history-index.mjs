import path from 'node:path';
import { Store } from '../app/storage/database.mjs';
import { ROOT } from '../app/config/paths.mjs';
import { ensureHistoryIndex } from '../app/storage/history-query.mjs';

const store = new Store(path.join(ROOT, 'data', 'chess.sqlite'));
try {
  for (const { username } of store.profiles()) {
    ensureHistoryIndex(store, username);
    console.log(
      JSON.stringify({
        profile: username,
        rows: store.db
          .prepare('SELECT count(*) n FROM game_history WHERE profile=?')
          .get(username).n,
      }),
    );
  }
} finally {
  store.close();
}
