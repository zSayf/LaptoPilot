import { apiErrorInfo } from './errorMessages';

export type ModelOperation = 'chat' | 'search' | 'extract';
const failures = new Map<string, { until: number; error: unknown }>();
const cacheKey = (key: string, operation: ModelOperation, model: string) => JSON.stringify([key, operation, model]);

export function recentModelFailure(key: string, operation: ModelOperation, model: string): unknown {
  const id = cacheKey(key, operation, model);
  const entry = failures.get(id);
  if (entry && entry.until > Date.now()) return entry.error;
  failures.delete(id);
}

/** Scope health by key AND operation: a search quota must not block ordinary chat. */
export function rememberModelFailure(key: string, operation: ModelOperation, model: string, error: unknown): void {
  const info = apiErrorInfo(error);
  const ttl = info.status === 404 ? 30 * 60_000
    : info.quota === 'unavailable' || info.quota === 'daily' ? 5 * 60_000
    : info.status === 429 ? Math.min(5 * 60_000, Math.max(60_000, info.retryAfterMs ?? 0)) : 15_000;
  const id = cacheKey(key, operation, model);
  failures.delete(id);
  failures.set(id, { until: Date.now() + ttl, error });
  while (failures.size > 128) failures.delete(failures.keys().next().value!);
}

export function clearModelAvailability(): void { failures.clear(); }
