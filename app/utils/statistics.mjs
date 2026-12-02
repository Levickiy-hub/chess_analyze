export const mean = (values) => {
  const v = values.filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export const median = (values) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b),
    n = v.length;
  return n
    ? n % 2
      ? v[Math.floor(n / 2)]
      : (v[n / 2 - 1] + v[n / 2]) / 2
    : null;
};
