import { afterEach, expect, it, vi } from 'vitest';
import { RequestCache } from '../services/requestCache';

afterEach(() => vi.useRealTimers());

it('shares pending work and starts TTL after it completes', async () => {
  vi.useFakeTimers();
  const cache = new RequestCache<number>(1000);
  let resolve!: (value: number) => void;
  const load = vi.fn(() => new Promise<number>(done => { resolve = done; }));
  const first = cache.get('search', load);
  expect(cache.get('search', load)).toBe(first);
  await vi.advanceTimersByTimeAsync(5000);
  expect(load).toHaveBeenCalledTimes(1);
  resolve(7);
  await expect(first).resolves.toBe(7);
  await vi.advanceTimersByTimeAsync(999);
  expect(cache.get('search', load)).toBe(first);
  await vi.advanceTimersByTimeAsync(2);
  expect(cache.get('search', async () => 8)).not.toBe(first);
});

it('never caches failures or confuses different keys', async () => {
  const cache = new RequestCache<number>(1000);
  await expect(cache.get('a', async () => { throw new Error('offline'); })).rejects.toThrow('offline');
  await expect(cache.get('a', async () => 1)).resolves.toBe(1);
  await expect(cache.get('b', async () => 2)).resolves.toBe(2);
});

it('bounds memory and clears entries explicitly', async () => {
  const cache = new RequestCache<number>(1000, 1);
  await cache.get('a', async () => 1);
  await cache.get('b', async () => 2);
  await expect(cache.get('a', async () => 3)).resolves.toBe(3);
  cache.clear();
  await expect(cache.get('a', async () => 4)).resolves.toBe(4);
});

it('does not reuse an aborted pending request or let its late failure evict new work', async () => {
  const cache = new RequestCache<number>(1000);
  const controller = new AbortController();
  let reject!: (error: Error) => void;
  const old = cache.get('a', () => new Promise<number>((_, fail) => { reject = fail; }), controller.signal);
  await Promise.resolve();
  controller.abort();
  await expect(cache.get('a', async () => 2)).resolves.toBe(2);
  reject(new Error('aborted'));
  await expect(old).rejects.toThrow('aborted');
  await expect(cache.get('a', async () => 3)).resolves.toBe(2);
});
