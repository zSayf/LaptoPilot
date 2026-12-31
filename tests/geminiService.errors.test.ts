import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRequestCaches, isQuotaExhausted, listCompatibleModels, validateApiKey } from '../services/geminiService';

const sdk = vi.hoisted(() => ({ list: vi.fn(), generateContent: vi.fn() }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class { models = sdk; },
  Type: { STRING: 'STRING', NUMBER: 'NUMBER', OBJECT: 'OBJECT', ARRAY: 'ARRAY' },
}));
const error = (status: number | undefined, message: string) => Object.assign(new Error(message), { status });
const modelList = () => (async function* () {
  yield { name: 'models/gemini-3.8-flash', supportedActions: ['generateContent'] };
})();

beforeEach(() => {
  clearRequestCaches();
  sdk.list.mockReset();
  sdk.generateContent.mockReset();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

async function check() {
  const pending = validateApiKey('fake-key');
  await vi.runAllTimersAsync();
  return pending;
}

describe('catalogue-based key validation', () => {
  it('validates and populates the picker with one catalogue request and no generation', async () => {
    sdk.list.mockImplementation(modelList);
    expect(await check()).toEqual({ valid: true, transient: false });
    expect(await listCompatibleModels('fake-key')).toHaveLength(1);
    expect(sdk.list).toHaveBeenCalledTimes(1);
    expect(sdk.generateContent).not.toHaveBeenCalled();
  });

  it.each([401, 403])('stops after one request on auth status %s', async status => {
    sdk.list.mockRejectedValue(error(status, 'Unauthorized'));
    expect(await check()).toMatchObject({ valid: false, transient: false, reason: 'auth' });
    expect(sdk.list).toHaveBeenCalledTimes(1);
  });

  it('recognizes an invalid API key returned as 400', async () => {
    sdk.list.mockRejectedValue(error(400, 'API key not valid'));
    expect(await check()).toMatchObject({ reason: 'auth' });
    expect(sdk.list).toHaveBeenCalledTimes(1);
  });

  it.each([408, 429, 500, 502, 503, 504, undefined])('retries transient catalogue status %s at most twice', async status => {
    sdk.list.mockRejectedValue(error(status, 'Temporarily unavailable'));
    expect(await check()).toMatchObject({ valid: false, transient: true, reason: 'transient' });
    expect(sdk.list).toHaveBeenCalledTimes(3);
  });

  it('does not retry exhausted quota', async () => {
    sdk.list.mockRejectedValue(error(429, 'You exceeded your current quota'));
    expect(await check()).toMatchObject({ reason: 'transient' });
    expect(sdk.list).toHaveBeenCalledTimes(1);
  });

  it('does not blame credentials for an empty compatible catalogue', async () => {
    sdk.list.mockResolvedValue((async function* () {})());
    expect(await check()).toMatchObject({ valid: false, reason: 'model', transient: false });
  });

  it.each([400, 404])('does not retry a permanent non-auth status %s', async status => {
    sdk.list.mockRejectedValue(error(status, 'Unsupported request'));
    expect(await check()).toMatchObject({ reason: 'model', transient: false });
    expect(sdk.list).toHaveBeenCalledTimes(1);
  });

  it('can recover after a temporary error without caching the error', async () => {
    sdk.list.mockRejectedValueOnce(error(503, 'Busy')).mockImplementation(modelList);
    expect(await check()).toMatchObject({ valid: true });
    expect(sdk.list).toHaveBeenCalledTimes(2);
  });
});

describe('quota classification', () => {
  it.each(['You exceeded your current quota', 'RESOURCE_EXHAUSTED: quota exceeded', 'Quota Exceeded'])('recognizes %s', message => {
    expect(isQuotaExhausted(error(429, message))).toBe(true);
  });
  it('does not flag an ordinary rate limit or missing error', () => {
    expect(isQuotaExhausted(error(429, 'Rate limit exceeded, retry shortly'))).toBe(false);
    expect(isQuotaExhausted(error(403, 'quota exceeded'))).toBe(false);
    expect(isQuotaExhausted(undefined)).toBe(false);
    expect(isQuotaExhausted(null)).toBe(false);
  });
});
