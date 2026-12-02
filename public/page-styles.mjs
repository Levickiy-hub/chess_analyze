const assets = [
  'skills',
  'training',
  'tree',
  'review',
  'board',
  'settings',
  'coach',
  'study',
  'position',
  'rating',
];

const pages = {
  skills: ['skills'],
  rating: ['rating'],
  tree: ['tree', 'board'],
  game: ['review', 'board', 'study'],
  theory: ['review', 'board', 'study'],
  position: ['review', 'board', 'study', 'position'],
  training: ['training', 'review', 'board'],
  coach: ['coach'],
  recommendations: ['coach'],
  settings: ['settings'],
};

export function stylesForPage(view) {
  const dependencies = Object.hasOwn(pages, view) ? pages[view] : [];
  return assets.filter((name) => dependencies.includes(name));
}

export function createPageStyles(document) {
  const pending = new Map();
  const load = (name) => {
    if (pending.has(name)) return pending.get(name);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `/styles/${name}.css`;
    link.dataset.pageStyle = name;
    const ready = new Promise((resolve, reject) => {
      link.onload = resolve;
      link.onerror = () => {
        pending.delete(name);
        link.remove();
        reject(
          new Error(
            'Не удалось загрузить оформление раздела. Повторите попытку.',
          ),
        );
      };
    });
    pending.set(name, ready);
    // Keep the cascade independent of which sections were opened first.
    const next = [...document.querySelectorAll('link[data-page-style]')].find(
      (node) => assets.indexOf(node.dataset.pageStyle) > assets.indexOf(name),
    );
    document.head.insertBefore(link, next ?? null);
    return ready;
  };
  return (view) => Promise.all(stylesForPage(view).map(load));
}
