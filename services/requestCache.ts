/** Small, memory-only cache. Failed work is never cached; concurrent callers share it. */
export class RequestCache<T> {
  private entries = new Map<string, { expires: number; value: Promise<T>; signal?: AbortSignal }>();

  constructor(private ttlMs: number, private limit = 8) {}

  get(key: string, load: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const existing = this.entries.get(key);
    if (existing && existing.expires > Date.now() && !existing.signal?.aborted) return existing.value;
    this.entries.delete(key);

    const entry = { expires: Infinity, value: Promise.resolve().then(load), signal };
    this.entries.set(key, entry);
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
    entry.value.then(
      () => { entry.expires = Date.now() + this.ttlMs; entry.signal = undefined; },
      () => { if (this.entries.get(key) === entry) this.entries.delete(key); },
    );
    return entry.value;
  }

  clear(): void { this.entries.clear(); }
}
