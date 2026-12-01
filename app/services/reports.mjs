export function createReports(store) {
  const cache = new Map();
  return {
    get(key, compute) {
      store.refresh();
      const versioned = store.revision + ':' + key;
      if (!cache.has(versioned)) {
        if (cache.size > 8) cache.clear();
        cache.set(versioned, compute());
      }
      return cache.get(versioned);
    },
    clear() {
      cache.clear();
    },
  };
}
