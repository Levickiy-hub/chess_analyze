export class SolutionReplay {
  constructor(
    Chess,
    fen,
    line,
    { onChange = () => {}, schedule = setTimeout, cancel = clearTimeout } = {},
  ) {
    if (!Array.isArray(line) || !line.length)
      throw new Error('Нет проверенной линии для показа.');
    this.Chess = Chess;
    this.fen = fen;
    this.onChange = onChange;
    this.schedule = schedule;
    this.cancel = cancel;
    this.index = 0;
    this.playing = false;
    this.timer = null;
    this.token = 0;
    const b = new Chess(fen);
    this.moves = line.map((uci) => {
      if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci))
        throw new Error('Некорректный ход решения.');
      const m = b.move(uci);
      return {
        uci,
        san: m.san,
        from: m.from,
        to: m.to,
        color: m.color,
        fullmove: Number(m.before.split(' ')[5]),
      };
    });
  }
  board() {
    const b = new this.Chess(this.fen);
    for (const m of this.moves.slice(0, this.index)) b.move(m.uci);
    return b;
  }
  get last() {
    const m = this.moves[this.index - 1];
    return m ? [m.from, m.to] : null;
  }
  get next() {
    return this.moves[this.index]?.uci ?? null;
  }
  stop() {
    if (this.timer !== null) this.cancel(this.timer);
    this.timer = null;
    this.playing = false;
    this.token++;
  }
  go(index) {
    this.stop();
    this.index = Number.isFinite(index)
      ? Math.max(0, Math.min(this.moves.length, Math.trunc(index)))
      : 0;
    this.onChange();
  }
  play() {
    this.stop();
    if (this.index === this.moves.length) this.index = 0;
    this.playing = true;
    const token = this.token;
    const step = () => {
      if (token !== this.token) return;
      this.index++;
      if (this.index === this.moves.length) {
        this.playing = false;
        this.timer = null;
      } else this.timer = this.schedule(step, 900);
      this.onChange();
    };
    step();
  }
}
