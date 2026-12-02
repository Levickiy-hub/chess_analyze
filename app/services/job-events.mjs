export function createJobEvents(
  store,
  { heartbeatMs = 20000, throttleMs = 500 } = {},
) {
  const channels = new Map();
  let closed = false,
    sequence = 0;
  function channel(profile) {
    if (!channels.has(profile))
      channels.set(profile, {
        clients: new Set(),
        timer: null,
        pending: new Map(),
      });
    return channels.get(profile);
  }
  function send(client, jobs, snapshot = false) {
    if (client.res.destroyed || client.res.writableEnded) {
      client.cleanup();
      return;
    }
    if (client.blocked) {
      client.dirty = true;
      return;
    }
    try {
      const frame = `id: ${++sequence}\nevent: jobs\ndata: ${JSON.stringify({ jobs, snapshot })}\n\n`;
      client.blocked = !client.res.write(frame);
    } catch {
      client.cleanup();
      client.res.destroy();
    }
  }
  function broadcast(profile) {
    const group = channels.get(profile);
    if (!group?.clients.size) return;
    clearTimeout(group.timer);
    group.timer = null;
    const jobs = [...group.pending.values()];
    group.pending.clear();
    if (!jobs.length) return;
    for (const client of group.clients) send(client, jobs);
  }
  const unsubscribe = store.subscribeJobs(
    ({ job, profile, status, previousStatus }) => {
      if (closed) return;
      const group = channels.get(profile);
      if (!group?.clients.size) return;
      group.pending.set(job.id, job);
      if (status !== previousStatus) {
        broadcast(profile);
        return;
      }
      if (!group.timer) {
        group.timer = setTimeout(() => broadcast(profile), throttleMs);
        group.timer.unref?.();
      }
    },
  );
  return {
    subscribe(profile, res) {
      if (closed) {
        res.writeHead(503);
        res.end();
        return;
      }
      const group = channel(profile),
        client = { res, blocked: false, dirty: false };
      let heartbeat,
        disposed = false;
      client.cleanup = () => {
        if (disposed) return;
        disposed = true;
        clearInterval(heartbeat);
        group.clients.delete(client);
        res.removeListener('close', client.cleanup);
        res.removeListener('error', client.cleanup);
        res.removeListener('drain', drain);
        if (!group.clients.size) {
          clearTimeout(group.timer);
          channels.delete(profile);
        }
      };
      const drain = () => {
        client.blocked = false;
        if (client.dirty) {
          client.dirty = false;
          // A slow connection may have missed several patches. Reset its state.
          send(client, store.jobs(profile), true);
        }
      };
      res.once('close', client.cleanup);
      res.once('error', client.cleanup);
      res.on('drain', drain);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
      res.write('retry: 3000\n\n');
      group.clients.add(client);
      send(client, store.jobs(profile), true);
      if (disposed) return;
      heartbeat = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          client.cleanup();
          return;
        }
        if (!client.blocked) {
          try {
            client.blocked = !res.write(': keep-alive\n\n');
          } catch {
            client.cleanup();
            res.destroy();
          }
        }
      }, heartbeatMs);
      heartbeat.unref?.();
    },
    close() {
      if (closed) return;
      closed = true;
      unsubscribe();
      for (const group of [...channels.values()])
        for (const client of [...group.clients]) {
          client.cleanup();
          client.res.end();
        }
      channels.clear();
    },
  };
}
