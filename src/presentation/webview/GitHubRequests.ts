import { setTimeout as wait } from 'node:timers/promises';
type Entry = { body: ArrayBuffer; status: number; headers: Headers; time: number };
type Flight = { controller: AbortController; users: number; promise: Promise<Entry> };
export type RequestFn = (url: string, init: RequestInit) => Promise<Response>;

// One pool per authenticated session. Never store authorization headers or log URLs.
export class GitHubRequests {
  private active = 0;
  private queue: Array<() => void> = [];
  private flights = new Map<string, Flight>();
  private cache = new Map<string, Entry>();
  private bytes = 0;
  private epoch = 0;
  private metrics = { network: 0, hits: 0, joined: 0, validated: 0, peak: 0 };
  private lastReport = Date.now();

  constructor(private log: (line: string) => void, private transport: RequestFn = fetch) {}

  clear() {
    this.invalidate();
    for (const job of this.flights.values()) job.controller.abort();
    this.flights.clear();
  }

  invalidate() {
    this.epoch++;
    this.cache.clear();
    this.bytes = 0;
  }

  private async run<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    if (this.active >= 4) {
      await new Promise<void>((resolve, reject) => {
        const start = () => {
          signal.removeEventListener('abort', cancel);
          resolve();
        };
        const cancel = () => {
          this.queue = this.queue.filter(item => item !== start);
          reject(signal.reason);
        };
        this.queue.push(start);
        signal.addEventListener('abort', cancel, { once: true });
      });
    } else this.active++;
    try {
      signal.throwIfAborted();
      this.metrics.network++;
      this.metrics.peak = Math.max(this.metrics.peak, this.active);
      return await work();
    } finally {
      const next = this.queue.shift();
      if (next) next(); else this.active--;
      if (Date.now() - this.lastReport >= 60000) {
        const m = this.metrics;
        this.log(`[performance] GitHub: ${m.network} requests, ${m.hits} cache hits, ${m.joined} shared, ${m.validated} unchanged, peak ${m.peak} concurrent`);
        this.metrics = { network: 0, hits: 0, joined: 0, validated: 0, peak: 0 };
        this.lastReport = Date.now();
      }
    }
  }

  // Retry only idempotent reads. Never bypass rate limits.
  private async read(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
    const send = () => this.transport(url, { ...init, signal });
    try {
      const response = await send();
      if (![502, 503, 504].includes(response.status) || response.headers.has('retry-after')
        || response.headers.get('x-ratelimit-remaining') === '0') return response;
      await response.body?.cancel();
    } catch (error) {
      if (!(error instanceof TypeError) || signal.aborted) throw error;
    }
    await wait(500, undefined, { signal });
    return send();
  }

  readonly stream: RequestFn = (url, init) => this.run(init.signal ?? AbortSignal.timeout(30000), () => this.transport(url, init));

  readonly request = async (url: string, init: RequestInit, ttl = 0, version = ''): Promise<Response> => {
    const signal = init.signal ?? AbortSignal.timeout(30000);
    signal.throwIfAborted();
    const method = init.method ?? 'GET';
    const query = method === 'POST' && url.endsWith('/graphql') && typeof init.body === 'string'
      && /^\s*query\b/.test(JSON.parse(init.body).query);
    if (method !== 'GET' && !query) {
      return this.run(signal, async () => {
        const response = await this.transport(url, init);
        if (response.ok) this.invalidate();
        return response;
      });
    }
    const headers = new Headers(init.headers);
    const epoch = this.epoch;
    const key = JSON.stringify([epoch, version, url, headers.get('accept'), query ? init.body : '']);
    const cached = this.cache.get(key);
    const copy = (value: Entry) => new Response(value.status === 204 ? null : value.body, value);
    if (cached && Date.now() - cached.time < ttl) {
      this.metrics.hits++;
      return copy(cached);
    }

    let job = this.flights.get(key);
    if (!job || job.controller.signal.aborted) {
      const controller = new AbortController();
      const shared = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
      const promise = this.run(shared, async () => {
        const etag = cached?.headers.get('etag');
        if (etag) headers.set('If-None-Match', etag);
        const response = await this.read(url, { ...init, headers }, shared);
        shared.throwIfAborted();
        if (cached && response.status === 304) {
          this.metrics.validated++;
          cached.time = Date.now();
          return cached;
        }
        const body = await response.arrayBuffer();
        const entry = { body, headers: response.headers, status: response.status, time: Date.now() };
        if (epoch === this.epoch && !query) {
          if (this.cache.delete(key) && cached) this.bytes -= cached.body.byteLength;
          if (response.ok && (ttl || response.headers.has('etag')) && body.byteLength <= 2_000_000
              && !response.headers.get('cache-control')?.includes('no-store')) {
            this.cache.set(key, entry);
            this.bytes += body.byteLength;
            while (this.cache.size > 128 || this.bytes > 12_000_000) {
              const first = this.cache.keys().next().value!;
              this.bytes -= this.cache.get(first)!.body.byteLength;
              this.cache.delete(first);
            }
          }
        }
        return entry;
      }).finally(() => {
        if (this.flights.get(key)?.controller === controller) this.flights.delete(key);
      });
      job = { controller, users: 0, promise };
      this.flights.set(key, job);
    } else this.metrics.joined++;
    const current = job;
    current.users++;
    return new Promise<Response>((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      current.promise.then(entry => {
        if (!signal.aborted) resolve(copy(entry));
      }).catch(reject);
      current.promise.finally(() => signal.removeEventListener('abort', cancel)).catch(() => {});
    }).finally(() => {
      if (--current.users === 0 && this.flights.get(key) === current) current.controller.abort();
    });
  };
}
