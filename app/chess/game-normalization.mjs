import { Chess } from 'chess.js';
import { identifyOpening } from '../openings/openings.mjs';
import { opponentKind } from '../games/opponent-kind.mjs';
import { username, digest } from '../utils/identifiers.mjs';
import { clockMoves, seconds } from './clocks.mjs';
import { boardFeatures } from './board-features.mjs';

export const NORMALIZATION_VERSION = 2;

function parseDate(date, time = '00:00:00') {
  const day = String(date ?? '').replaceAll('.', '-');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !/^\d{2}:\d{2}:\d{2}$/.test(time) ||
    seconds(time) === null ||
    Number(time.slice(0, 2)) >= 24
  )
    return null;
  const ms = Date.parse(day + 'T' + time + 'Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day
    ? Math.floor(ms / 1000)
    : null;
}

// Refresh cheap derived fields on read; raw PGN and engine results stay untouched.
export function upgradeSavedGame(game) {
  const kind = opponentKind(game);
  game = { ...game, opponentType: kind.type, opponentTypeReason: kind.reason };
  if (game.normalizationVersion === NORMALIZATION_VERSION) return game;
  const h = game.headers ?? {},
    raw = game.raw ?? {},
    date = h.EndDate ?? h.UTCDate ?? h.Date,
    endTime = h.EndTime ?? h.UTCTime;
  const end = Number.isFinite(raw.end_time)
    ? raw.end_time
    : parseDate(date, endTime ?? '00:00:00');
  const startTime = h.UTCTime ?? h.StartTime,
    start = startTime ? parseDate(h.UTCDate ?? h.Date, startTime) : null;
  const rankPieces = (fen, color) => {
    const rank = fen?.split(' ')[0]?.split('/')[color === 'w' ? 7 : 0] ?? '';
    let file = 0,
      count = 0;
    for (const c of rank) {
      if (/[1-8]/.test(c)) {
        file += Number(c);
        continue;
      }
      if (
        (c === (color === 'w' ? 'N' : 'n') && [1, 6].includes(file)) ||
        (c === (color === 'w' ? 'B' : 'b') && [2, 5].includes(file))
      )
        count++;
      file++;
    }
    return count;
  };
  const moves = clockMoves(game.moves, game.timeControl, game.initialFen).map(
    (m) => ({
      ...m,
      features: {
        ...m.features,
        ...Object.fromEntries(
          ['w', 'b'].map((c) => [
            c,
            { ...m.features?.[c], undeveloped: rankPieces(m.fen, c) },
          ]),
        ),
      },
    }),
  );
  return {
    ...game,
    normalizationVersion: NORMALIZATION_VERSION,
    end,
    start,
    endPrecision:
      end === null
        ? 'unknown'
        : Number.isFinite(raw.end_time) || endTime
          ? 'second'
          : 'day',
    duration:
      Number.isFinite(end) && Number.isFinite(start) && end >= start
        ? end - start
        : null,
    moves,
  };
}

export function normalizeGame(raw, profile) {
  if (!raw || typeof raw.pgn !== 'string' || !raw.pgn.trim())
    throw new Error('PGN отсутствует.');
  if (raw.rules && raw.rules !== 'chess')
    throw new Error(
      'Поддерживаются стандартные шахматы; разновидность ' +
        raw.rules +
        ' пропущена.',
    );
  const chess = new Chess();
  chess.loadPgn(raw.pgn);
  const headers = chess.getHeaders();
  const name = username(profile),
    white = String(raw.white?.username ?? headers.White ?? '').toLowerCase(),
    black = String(raw.black?.username ?? headers.Black ?? '').toLowerCase();
  if (name !== white && name !== black)
    throw new Error('Профиль не является участником партии.');
  const color = name === white ? 'w' : 'b',
    self = color === 'w' ? 'white' : 'black',
    opp = color === 'w' ? 'black' : 'white';
  const history = chess.history({ verbose: true }),
    comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]));
  const moves = history.map((m, i) => {
    const comment = comments.get(m.after) ?? '';
    return {
      ply: i + 1,
      fullmove: Number(m.before.split(' ')[5]),
      color: m.color,
      san: m.san,
      uci: m.lan,
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured ?? null,
      promotion: m.promotion ?? null,
      fen: m.before,
      after: m.after,
      clock: null,
      spent: null,
      comment,
      features: boardFeatures(m.before),
    };
  });
  const result = headers.Result;
  const outcome =
    result === '1/2-1/2'
      ? 'draw'
      : result === '1-0'
        ? color === 'w'
          ? 'win'
          : 'loss'
        : result === '0-1'
          ? color === 'b'
            ? 'win'
            : 'loss'
          : 'unknown';
  const openingUrl = raw.eco ?? headers.ECOUrl ?? '',
    slug = openingUrl.split('/').filter(Boolean).at(-1) ?? '';
  const reference = identifyOpening(moves);
  const opening =
    headers.Opening ??
    (slug
      ? decodeURIComponent(slug).replaceAll('-', ' ')
      : (reference?.name ?? 'Дебют не определён'));
  return upgradeSavedGame({
    id: raw.uuid ?? digest(raw.url ?? raw.pgn).slice(0, 32),
    profile: name,
    url: raw.url ?? headers.Link ?? null,
    pgn: raw.pgn,
    headers,
    color,
    opponent:
      raw[opp]?.username ?? headers[color === 'w' ? 'Black' : 'White'] ?? '?',
    rating:
      Number(
        raw[self]?.rating ?? headers[color === 'w' ? 'WhiteElo' : 'BlackElo'],
      ) || null,
    opponentRating:
      Number(
        raw[opp]?.rating ?? headers[color === 'w' ? 'BlackElo' : 'WhiteElo'],
      ) || null,
    outcome,
    reason: raw[self]?.result ?? headers.Termination ?? 'unknown',
    opponentReason: raw[opp]?.result ?? null,
    end: null,
    start: null,
    duration: null,
    timeClass: raw.time_class ?? 'unknown',
    timeControl: raw.time_control ?? headers.TimeControl ?? '?',
    rated: raw.rated === true,
    rules: 'chess',
    opening,
    eco: headers.ECO ?? (slug ? null : (reference?.eco ?? null)),
    initialFen: history[0]?.before ?? chess.fen(),
    finalFen: chess.fen(),
    plies: moves.length,
    moves,
    raw,
  });
}
