import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Content, GenerateContentResponse, SendMessageParameters } from '@google/genai';
import { CHAT_TOOLS, createChat, portableChatHistory } from '../services/chatSession';
import { getSelectedModel, setSelectedModel } from '../services/modelStore';
import type { CompatibleModel } from '../types';
import { observeModelActivity } from '../services/modelActivity';
import { clearModelAvailability } from '../services/modelAvailability';
import { CHAT_ATTEMPT_MS, REQUEST_BUDGET_MS } from '../services/modelRequest';

const sdk = vi.hoisted(() => ({ reply: vi.fn() }));
vi.mock('@google/genai', () => ({
  Type: { STRING: 'STRING', NUMBER: 'NUMBER', OBJECT: 'OBJECT', ARRAY: 'ARRAY' },
  GoogleGenAI: class {
    chats = { create: ({ model, history = [], config }: { model: string; history?: Content[]; config: unknown }) => {
      const recorded = structuredClone(history);
      return {
        getHistory: () => structuredClone(recorded),
        sendMessage: async (params: SendMessageParameters) => {
          const part = typeof params.message === 'string' ? [{ text: params.message }] : params.message;
          recorded.push({ role: 'user', parts: part as any });
          const response = await sdk.reply(model, params, structuredClone(recorded), config);
          if (response.candidates?.[0]?.content) recorded.push(response.candidates[0].content);
          return response;
        },
      };
    } };
  },
}));

const catalogue: CompatibleModel[] = [
  { id: 'gemini-3.8-pro', tier: 'pro', version: 3.8, displayName: 'Pro' },
  { id: 'gemini-3.8-flash', tier: 'flash', version: 3.8, displayName: 'Flash' },
  { id: 'gemini-3.1-flash-lite', tier: 'flash-lite', version: 3.1, displayName: 'Lite' },
];
const user = (text: string): Content => ({ role: 'user', parts: [{ text }] });
const model = (text: string): Content => ({ role: 'model', parts: [{ text }] });
const answer = (text = 'Here is the answer'): GenerateContentResponse => ({
  text, candidates: [{ content: model(text) }],
}) as GenerateContentResponse;
const failure = (status: number, message = 'Temporarily unavailable') => Object.assign(new Error(message), { status });
const sentModels = () => sdk.reply.mock.calls.map(([id]) => id);

beforeEach(() => {
  clearModelAvailability();
  vi.useFakeTimers();
  sdk.reply.mockReset().mockResolvedValue(answer());
  setSelectedModel(catalogue[0].id, catalogue);
});
afterEach(() => vi.useRealTimers());

