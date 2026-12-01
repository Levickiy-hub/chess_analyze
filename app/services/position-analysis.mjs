import { UciEngine, PRESETS } from '../analysis/engine.mjs';
import { positionRequest } from '../chess/position-request.mjs';
import { json } from '../http/response.mjs';
export function createPositionAnalysis(
  store,
  { createEngine = (options) => new UciEngine(options) } = {},
) {
  let active = null,
    closed = false;
  return {
    async respond(req, res, readBody) {
      if (closed) {
        json(res, 503, { error: 'Приложение завершает работу.' });
        return;
      }
      if (active) {
        json(res, 429, { error: 'Дождитесь текущего анализа позиции.' });
        return;
      }
      const current = { controller: new AbortController(), engine: null };
      active = current;
      const disconnect = () => {
        if (!res.writableEnded) current.controller.abort();
      };
      res.on('close', disconnect);
      try {
        const input = await readBody(),
          position = positionRequest(input);
        if (current.controller.signal.aborted)
          throw new Error('Анализ остановлен.');
        current.engine = createEngine({ hash: store.settings().hash });
        const { fen, ...history } = position;
        const result = await current.engine.analyze(fen, {
          ...history,
          ...(PRESETS[input.preset] ?? PRESETS.standard),
          multiPV: 3,
          signal: current.controller.signal,
        });
        if (!res.destroyed) json(res, 200, result);
      } finally {
        res.removeListener('close', disconnect);
        current.engine?.close();
        if (active === current) active = null;
      }
    },
    close() {
      closed = true;
      active?.controller.abort();
      active?.engine?.close();
    },
  };
}
