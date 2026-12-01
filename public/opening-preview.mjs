import { openingMoveLabel } from './opening-tree.mjs';

export function openingPreviewPosition(root, path, Chess) {
  const keys = Array.isArray(path)
      ? path
      : String(path).split(' ').filter(Boolean),
    board = new Chess();
  let node = root,
    last = null;
  try {
    for (const uci of keys) {
      node = node?.children?.[uci];
      if (!node || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
      last = board.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      });
    }
    return {
      fen: board.fen(),
      last: last ? [last.from, last.to] : null,
      uci: keys.at(-1),
      label: openingMoveLabel(node.san, keys.length),
    };
  } catch {
    return null;
  }
}

export function previewPlacement(anchor, width, height, viewport) {
  const gap = 12,
    left =
      anchor.right + gap + width <= viewport.width - gap
        ? anchor.right + gap
        : anchor.left - gap - width;
  return {
    left: Math.max(gap, Math.min(left, viewport.width - width - gap)),
    top: Math.max(
      gap,
      Math.min(
        anchor.top + (anchor.height - height) / 2,
        viewport.height - height - gap,
      ),
    ),
  };
}

export function mountOpeningTreePreview(
  host,
  { tree, path = [], Chess, drawBoard, orientation = 'w' },
) {
  const doc = host.ownerDocument,
    win = doc.defaultView,
    tooltip = doc.createElement('div');
  tooltip.className = 'opening-preview';
  tooltip.id = 'opening-position-preview';
  tooltip.role = 'tooltip';
  tooltip.hidden = true;
  tooltip.innerHTML =
    '<div class="opening-preview-title"></div><div class="mini-board opening-preview-board"></div>';
  doc.body.append(tooltip);
  let current = null,
    timer = null,
    previousDescription = null;
  function hide() {
    win.clearTimeout(timer);
    timer = null;
    tooltip.hidden = true;
    if (current) {
      if (previousDescription === null)
        current.removeAttribute('aria-describedby');
      else current.setAttribute('aria-describedby', previousDescription);
    }
    current = null;
    previousDescription = null;
  }
  function button(target) {
    return target?.closest?.(
      '.opening-node[data-tree-path],.opening-breadcrumbs [data-tree-path],[data-tree]',
    );
  }
  function show(target) {
    if (current === target) return;
    hide();
    const keys =
        target.dataset.treePath !== undefined
          ? target.dataset.treePath
          : [...path, target.dataset.tree],
      position = openingPreviewPosition(tree, keys, Chess);
    if (!position) return;
    current = target;
    previousDescription = current.getAttribute('aria-describedby');
    timer = win.setTimeout(() => {
      if (!current?.isConnected) {
        hide();
        return;
      }
      tooltip.style.width =
        Math.max(
          100,
          Math.min(240, win.innerWidth - 24, win.innerHeight - 64),
        ) + 'px';
      tooltip.querySelector('.opening-preview-title').textContent =
        position.label;
      drawBoard(tooltip.querySelector('.opening-preview-board'), position.fen, {
        orientation,
        interactive: false,
        last: position.last,
        best: position.uci,
      });
      current.setAttribute(
        'aria-describedby',
        [previousDescription, tooltip.id].filter(Boolean).join(' '),
      );
      tooltip.hidden = false;
      const rect = tooltip.getBoundingClientRect(),
        at = previewPlacement(
          current.getBoundingClientRect(),
          rect.width,
          rect.height,
          {
            width: win.innerWidth,
            height: win.innerHeight,
          },
        );
      tooltip.style.left = at.left + 'px';
      tooltip.style.top = at.top + 'px';
    }, 120);
  }
  function over(event) {
    if (event.pointerType === 'touch') return;
    const target = button(event.target);
    if (target && host.contains(target)) show(target);
  }
  function out(event) {
    const target = button(event.target);
    if (
      target &&
      target === current &&
      !target.contains(event.relatedTarget) &&
      doc.activeElement !== target
    )
      hide();
  }
  function focus(event) {
    const target = button(event.target);
    if (target && host.contains(target)) show(target);
  }
  function blur(event) {
    if (button(event.target) === current) hide();
  }
  function key(event) {
    if (event.key === 'Escape') hide();
  }
  host.addEventListener('pointerover', over);
  host.addEventListener('pointerout', out);
  host.addEventListener('focusin', focus);
  host.addEventListener('focusout', blur);
  host.addEventListener('click', hide);
  win.addEventListener('scroll', hide, true);
  win.addEventListener('resize', hide);
  doc.addEventListener('keydown', key);
  return {
    dispose() {
      hide();
      tooltip.remove();
      host.removeEventListener('pointerover', over);
      host.removeEventListener('pointerout', out);
      host.removeEventListener('focusin', focus);
      host.removeEventListener('focusout', blur);
      host.removeEventListener('click', hide);
      win.removeEventListener('scroll', hide, true);
      win.removeEventListener('resize', hide);
      doc.removeEventListener('keydown', key);
    },
  };
}
