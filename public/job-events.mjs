export function subscribeJobEvents({
  url,
  onJobs,
  onError = () => {},
  EventSourceClass = globalThis.EventSource,
}) {
  const source = new EventSourceClass(url);
  let closed = false,
    pending = null,
    processing = false,
    current = null;
  async function drain() {
    if (processing) return;
    processing = true;
    try {
      while (!closed && pending) {
        const jobs = pending;
        pending = null;
        try {
          await onJobs(jobs);
        } catch (error) {
          if (!closed) onError(error);
        }
      }
    } finally {
      processing = false;
    }
  }
  const message = (event) => {
    if (closed) return;
    try {
      const data = JSON.parse(event.data);
      if (!Array.isArray(data.jobs))
        throw new Error('Некорректное состояние очереди.');
      if (data.snapshot !== false) current = data.jobs;
      else {
        if (!current || data.jobs.some((job) => typeof job?.id !== 'string'))
          throw new Error('Некорректное обновление очереди.');
        const merged = new Map(current.map((job) => [job.id, job]));
        for (const job of data.jobs) merged.set(job.id, job);
        current = [...merged.values()]
          .sort(
            (a, b) =>
              String(b.created_at ?? '').localeCompare(
                String(a.created_at ?? ''),
              ) || b.id.localeCompare(a.id),
          )
          .filter(
            (job, index) =>
              index < 50 || ['running', 'queued'].includes(job.status),
          );
      }
      // Merge every patch before coalescing UI work so changes to other jobs survive.
      pending = current;
      void drain();
    } catch (error) {
      onError(error);
    }
  };
  const error = (event) => {
    if (!closed) onError(event);
  };
  source.addEventListener('jobs', message);
  source.addEventListener('error', error);
  return {
    close() {
      closed = true;
      pending = null;
      source.removeEventListener('jobs', message);
      source.removeEventListener('error', error);
      source.close();
    },
  };
}
