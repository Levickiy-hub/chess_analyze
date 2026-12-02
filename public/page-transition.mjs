export function createPageTransition({
  content,
  indicator,
  delay = 180,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let generation = 0,
    timer = null,
    pending = false;
  return {
    get pending() {
      return pending;
    },
    begin() {
      const current = ++generation;
      clearTimer(timer);
      pending = true;
      content.setAttribute('aria-busy', 'true');
      content.inert = true;
      if (indicator.hidden)
        timer = setTimer(() => {
          if (current === generation && pending) indicator.hidden = false;
        }, delay);
      return () => {
        if (current !== generation) return;
        clearTimer(timer);
        timer = null;
        pending = false;
        indicator.hidden = true;
        content.inert = false;
        content.setAttribute('aria-busy', 'false');
      };
    },
  };
}

const previousMarkup = new WeakMap();
export function replaceHTMLIfChanged(element, html) {
  const previous = previousMarkup.get(element);
  if (
    previous &&
    previous.html === html &&
    previous.serialized === element.innerHTML
  )
    return false;
  element.innerHTML = html;
  previousMarkup.set(element, { html, serialized: element.innerHTML });
  return true;
}
