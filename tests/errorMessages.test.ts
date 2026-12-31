import { describe, expect, it } from 'vitest';
import { apiErrorInfo, describeChatError } from '../services/errorMessages';
import { ModelFallbackError } from '../services/modelActivity';

const sdkError = (message: string, details: unknown[] = []) => Object.assign(new Error(JSON.stringify({ error: { code: 429, message, details } })), { status: 429 });

describe('quota recovery messages', () => {
  it('explains exhausted backups instead of asking for a manual switch', () => {
    const error = new ModelFallbackError(['pro', 'flash', 'lite'].map(model => ({ model, error: sdkError('Quota exceeded') })));
    expect(describeChatError(error, true, 'fallback')).toContain('لا يثبت إنك استهلكت حصة اليوم');
    expect(describeChatError(error, true, 'fallback')).not.toContain('اختار');
    expect(describeChatError(error, false, 'fallback')).toContain('usage limits for all');
  });
  it('does not label mixed failures as quota exhaustion', () => {
    const error = new ModelFallbackError([{ model: 'flash', error: sdkError('Quota exceeded') }, { model: 'lite', error: { status: 503 } }]);
    expect(describeChatError(error, false, 'fallback')).not.toContain('usage limits');
  });
  it('does not claim a generic 429 is a daily limit', () => {
    const error = sdkError('Quota exceeded');
    expect(apiErrorInfo(error).quota).toBe('limited');
    expect(describeChatError(error, false, 'fallback')).not.toMatch(/daily|invalid key/);
  });
  it('distinguishes zero allowance from a spent daily quota', () => {
    const error = sdkError('Quota exceeded, limit: 0', [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel' }]);
    expect(apiErrorInfo(error).quota).toBe('unavailable');
    expect(describeChatError(error, false, 'fallback')).toContain('no available allowance');
  });
  it('names a daily limit only when details identify it', () => {
    const error = sdkError('Quota exceeded', [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }]);
    expect(apiErrorInfo(error).quota).toBe('daily');
    expect(describeChatError(error, false, 'fallback')).toContain('daily limit');
  });
  it('reads a structured SDK error without an outer numeric status', () => {
    expect(apiErrorInfo(new Error(JSON.stringify({ error: { code: 429, message: 'Limited' } }))).status).toBe(429);
  });
  it('keeps the server retry delay and does not guess one', () => {
    expect(apiErrorInfo(sdkError('Limited', [{ retryDelay: '60758s' }])).retryAfterMs).toBe(60758000);
    expect(apiErrorInfo(sdkError('Limited')).retryAfterMs).toBeUndefined();
  });
  it('does not call a network error an invalid API key', () => {
    expect(describeChatError(new Error('Failed to fetch'), false, 'fallback')).toContain('connection');
  });
  it('handles objects and null values without throwing', () => {
    expect(describeChatError({ status: 503 }, true, 'fallback')).toContain('مؤقتًا');
    expect(describeChatError(null, false, 'fallback')).toBe('fallback');
  });
});
