import { mean } from '../utils/statistics.mjs';
import { round } from './helpers.mjs';
import { quality } from './quality.mjs';
export function buildRecommendations({
  games,
  byGame,
  playerMoves,
  critical,
  minSample,
  phases,
  openings,
  pressure,
  enough,
  sessionPosition,
  sessionRows,
}) {
  const recommendations = [];
  const weakest = [...phases]
    .filter((p) => p.evaluated >= minSample)
    .sort((a, b) => a.accuracy - b.accuracy)[0];
  if (weakest)
    recommendations.push({
      id: 'phase-' + weakest.key,
      title: 'Уделите внимание: ' + weakest.label.toLowerCase(),
      reason: `Собственный показатель качества ${round(weakest.accuracy)} / 100 на ${weakest.evaluated} оценённых ходах.`,
      action: 'Разберите ошибки этой стадии и повторите позиции в тренировках.',
      priority: 'high',
      filter: { phase: weakest.key },
      gameIds: [
        ...new Set(
          critical.filter((m) => m.phase === weakest.key).map((m) => m.gameId),
        ),
      ].slice(0, 10),
    });
  const strongest = [...phases]
    .filter((p) => p.evaluated >= minSample)
    .sort((a, b) => b.accuracy - a.accuracy)[0];
  if (strongest && strongest.key !== weakest?.key)
    recommendations.push({
      id: 'strength-' + strongest.key,
      title: 'Относительная сильная сторона: ' + strongest.label.toLowerCase(),
      reason: `В этой выборке показатель качества выше остальных стадий: ${round(strongest.accuracy)} / 100, ${strongest.evaluated} ходов.`,
      action:
        'Сохраняйте удачные приёмы; сравните с новым периодом при том же формате и режиме анализа.',
      priority: 'low',
      filter: { phase: strongest.key },
      gameIds: games
        .filter((g) =>
          (byGame.get(g.id) ?? []).some(
            (m) => m.features.phase === strongest.key,
          ),
        )
        .slice(0, 5)
        .map((g) => g.id),
    });
  for (const opening of openings
    .filter((o) => o.games >= minSample && o.winRate < 45)
    .slice(0, 3))
    recommendations.push({
      id: 'opening-' + opening.key,
      title: 'Проверьте репертуар: ' + opening.key,
      reason: `${opening.games} партий, побед ${round(opening.winRate)}%. Это наблюдение, не доказательство неудачного выбора дебюта.`,
      action: 'Сравните первые ошибки и типичные ответы соперников.',
      priority: 'medium',
      gameIds: opening.gameIds.slice(0, 10),
      filter: { opening: opening.key.split(' · ').at(-1) },
    });
  for (const format of new Set(playerMoves.map((m) => m.format))) {
    const low = pressure.filter((m) => m.format === format),
      normal = enough.filter((m) => m.format === format),
      lowQ = quality(low),
      normalQ = quality(normal);
    if (
      lowQ.evaluated >= minSample &&
      normalQ.evaluated >= minSample &&
      normalQ.accuracy - lowQ.accuracy > 5
    )
      recommendations.push({
        id: 'time-' + format,
        title: 'Сохраните время к критическим позициям',
        reason: `${format}: качество при остатке <30 с ниже на ${round(normalQ.accuracy - lowQ.accuracy)} пунктов; ${lowQ.evaluated} оценённых ходов против ${normalQ.evaluated}.`,
        action: 'Сравните свои длинные обдумывания и ошибки в цейтноте.',
        priority: 'high',
        gameIds: low
          .filter((m) => m.category === 'blunder')
          .slice(0, 10)
          .map((m) => m.gameId),
        filter: { format },
      });
  }
  const late = sessionPosition.filter(
      (p) => p.position >= 6 && p.evaluated >= minSample,
    ),
    early = sessionPosition.filter(
      (p) => p.position <= 3 && p.evaluated >= minSample,
    );
  if (
    late.length &&
    mean(early.map((p) => p.accuracy)) - mean(late.map((p) => p.accuracy)) > 5
  )
    recommendations.push({
      id: 'session',
      title: 'Попробуйте перерыв в длинной сессии',
      reason:
        'В поздних партиях наблюдается снижение качества. Это статистическая связь, не определение усталости или тильта.',
      action: 'Сравните результат после перерывов на следующем периоде.',
      priority: 'medium',
      gameIds: sessionRows
        .filter((s) => s.games >= 6)
        .flatMap((s) => s.gameIds)
        .slice(0, 10),
      filter: {},
    });
  if (!recommendations.length)
    recommendations.push({
      id: 'coverage',
      title: 'Соберите сопоставимую выборку',
      reason:
        'Для надёжных персональных выводов нужны оценённые партии одного формата и достаточный размер выборки.',
      action: 'Запустите анализ, затем сравните периоды по одному формату.',
      priority: 'medium',
      gameIds: [],
      filter: {},
    });

  return recommendations;
}
