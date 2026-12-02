export function gameConditions(profile, filter = {}, prefix = '') {
  const where = [`${prefix}profile=?`],
    params = [profile];
  for (const [key, column] of [
    ['color', 'color'],
    ['format', 'format'],
    ['result', 'outcome'],
  ]) {
    if (filter[key]) {
      where.push(`${prefix}${column}=?`);
      params.push(filter[key]);
    }
  }
  for (const [key, column, comparison] of [
    ['minRating', 'rating', '>='],
    ['maxRating', 'rating', '<='],
    ['minOpponent', 'opponent_rating', '>='],
    ['maxOpponent', 'opponent_rating', '<='],
  ]) {
    if (
      filter[key] !== undefined &&
      filter[key] !== '' &&
      Number.isFinite(Number(filter[key]))
    ) {
      where.push(`${prefix}${column}${comparison}?`);
      params.push(Number(filter[key]));
    }
  }
  const dates = [],
    bounds = [];
  for (const key of ['from', 'to']) {
    const text = filter[key];
    if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) continue;
    const date = Date.parse(text + 'T00:00:00Z');
    if (
      !Number.isFinite(date) ||
      new Date(date).toISOString().slice(0, 10) !== text
    )
      continue;
    // Conservative UTC bounds; the exact local date is still checked in selection.
    dates.push(key === 'from' ? `${prefix}end_time>=?` : `${prefix}end_time<?`);
    bounds.push(date / 1000 + (key === 'from' ? -2 : 3) * 86400);
  }
  if (dates.length) {
    where.push(...dates);
    params.push(...bounds);
  }
  return { where, params };
}

export function candidateGamesQuery(profile, filter = {}) {
  const { where, params } = gameConditions(profile, filter);
  return {
    sql: `SELECT data FROM games WHERE ${where.join(' AND ')} ORDER BY end_time,id`,
    params,
  };
}
