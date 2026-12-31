export interface ModelActivity {
  model: string;
  index: number;
  total: number;
  status: 'trying' | 'ready';
  operation: 'chat' | 'search' | 'extract';
}

const listeners = new Set<(activity: ModelActivity) => void>();

export function observeModelActivity(listener: (activity: ModelActivity) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function reportModelActivity(activity: ModelActivity): void {
  for (const listener of listeners) listener(activity);
  if (activity.status === 'trying') console.info(`[Model fallback] ${activity.operation}: ${activity.model} (${activity.index}/${activity.total})`);
}

/** Preserve every failure; the final model's quota does not describe the chain. */
export class ModelFallbackError extends Error {
  readonly name = 'ModelFallbackError';
  readonly status?: number;
  constructor(readonly failures: { model: string; error: unknown }[], readonly timedOut = false) {
    const last = failures.at(-1)?.error;
    super(`All available models failed. ${last instanceof Error ? last.message : ''}`, { cause: last });
    this.status = last && typeof last === 'object' && 'status' in last && typeof last.status === 'number' ? last.status : undefined;
  }
}