describe('continuous chat failover', () => {
  it('leaves a hung SDK session after its deadline and commits only the backup answer', async () => {
    let lateReply!: (reply: GenerateContentResponse) => void;
    sdk.reply.mockImplementationOnce(() => new Promise(resolve => { lateReply = resolve; })).mockResolvedValue(answer('Backup answer'));
    const chat = createChat('fake-key', 'system', [user('budget 27500'), model('What software?')]);
    const reply = chat.sendMessage({ message: 'IDEs' });
    await vi.advanceTimersByTimeAsync(CHAT_ATTEMPT_MS + 1);
    expect((await reply).text).toBe('Backup answer');
    expect(sdk.reply.mock.calls[0][1].config.abortSignal.aborted).toBe(true);
    expect(sentModels()).toEqual(catalogue.slice(0, 2).map(model => model.id));
    lateReply(answer('Stale reply'));
    await Promise.resolve();
    expect(chat.getHistory().at(-1)).toEqual(model('Backup answer'));
  });

  it('releases the conversation within one total budget even if every SDK promise hangs', async () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ ...catalogue[1], id: `gemini-${i}-flash`, version: i }));
    setSelectedModel(many[0].id, many);
    sdk.reply.mockImplementation(() => new Promise(() => {}));
    const chat = createChat('fake-key', 'system');
    const failed = expect(chat.sendMessage({ message: 'hi' })).rejects.toMatchObject({ timedOut: true });
    await vi.advanceTimersByTimeAsync(REQUEST_BUDGET_MS + 1);
    await failed;
    expect(sdk.reply).toHaveBeenCalledTimes(3);
    expect(chat.getHistory()).toEqual([]);
  });

  it('keeps unavailable models out of a rebuilt session but isolates a newly supplied key', async () => {
    sdk.reply.mockRejectedValueOnce(failure(429)).mockResolvedValue(answer());
    await createChat('old-key', 'system').sendMessage({ message: 'first' });
    sdk.reply.mockClear();
    await createChat('old-key', 'new system').sendMessage({ message: 'continue' });
    expect(sentModels()).toEqual([catalogue[1].id]);
    sdk.reply.mockClear();
    await createChat('new-key', 'system').sendMessage({ message: 'first' });
    expect(sentModels()).toEqual([catalogue[0].id]);
  });
  it('reports automatic switches and the successful model while preserving the user selection', async () => {
    const activity = vi.fn();
    const unsubscribe = observeModelActivity(activity);
    try {
      sdk.reply.mockRejectedValueOnce(failure(429)).mockResolvedValue(answer());
      await createChat('fake-key', 'system').sendMessage({ message: 'continue' });
      expect(activity.mock.calls.map(([event]) => [event.model, event.status])).toEqual([
        [catalogue[0].id, 'trying'], [catalogue[1].id, 'trying'], [catalogue[1].id, 'ready'],
      ]);
      expect(getSelectedModel()).toBe(catalogue[0].id);
    } finally { unsubscribe(); }
  });
  it('moves Pro -> Flash -> Lite, keeping context and sending the current message once per attempt', async () => {
    sdk.reply.mockImplementation(async id => {
      if (id === catalogue[0].id) throw failure(429, 'quota exceeded');
      if (id === catalogue[1].id) throw failure(503);
      return answer();
    });
    const seed = [user('My budget is 30000 EGP'), model('What will you use it for?')];
    const chat = createChat('fake-key', 'system instruction', seed);
    await chat.sendMessage({ message: 'Development' });
    expect(sentModels()).toEqual(catalogue.map(m => m.id));
    for (const [, params, history] of sdk.reply.mock.calls) {
      expect(params.config).toMatchObject({ systemInstruction: expect.stringContaining('system instruction'), tools: CHAT_TOOLS });
      expect(history).toEqual([...seed, user('Development')]);
    }
    expect(chat.getHistory()).toEqual([...seed, user('Development'), model('Here is the answer')]);
    expect(chat.getActiveModel()).toBe(catalogue[2].id);
    expect(getSelectedModel()).toBe(catalogue[0].id);
    await chat.sendMessage({ message: 'What about battery life?' });
    expect(sentModels()).toEqual([...catalogue.map(m => m.id), catalogue[2].id]);
    expect(chat.getHistory()).toHaveLength(6);
  });

  it('applies fallback to the opening message too', async () => {
    sdk.reply.mockRejectedValueOnce(failure(404, 'Model not found')).mockResolvedValue(answer('Welcome'));
    const chat = createChat('fake-key', 'discovery');
    await chat.sendMessage({ message: 'Hello' });
    expect(chat.getHistory()).toEqual([user('Hello'), model('Welcome')]);
    expect(sentModels()).toEqual(catalogue.slice(0, 2).map(m => m.id));
  });

  it('allows a Lite selection to use Flash and Pro backups', async () => {
    setSelectedModel(catalogue[2].id, catalogue);
    sdk.reply.mockRejectedValueOnce(failure(429)).mockRejectedValueOnce(failure(503)).mockResolvedValue(answer());
    const chat = createChat('fake-key', 'system');
    await chat.sendMessage({ message: 'Hi' });
    expect(sentModels()).toEqual([catalogue[2].id, catalogue[1].id, catalogue[0].id]);
  });

  it.each([401, 403, 400])('stops on permanent status %s without spending backups', async status => {
    sdk.reply.mockRejectedValue(failure(status, status === 400 ? 'Invalid schema' : 'API key not valid'));
    const chat = createChat('fake-key', 'system', [user('hello'), model('hi')]);
    await expect(chat.sendMessage({ message: 'question' })).rejects.toHaveProperty('status', status);
    expect(sdk.reply).toHaveBeenCalledTimes(1);
    expect(chat.getHistory()).toEqual([user('hello'), model('hi')]);
  });

  it('recovers on the same model after a failed request without duplicating a turn', async () => {
    setSelectedModel(catalogue[0].id, [catalogue[0]]);
    sdk.reply.mockRejectedValueOnce(failure(503)).mockResolvedValue(answer());
    const chat = createChat('fake-key', 'system');
    await expect(chat.sendMessage({ message: 'retry me' })).rejects.toHaveProperty('status', 503);
    expect(chat.getHistory()).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_001);
    await chat.sendMessage({ message: 'retry me' });
    expect(chat.getHistory()).toEqual([user('retry me'), model('Here is the answer')]);
  });

  it('does not retry cancelled work or commit a late success', async () => {
    const controller = new AbortController();
    sdk.reply.mockImplementation(async () => { controller.abort(); return answer(); });
    const chat = createChat('fake-key', 'system');
    await expect(chat.sendMessage({ message: 'cancel', config: { abortSignal: controller.signal } }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(sdk.reply).toHaveBeenCalledTimes(1);
    expect(chat.getHistory()).toEqual([]);
  });

  it('tries a backup for empty replies and preserves a successful function call', async () => {
    const call = { name: 'findLaptopRecommendations', args: { country: 'Egypt', budget: 30000 } };
    sdk.reply.mockResolvedValueOnce({ candidates: [] }).mockResolvedValue({ functionCalls: [call], candidates: [{ content: { role: 'model', parts: [{ functionCall: call }] } }] });
    const chat = createChat('fake-key', 'system');
    const result = await chat.sendMessage({ message: 'Search' });
    expect(result.functionCalls).toEqual([call]);
    expect(chat.getHistory().at(-1)?.parts?.[0].functionCall).toEqual(call);
    expect(sdk.reply).toHaveBeenCalledTimes(2);
  });

  it('serializes overlapping sends and shares the committed successful context', async () => {
    const chat = createChat('fake-key', 'system');
    await Promise.all([chat.sendMessage({ message: 'one' }), chat.sendMessage({ message: 'two' })]);
    expect(sdk.reply.mock.calls[1][2]).toEqual([user('one'), model('Here is the answer'), user('two')]);
    expect(chat.getHistory()).toHaveLength(4);
    chat.getHistory().push(user('injected'));
    expect(chat.getHistory()).toHaveLength(4);
  });

  it('automatically reaches a working backup beyond the fifth model in the same turn', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...catalogue[1], id: `gemini-3.${i}-flash`, version: 3 + i / 100 }));
    setSelectedModel(many[0].id, many);
    sdk.reply.mockImplementation(async id => {
      if (id === many[1].id) return answer();
      throw failure(503);
    });
    const chat = createChat('fake-key', 'system');
    await chat.sendMessage({ message: 'question' });
    expect(sdk.reply.mock.calls.length).toBeGreaterThan(5);
    expect(new Set(sentModels()).size).toBe(sentModels().length);
    expect(chat.getActiveModel()).toBe(many[1].id);
    expect(chat.getHistory()).toEqual([user('question'), model('Here is the answer')]);
  });

  it('can retain the successful backup when the app rebuilds its results context', async () => {
    const chat = createChat('fake-key', 'results context', [user('previous request'), model('recommendations')], catalogue[2].id);
    await chat.sendMessage({ message: 'Compare these' });
    expect(sentModels()).toEqual([catalogue[2].id]);
  });

  it('reports failure only after every available chat model has failed once', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...catalogue[1], id: `gemini-test-${i}-flash`, version: i }));
    setSelectedModel(many[0].id, many);
    sdk.reply.mockRejectedValue(failure(429, 'Quota exceeded'));
    const chat = createChat('fake-key', 'system', [user('budget 27500'), model('What software?')]);
    await expect(chat.sendMessage({ message: 'IDEs and emulators' })).rejects.toHaveProperty('status', 429);
    expect(sentModels()).toHaveLength(many.length);
    expect(new Set(sentModels()).size).toBe(many.length);
    expect(chat.getHistory()).toEqual([user('budget 27500'), model('What software?')]);
  });
});

it('keeps portable conversation meaning while removing model-specific thoughts', () => {
  const history: Content[] = [user('need a laptop'), { role: 'model', parts: [
    { thought: true, text: 'private thought', thoughtSignature: 'secret' },
    { text: 'visible reply', thoughtSignature: 'opaque' },
  ] }];
  expect(portableChatHistory(history)).toEqual([user('need a laptop'), model('visible reply')]);
  expect(history[1].parts![0].thoughtSignature).toBe('secret');
});
