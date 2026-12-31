interface Read<T> {
  controller: AbortController;
  result: Promise<T>;
  users: number;
  expires?: number;
}

// Only read operations may be shared. A cancelled view must not stop other users.
export class SharedGitReads<T> {
  private readonly entries = new Map<string, Read<T>>();
  constructor(private readonly ttl = 0, private readonly limit = 8) {}

  clear() { this.entries.clear(); }

  async get(key: string, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    let entry = this.entries.get(key);
    if (!entry || (entry.expires !== undefined && entry.expires <= Date.now())) {
      const controller = new AbortController();
      const next: Read<T> = { controller, result: load(controller.signal), users: 0 };
      this.entries.delete(key);
      this.entries.set(key, next);
      entry = next;
      next.result.then(() => {
        next.expires = Date.now() + this.ttl;
        if (!this.ttl && this.entries.get(key) === next) this.entries.delete(key);
        for (const [id, item] of this.entries) {
          if (this.entries.size <= this.limit) break;
          if (item.expires !== undefined) this.entries.delete(id);
        }
      }, () => {
        if (this.entries.get(key) === next) this.entries.delete(key);
      });
    }
    entry.users++;
    const current = entry;
    let abort: (() => void) | undefined;
    try {
      if (!signal) return await current.result;
      return await new Promise<T>((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        current.result.then(resolve, reject);
      });
    } finally {
      if (abort) signal?.removeEventListener('abort', abort);
      if (--current.users === 0 && current.expires === undefined) {
        if (this.entries.get(key) === current) this.entries.delete(key);
        current.controller.abort();
      }
    }
  }
}
