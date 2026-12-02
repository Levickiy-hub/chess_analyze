import { getDateFormatter } from '../shared/date-format.mjs';
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const number = (v) =>
  Number.isFinite(v)
    ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(v)
    : '—';
export const RATING_PERIODS = [
  ['7', '7 дней'],
  ['30', '30 дней'],
  ['90', '90 дней'],
  ['365', '1 год'],
  ['all', 'Всё время'],
  ['custom', 'Свой диапазон'],
];
export function ratingPeriodHTML(selected = 'all') {
  const label =
    RATING_PERIODS.find(([key]) => key === selected)?.[1] ?? 'Свой диапазон';
  return /* HTML */ `
    <details class="rating-period-picker">
      <summary
        aria-haspopup="menu"
        aria-label="Период графика: ${label}"
      >
        <svg
          class="rating-calendar"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <rect
            x="3"
            y="5"
            width="18"
            height="16"
            rx="2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
          />
          <path
            d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m3 0h1M7 17h2m3 0h2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
          />
        </svg>
        <span data-rating-period-label>${label}</span>
      </summary>
      <div
        class="rating-period-options"
        role="menu"
        aria-label="Выбрать период"
      >
        ${RATING_PERIODS.map(
          ([key, text]) => /* HTML */ `
            <button
              type="button"
              role="menuitemradio"
              aria-checked="${selected === key}"
              data-rating-period="${key}"
              class="${selected === key ? 'selected' : ''}"
            >
              <span>${text}</span>
              <span
                class="rating-period-check"
                aria-hidden="true"
              >
                ✓
              </span>
            </button>
          `,
        ).join('')}
      </div>
    </details>
  `;
}
export class RatingWindow {
  constructor(series, timezone = 'Europe/Moscow', saved = null) {
    this.timezone = timezone;
    const day = getDateFormatter('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    this.day = day;
    this.points = series
      .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.rating))
      .map((p, i) => ({
        ...p,
        index: i,
        day: day.format(new Date(p.time * 1000)),
      }))
      .sort((a, b) => a.time - b.time || a.index - b.index);
    const a = this.points[0]?.time ?? 0,
      b = this.points.at(-1)?.time ?? 1;
    this.domain = a === b ? [a - 1, b + 1] : [a, b];
    this.minSpan = Math.min(
      this.domain[1] - this.domain[0],
      Math.max(0.001, (this.domain[1] - this.domain[0]) / 10000),
    );
    this.reset();
    if (
      saved &&
      Number.isFinite(saved.start) &&
      Number.isFinite(saved.end) &&
      saved.end > saved.start
    ) {
      this.setWindow(saved.start, saved.end);
      if (saved.dateFilter) {
        this.dateFilter = saved.dateFilter;
        this.from = saved.from;
        this.to = saved.to;
      }
      if (saved.empty) {
        this.empty = true;
        this.from = saved.from;
        this.to = saved.to;
      }
    }
  }
  get visible() {
    return this.empty
      ? []
      : this.points.filter(
          (p) =>
            p.time >= this.start &&
            p.time <= this.end &&
            (!this.dateFilter ||
              ((!this.dateFilter.from || p.day >= this.dateFilter.from) &&
                (!this.dateFilter.to || p.day <= this.dateFilter.to))),
        );
  }
  get movable() {
    return (
      this.points.length > 1 && this.points[0].time !== this.points.at(-1).time
    );
  }
  dates() {
    const p = this.visible;
    this.from =
      p[0]?.day ??
      (this.points.length ? this.day.format(new Date(this.start * 1000)) : '');
    this.to =
      p.at(-1)?.day ??
      (this.points.length ? this.day.format(new Date(this.end * 1000)) : '');
  }
  reset() {
    [this.start, this.end] = this.domain;
    this.empty = false;
    this.dateFilter = null;
    this.dates();
  }
  setWindow(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return;
    const span = clamp(b - a, this.minSpan, this.domain[1] - this.domain[0]),
      middle = (a + b) / 2;
    this.start = clamp(
      middle - span / 2,
      this.domain[0],
      this.domain[1] - span,
    );
    this.end = this.start + span;
    this.empty = false;
    this.dateFilter = null;
    this.dates();
  }
  zoom(factor, anchor = 0.5) {
    if (!this.movable || !Number.isFinite(factor) || factor <= 0) return;
    if (this.empty) {
      this.reset();
      return;
    }
    const at = clamp(anchor, 0, 1),
      span = clamp(
        (this.end - this.start) * factor,
        this.minSpan,
        this.domain[1] - this.domain[0],
      ),
      t = this.start + (this.end - this.start) * at;
    this.setWindow(t - span * at, t + span * (1 - at));
  }
  pan(fraction) {
    if (!this.movable || this.empty) return;
    const delta = (this.end - this.start) * fraction;
    this.setWindow(this.start + delta, this.end + delta);
  }
  select(a, b) {
    const start = this.start,
      span = this.end - start,
      x = clamp(Math.min(a, b), 0, 1),
      y = clamp(Math.max(a, b), 0, 1);
    this.setWindow(start + x * span, start + y * span);
  }
  byDates(from, to) {
    const valid = (s) =>
      !s ||
      (/^\d{4}-\d{2}-\d{2}$/.test(s) &&
        Number.isFinite(Date.parse(s + 'T00:00:00Z')) &&
        new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s);
    if (!valid(from) || !valid(to) || (from && to && from > to))
      throw new Error('Начальная дата должна быть не позже конечной.');
    if (!from && !to) {
      this.reset();
      return;
    }
    const matches = this.points.filter(
      (p) => (!from || p.day >= from) && (!to || p.day <= to),
    );
    if (!matches.length) {
      this.empty = true;
      this.dateFilter = { from, to };
      this.from = from;
      this.to = to;
      return;
    }
    const a = matches[0].time,
      b = matches.at(-1).time;
    this.setWindow(
      a === b ? a - this.minSpan / 2 : a,
      a === b ? b + this.minSpan / 2 : b,
    );
    this.dateFilter = { from, to };
    this.from = from;
    this.to = to;
  }
  latest(days) {
    this.setWindow(this.domain[1] - days * 86400, this.domain[1]);
  }
  snapshot() {
    return {
      start: this.start,
      end: this.end,
      empty: this.empty,
      from: this.from,
      to: this.to,
      dateFilter: this.dateFilter,
    };
  }
  summary() {
    const p = this.visible;
    return {
      games: p.length,
      last: p.at(-1)?.rating ?? null,
      max: p.length ? Math.max(...p.map((x) => x.rating)) : null,
      change: p.length ? p.at(-1).rating - p[0].rating : null,
    };
  }
  monthly() {
    const groups = new Map();
    for (const p of this.visible) {
      const month = p.day.slice(0, 7);
      if (!groups.has(month)) groups.set(month, []);
      groups.get(month).push(p.rating);
    }
    return [...groups].map(([month, values]) => ({
      month,
      games: values.length,
      average: values.reduce((a, b) => a + b, 0) / values.length,
      change: values.at(-1) - values[0],
    }));
  }
}

