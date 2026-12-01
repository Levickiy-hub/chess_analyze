const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
export function reviewControlsHTML({
  branch,
  auto,
  busy,
  pending,
  terminal,
  gameId,
  profile,
  url,
  menuOpen = false,
}) {
  return /* HTML */ `
    <div
      class="review-toolbar"
      role="group"
      aria-label="Управление разбором"
    >
      <button
        class="icon-button"
        data-review="start"
        aria-label="В начало линии"
        title="В начало линии · Home"
      >
        |‹
      </button>
      <button
        class="icon-button"
        data-review="prev"
        aria-label="Предыдущий ход"
        title="Предыдущий ход · ←"
      >
        ‹
      </button>
      <button
        class="icon-button"
        data-review="next"
        aria-label="Следующий ход"
        title="Следующий ход · →"
      >
        ›
      </button>
      <button
        class="icon-button"
        data-review="end"
        aria-label="В конец линии"
        title="В конец линии · End"
      >
        ›|
      </button>
      <button
        class="button secondary small"
        data-review="error"
      >
        Следующая ошибка
      </button>
      <button
        class="icon-button"
        data-review="flip"
        aria-label="Повернуть доску"
        title="Повернуть доску"
      >
        ↻
      </button>
      <details
        class="review-menu review-popover"
        ${menuOpen ? 'open' : ''}
      >
        <summary
          class="icon-button"
          aria-label="Настройки разбора"
          title="Настройки разбора"
        >
          ⚙︎
        </summary>
        <div class="review-menu-panel">
          <button
            data-review="position"
            ${busy || terminal ? 'disabled' : ''}
          >
            Оценить позицию · 3 варианта
          </button>
          <button
            data-review="auto"
            aria-pressed="${auto}"
          >
            Авторасчёт
            <span>${auto ? 'Включён' : 'Выключен'}</span>
          </button>
          <button data-review="branch">
            ${branch ? 'Новый вариант отсюда' : 'Проверить другой ход'}
          </button>
          <button data-review="custom-position">Исследовать позицию</button>
          <div class="review-menu-divider"></div>
          <button data-review="analyze">Анализировать партию заново</button>
          ${branch ? '<button data-review="copy-variation">Скопировать PGN варианта</button>' : ''}
          <a
            href="/api/games/${encodeURIComponent(gameId)}/pgn?profile=${encodeURIComponent(profile)}"
          >
            Скачать PGN партии
          </a>
          ${
            /^https:\/\/(www\.)?chess\.com\//.test(url ?? '')
              ? /* HTML */ `
                  <a
                    href="${esc(url)}"
                    target="_blank"
                    rel="noopener"
                  >
                    Открыть на Chess.com ↗
                  </a>
                `
              : ''
          }
        </div>
      </details>
    </div>
    ${
      branch
        ? /* HTML */ `
            <div class="review-variant-controls">
              <span class="review-variant-label">Свой вариант</span>
              <button
                class="button secondary small"
                data-review="reply"
                ${busy || terminal ? 'disabled' : ''}
              >
                Ход Stockfish
              </button>
              <button
                class="button ghost small"
                data-review="return"
              >
                Вернуться к партии
              </button>
            </div>
          `
        : ''
    }${busy || pending ? '<div class="review-search-status" role="status"><span>Stockfish: расчёт позиции…</span><button class="button ghost small" data-review="stop">Остановить</button></div>' : ''}
  `;
}
export function reviewBranchesHTML(s, { expanded = false } = {}) {
  const leaves = s.tree.leaves(),
    limit = s.branchLimit ?? 30;
  if (!leaves.length) return '';
  function lineHTML(node, title) {
    const origin = s.tree.origin(node.id),
      line = s.tree.path(node.id).slice(origin.mainPly),
      cursor = line.findIndex((n) => n.id === s.tree.cursor),
      start =
        cursor < 0 ? 0 : Math.max(0, Math.min(line.length - 60, cursor - 20)),
      shown = line.slice(start, start + 60);
    return /* HTML */ `
      <div class="review-branch-line">
        <small>${esc(title)}</small>
        <div class="branch-moves">
          <button
            class="button ghost small"
            data-review-node="${origin.id}"
          >
            До варианта
          </button>
          ${shown
            .map(
              (n) => /* HTML */ `
                <button
                  class="branch-move ${n.id === s.tree.cursor ? 'active' : ''}"
                  data-review-node="${n.id}"
                >
                  ${n.fullmove}${n.color === 'w' ? '.' : '…'} ${esc(n.san)}
                </button>
              `,
            )
            .join('')}
        </div>
      </div>
    `;
  }
  let selected = s.tree.current;
  while (!selected.original && selected.children.length)
    selected = s.tree.nodes.get(
      s.tree.chosen.get(selected.id) ?? selected.children[0],
    );
  const current = s.tree.current.original
    ? ''
    : lineHTML(selected, 'Текущий вариант');
  return /* HTML */ `
    <section class="review-branches">
      ${current}
      <details
        class="review-branch-library"
        ${expanded ? 'open' : ''}
      >
        <summary>Ваши варианты · ${leaves.length}</summary>
        ${leaves
          .slice(-limit)
          .reverse()
          .map((leaf, i) =>
            lineHTML(
              leaf,
              'Ветка ' +
                (i + 1) +
                ' · после ' +
                s.tree.origin(leaf.id).mainPly +
                ' полуходов партии',
            ),
          )
          .join(
            '',
          )}${leaves.length > limit ? '<button class="button ghost small" data-review="more-branches">Показать ещё варианты</button>' : ''}
      </details>
    </section>
  `;
}
