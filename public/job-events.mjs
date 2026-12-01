export function subscribeJobEvents({
  url,
  onJobs,
  onError = () => {},
  EventSourceClass = globalThis.EventSource,
}) {
  const source = new EventSourceClass(url);
  let closed = false,
    pending = null,
    processing = false;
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
      pending = data.jobs;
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