const W = 720,
  H = 260,
  L = 52,
  R = 18,
  T = 18,
  B = 42;
export function ratingSVG(model) {
  const p = model.visible;
  if (!p.length)
    return '<div class="empty">В этом диапазоне нет рейтинговых партий.</div>';
  let min = Math.min(...p.map((x) => x.rating)),
    max = Math.max(...p.map((x) => x.rating));
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const pad = (max - min) * 0.12;
  min -= pad;
  max += pad;
  const x = (time) =>
      L + ((W - L - R) * (time - model.start)) / (model.end - model.start),
    y = (value) => T + (H - T - B) * (1 - (value - min) / (max - min));
  const date = getDateFormatter('ru-RU', {
    timeZone: model.timezone,
    day: 'numeric',
    month: 'short',
    ...(model.end - model.start < 172800
      ? { hour: '2-digit', minute: '2-digit' }
      : { year: '2-digit' }),
  });
  const grid = Array.from({ length: 4 }, (_, i) => {
    const v = min + ((max - min) * i) / 3;
    return /* HTML */ `
      <line
        class="gridline"
        x1="${L}"
        x2="${W - R}"
        y1="${y(v)}"
        y2="${y(v)}"
      />
      <text
        x="${L - 8}"
        y="${y(v) + 3}"
        text-anchor="end"
      >
        ${number(v)}
      </text>
    `;
  }).join('');
  const path = p
    .map(
      (v, i) =>
        (i ? 'L' : 'M') + x(v.time).toFixed(2) + ',' + y(v.rating).toFixed(2),
    )
    .join(' ');
  const dots = p
    .map(
      (v) => /* HTML */ `
        <circle
          class="point"
          cx="${x(v.time)}"
          cy="${y(v.rating)}"
          r="${p.length > 200 ? 2 : 3}"
          ${v.gameId ? ` data-game="${esc(v.gameId)}" tabindex="0" role="link" aria-label="Открыть партию, рейтинг ${v.rating}"` : ''}
        >
          <title>
            ${esc(date.format(new Date(v.time * 1000)))} · ${number(v.rating)}
          </title>
        </circle>
      `,
    )
    .join('');
  const ticks = [0, 0.5, 1]
    .map(
      (f) => /* HTML */ `
        <text
          x="${L + f * (W - L - R)}"
          y="${H - 12}"
          text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}"
        >
          ${esc(date.format(new Date((model.start + f * (model.end - model.start)) * 1000)))}
        </text>
      `,
    )
    .join('');
  return /* HTML */ `
    <svg
      class="chart rating-svg"
      viewBox="0 0 ${W} ${H}"
      role="img"
      aria-label="Рейтинг до партии за выбранный период"
    >
      ${grid}
      <path
        class="line"
        d="${path}"
      />
      ${dots}${ticks}
    </svg>
  `;
}

