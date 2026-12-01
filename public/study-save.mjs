export class StudySave {
  constructor(api, storage) {
    this.api = api;
    this.storage = storage;
    this.queue = Promise.resolve();
  }
  key(profile) {
    return 'chess-study-outbox:' + profile;
  }
  pending(profile) {
    try {
      return JSON.parse(this.storage.getItem(this.key(profile)) ?? '{}');
    } catch {
      return {};
    }
  }
  remember(profile, body) {
    try {
      const pending = this.pending(profile);
      pending[body.lineId + '|' + body.color + '|' + body.practice] = body;
      this.storage.setItem(this.key(profile), JSON.stringify(pending));
    } catch {}
  }
  send(profile, body) {
    return this.api('/api/opening-progress', {
      method: 'PUT',
      body,
      profile,
      keepalive: true,
    }).then((result) => {
      try {
        const pending = this.pending(profile),
          key = body.lineId + '|' + body.color + '|' + body.practice;
        if (JSON.stringify(pending[key]) === JSON.stringify(body)) {
          delete pending[key];
          this.storage.setItem(this.key(profile), JSON.stringify(pending));
        }
      } catch {}
      return result;
    });
  }
  save(profile, body) {
    this.remember(profile, body);
    const request = this.queue
      .catch(() => {})
      .then(() => this.send(profile, body));
    this.queue = request.catch(() => {});
    return request;
  }
  async flush(profile) {
    await this.queue;
    for (const body of Object.values(this.pending(profile)))
      await this.send(profile, body);
  }
}
