export const CHAT_ATTEMPT_MS = 20_000;
export const SEARCH_ATTEMPT_MS = 25_000;
export const REQUEST_BUDGET_MS = 60_000;

export class ModelTimeoutError extends Error {
  readonly status = 504;
  constructor() { super('The model did not respond before the deadline.'); }
}

/** Bound the entire SDK promise, including reading a response body. The SDK's
 * transport timeout alone cannot release a stalled session/response promise.
 */
export async function runModelRequest<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  parent: AbortSignal | undefined,
  timeoutMs: number,
): Promise<T> {
  parent?.throwIfAborted();
  const controller = new AbortController();
  let rejectAbort!: (reason: unknown) => void;
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  const cancel = (reason: unknown) => {
    rejectAbort(reason);
    controller.abort(reason);
  };
  const onParentAbort = () => cancel(parent!.reason ?? new DOMException('Aborted', 'AbortError'));
  parent?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => cancel(new ModelTimeoutError()), Math.max(0, timeoutMs));
  try {
    const response = await Promise.race([Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return operation(controller.signal);
    }), aborted]);
    parent?.throwIfAborted();
    return response;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onParentAbort);
  }
}
