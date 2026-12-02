import { getDateFormatter } from '../../shared/date-format.mjs';
import { json } from '../http/response.mjs';
import { body } from '../http/request.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { backup } from 'node:sqlite';
import { username } from '../utils/identifiers.mjs';
import { PRESETS } from '../analysis/engine.mjs';
export function createSettingsRoutes({ store, runner, root }) {
  return async function handle({ req, res, route }) {
    if (route === '/api/health') {
      json(res, 200, { ok: true, version: '2.0.0' });
      return true;
    }
    if (route === '/api/bootstrap' && req.method === 'GET') {
      json(res, 200, {
        profiles: store.profiles(),
        settings: store.settings(),
        presets: PRESETS,
      });
      return true;
    }
    if (route === '/api/profiles' && req.method === 'POST') {
      const input = await body(req),
        name = username(input.username);
      store.saveProfile(name, { local: true });
      json(res, 201, {
        profile: store.profile(name),
        job: input.sync === false ? null : runner.enqueueSync(name),
      });
      return true;
    }
    if (route === '/api/settings' && req.method === 'PATCH') {
      const input = await body(req),
        allowed = {};
      if (input.timezone !== undefined) {
        getDateFormatter('en', { timeZone: input.timezone }).format();
        allowed.timezone = input.timezone;
      }
      for (const [key, min, max] of [
        ['sessionGap', 5, 240],
        ['minSample', 3, 1000],
        ['hash', 16, 256],
      ])
        if (input[key] !== undefined) {
          if (
            !Number.isInteger(input[key]) ||
            input[key] < min ||
            input[key] > max
          )
            throw new Error('Недопустимое значение ' + key);
          allowed[key] = input[key];
        }
      if (input.preset !== undefined) {
        if (!PRESETS[input.preset]) throw new Error('Неизвестный режим.');
        allowed.preset = input.preset;
      }
      for (const key of ['includeRecovered', 'autoAnalyze'])
        if (input[key] !== undefined) {
          if (typeof input[key] !== 'boolean')
            throw new Error('Ожидается логическое значение ' + key);
          allowed[key] = input[key];
        }
      json(res, 200, store.setSettings(allowed));
      return true;
    }
    if (route === '/api/backup' && req.method === 'POST') {
      const name =
          'chess-' + new Date().toISOString().replaceAll(':', '-') + '.sqlite',
        file = path.join(root, 'data', 'backups', name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await backup(store.db, file);
      json(res, 201, { file, name });
      return true;
    }

    return false;
  };
}