function gestures(plot, model, change) {
  const doc = plot.ownerDocument,
    win = doc.defaultView,
    pointers = new Map();
  let gesture = null,
    suppress = 0,
    dragged = false;
  const fraction = (e) => {
    const r = plot.getBoundingClientRect();
    return clamp(
      (((e.clientX - r.left) / r.width) * W - L) / (W - L - R),
      0,
      1,
    );
  };
  const start = () => {
    const values = [...pointers.values()];
    if (values.length > 1) {
      const [a, b] = values,
        anchor = (a.f + b.f) / 2;
      gesture = {
        pinch: true,
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        span: model.end - model.start,
        time: model.start + anchor * (model.end - model.start),
      };
      dragged = true;
    } else if (values.length) {
      const a = values[0];
      gesture = {
        x: a.x,
        f: a.f,
        start: model.start,
        end: model.end,
        select: a.select,
      };
    }
  };
  function move(e) {
    if (!pointers.has(e.pointerId)) return;
    const old = pointers.get(e.pointerId);
    pointers.set(e.pointerId, {
      ...old,
      x: e.clientX,
      y: e.clientY,
      f: fraction(e),
    });
    if (!gesture) return;
    if (gesture.pinch) {
      const [a, b] = [...pointers.values()];
      if (!b) return;
      const span =
          (gesture.span * gesture.distance) /
          Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        anchor = (a.f + b.f) / 2;
      model.setWindow(
        gesture.time - anchor * span,
        gesture.time + (1 - anchor) * span,
      );
      change();
    } else {
      if (!dragged && Math.abs(e.clientX - gesture.x) < 6) return;
      dragged = true;
      plot.setPointerCapture?.(e.pointerId);
      if (gesture.select) {
        const box = plot.getBoundingClientRect(),
          a = Math.min(gesture.f, fraction(e)),
          b = Math.max(gesture.f, fraction(e)),
          overlay = plot.querySelector('.rating-selection');
        overlay.hidden = false;
        overlay.style.left = ((L + a * (W - L - R)) / W) * box.width + 'px';
        overlay.style.width = (((b - a) * (W - L - R)) / W) * box.width + 'px';
      } else {
        const delta = (fraction(e) - gesture.f) * (gesture.end - gesture.start);
        model.setWindow(gesture.start - delta, gesture.end - delta);
        change();
      }
    }
    if (e.cancelable) e.preventDefault();
  }
  function up(e) {
    if (!pointers.has(e.pointerId)) return;
    if (dragged && gesture?.select && !gesture.pinch) {
      model.select(gesture.f, fraction(e));
      change();
    }
    if (dragged) {
      suppress = Date.now() + 500;
      if (e.cancelable) e.preventDefault();
    }
    pointers.delete(e.pointerId);
    if (plot.hasPointerCapture?.(e.pointerId))
      plot.releasePointerCapture(e.pointerId);
    plot.querySelector('.rating-selection').hidden = true;
    if (pointers.size) start();
    else cleanup();
  }
  function cleanup() {
    pointers.clear();
    gesture = null;
    plot.querySelector('.rating-selection').hidden = true;
    doc.removeEventListener('pointermove', move, true);
    doc.removeEventListener('pointerup', up, true);
    doc.removeEventListener('pointercancel', cancel, true);
    win.removeEventListener('blur', cancel);
  }
  function cancel() {
    if (dragged) suppress = Date.now() + 500;
    cleanup();
  }
  plot.onpointerdown = (e) => {
    if (!model.movable || e.button !== 0) return;
    if (!pointers.size) {
      suppress = 0;
      dragged = false;
      doc.addEventListener('pointermove', move, {
        capture: true,
        passive: false,
      });
      doc.addEventListener('pointerup', up, true);
      doc.addEventListener('pointercancel', cancel, true);
      win.addEventListener('blur', cancel);
    }
    if (pointers.size >= 2) return;
    pointers.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      f: fraction(e),
      select: e.shiftKey,
    });
    start();
  };
  plot.addEventListener(
    'wheel',
    (e) => {
      if (!model.movable || pointers.size) return;
      e.preventDefault();
      model.zoom(Math.exp(clamp(e.deltaY, -200, 200) * 0.002), fraction(e));
      change();
    },
    { passive: false },
  );
  plot.addEventListener(
    'click',
    (e) => {
      if (e.detail !== 0 && Date.now() < suppress) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  plot.onkeydown = (e) => {
    if (e.key === 'Escape') {
      cancel();
      return;
    }
    if (['ArrowLeft', 'ArrowRight', '+', '=', '-', 'Home'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Home') model.reset();
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        model.pan(e.key === 'ArrowLeft' ? -0.25 : 0.25);
      else model.zoom(e.key === '-' ? 1.5 : 1 / 1.5);
      change();
    }
  };
  return cancel;
}

export function mountRatingChart(
  host,
  series,
  { timezone = 'Europe/Moscow', saved, onChange, onTable } = {},
) {
  const model = new RatingWindow(series, timezone, saved),
    doc = host.ownerDocument,
    win = doc.defaultView;
  let frame = null,
    alive = true,
    period = saved?.period ?? (saved ? 'custom' : 'all'),
    datesOpen = Boolean(saved?.datesOpen);
  host.innerHTML = /* HTML */ `
    <div
      class="stat-strip"
      data-rating-summary
    ></div>
    <div class="rating-toolbar">
      ${ratingPeriodHTML(period)}
      <div class="section-actions rating-controls">
        <button
          class="button ghost small"
          data-rating="reset"
        >
          Сброс масштаба
        </button>
        <button
          class="button secondary small"
          data-rating="in"
          aria-label="Приблизить график"
        >
          ＋
        </button>
        <button
          class="button secondary small"
          data-rating="out"
          aria-label="Отдалить график"
        >
          −
        </button>
        <button
          class="button ghost small"
          data-rating="left"
          aria-label="Предыдущий период"
        >
          ←
        </button>
        <button
          class="button ghost small"
          data-rating="right"
          aria-label="Следующий период"
        >
          →
        </button>
      </div>
    </div>
    <form
      class="rating-range"
      hidden
    >
      <label>
        График с
        <input
          type="date"
          name="from"
          aria-label="Начало периода графика"
        />
      </label>
      <label>
        по
        <input
          type="date"
          name="to"
          aria-label="Конец периода графика"
        />
      </label>
      <button class="button secondary small">Применить</button>
    </form>
    <p
      class="method rating-error"
      role="status"
    ></p>
    <div
      class="rating-viewport"
      tabindex="0"
      role="group"
      aria-label="График рейтинга: плюс и минус — масштаб, стрелки — сдвиг, Home — сброс"
    >
      <div class="rating-drawing"></div>
      <div
        class="rating-selection"
        hidden
      ></div>
    </div>
    <p class="subtle">
      Колесо или два пальца — масштаб · перетаскивание — сдвиг · Shift +
      перетаскивание — диапазон
    </p>
    <p
      class="subtle"
      data-rating-count
    ></p>
    <div data-rating-months></div>
  `;
  const $ = (s) => host.querySelector(s),
    form = $('form'),
    plot = $('.rating-viewport'),
    picker = $('.rating-period-picker'),
    summary = picker.querySelector('summary');
  function paint() {
    frame = null;
    if (!alive) return;
    const s = model.summary();
    $('[data-rating-summary]').innerHTML = /* HTML */ `
      <div>
        <strong>${number(s.last)}</strong>
        <small>Последний рейтинг до партии</small>
      </div>
      <div>
        <strong>${number(s.max)}</strong>
        <small>Максимум диапазона</small>
      </div>
      <div>
        <strong>${number(s.change)}</strong>
        <small>Изменение в диапазоне</small>
      </div>
    `;
    form.elements.from.value = model.from;
    form.elements.to.value = model.to;
    form.hidden = !datesOpen;
    const periodLabel =
      RATING_PERIODS.find(([key]) => key === period)?.[1] ?? 'Свой диапазон';
    $('[data-rating-period-label]').textContent = periodLabel;
    summary.setAttribute('aria-label', 'Период графика: ' + periodLabel);
    for (const option of host.querySelectorAll('[data-rating-period]')) {
      const checked = option.dataset.ratingPeriod === period;
      option.classList.toggle('selected', checked);
      option.setAttribute('aria-checked', String(checked));
      option.disabled = !model.points.length;
    }
    $('.rating-drawing').innerHTML = ratingSVG(model);
    $('[data-rating-count]').textContent =
      `В диапазоне ${s.games} из ${model.points.length} партий. Общие фильтры страницы задают доступную историю.`;
    const monthly = model.monthly();
    $('[data-rating-months]').innerHTML = monthly.length
      ? /* HTML */ `
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Месяц</th>
                  <th>Партий</th>
                  <th>Средний рейтинг</th>
                  <th>Изменение</th>
                </tr>
              </thead>
              <tbody>
                ${monthly
                  .map(
                    (m) => /* HTML */ `
                      <tr>
                        <td>${m.month}</td>
                        <td>${m.games}</td>
                        <td>${number(m.average)}</td>
                        <td>${number(m.change)}</td>
                      </tr>
                    `,
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
      : '';
    onTable?.($('[data-rating-months]'));
    for (const b of host.querySelectorAll('[data-rating]'))
      b.disabled =
        !model.points.length ||
        (['in', 'out', 'left', 'right'].includes(b.dataset.rating) &&
          !model.movable);
  }
  function change(nextPeriod) {
    period =
      typeof nextPeriod === 'string'
        ? nextPeriod
        : !model.empty &&
            !model.dateFilter &&
            model.start === model.domain[0] &&
            model.end === model.domain[1]
          ? 'all'
          : 'custom';
    onChange?.({ ...model.snapshot(), period, datesOpen });
    if (frame === null) frame = win.requestAnimationFrame(paint);
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      model.byDates(form.elements.from.value, form.elements.to.value);
      $('.rating-error').textContent = '';
      change();
    } catch (error) {
      $('.rating-error').textContent = error.message;
    }
  };
  host.onclick = (e) => {
    const option = e.target.closest('[data-rating-period]');
    if (option) {
      e.stopPropagation();
      const key = option.dataset.ratingPeriod;
      picker.open = false;
      datesOpen = key === 'custom';
      if (key === 'all') model.reset();
      else if (key !== 'custom') model.latest(Number(key));
      $('.rating-error').textContent = '';
      change(key);
      if (datesOpen) {
        form.hidden = false;
        form.elements.from.focus();
      } else summary.focus();
      return;
    }
    const b = e.target.closest('[data-rating]');
    if (!b) return;
    e.stopPropagation();
    const action = b.dataset.rating;
    if (action === 'reset') {
      model.reset();
      datesOpen = false;
    } else if (action === 'in' || action === 'out')
      model.zoom(action === 'in' ? 1 / 1.5 : 1.5);
    else if (action === 'left' || action === 'right')
      model.pan(action === 'left' ? -0.5 : 0.5);
    else model.latest(Number(action));
    $('.rating-error').textContent = '';
    change();
  };
  const outside = (e) => {
    if (!picker.contains(e.target)) picker.open = false;
  };
  doc.addEventListener('click', outside);
  picker.onfocusout = () =>
    queueMicrotask(() => {
      if (alive && !picker.contains(doc.activeElement)) picker.open = false;
    });
  picker.ontoggle = () =>
    summary.setAttribute('aria-expanded', String(picker.open));
  picker.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      picker.open = false;
      summary.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    picker.open = true;
    const options = [
      ...picker.querySelectorAll('[data-rating-period]:not(:disabled)'),
    ];
    if (!options.length) return;
    const index = options.indexOf(doc.activeElement);
    options[
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? options.length - 1
          : e.key === 'ArrowDown'
            ? (index + 1) % options.length
            : (index <= 0 ? options.length : index) - 1
    ].focus();
  };
  const cancel = gestures(plot, model, change);
  paint();
  return {
    model,
    dispose() {
      alive = false;
      doc.removeEventListener('click', outside);
      cancel();
      if (frame !== null) win.cancelAnimationFrame(frame);
    },
  };
}
