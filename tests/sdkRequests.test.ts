import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Use the installed SDK here. Only the HTTP boundary is replaced, never its
// chat/history/serialization implementation, and no real key or network is used.
import { createChat } from '../services/chatSession';
import { clearRequestCaches, getLaptopRecommendations, listCompatibleModels, validateApiKey } from '../services/geminiService';
import { getModelChain, setSelectedModel } from '../services/modelStore';

type RequestRecord = { url: URL; method: string; key: string | null; body: any };
const requests: RequestRecord[] = [];
const catalogue = [
  { id: 'gemini-audit-pro', tier: 'pro' as const, version: 3, displayName: 'Pro' },
  { id: 'gemini-audit-flash', tier: 'flash' as const, version: 3, displayName: 'Flash' },
  { id: 'gemini-audit-flash-lite', tier: 'flash-lite' as const, version: 3, displayName: 'Lite' },
];
const reply = (text: string) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let respond: (request: RequestRecord) => Response | Promise<Response>;

beforeEach(() => {
  requests.length = 0;
  clearRequestCaches();
  setSelectedModel(catalogue[0].id, catalogue);
  respond = () => json(reply('answer'));
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init: RequestInit) => {
    const request = { url: new URL(String(input)), method: init.method!, key: new Headers(init.headers).get('x-goog-api-key'), body: init.body ? JSON.parse(String(init.body)) : undefined };
    requests.push(request);
    return respond(request);
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); clearRequestCaches(); });

describe('installed SDK HTTP requests', () => {
  it('sends exactly one properly serialized POST for an ordinary chat turn', async () => {
    const chat = createChat('audit-key', 'System rules', [{ role: 'user', parts: [{ text: 'Budget 27500' }] }, { role: 'model', parts: [{ text: 'What software?' }] }]);
    expect((await chat.sendMessage({ message: 'IDEs' })).text).toBe('answer');
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.url.origin).toBe('https://generativelanguage.googleapis.com');
    expect(request.url.pathname).toBe(`/v1beta/models/${catalogue[0].id}:generateContent`);
    expect(request.method).toBe('POST');
    expect(request.key).toBe('audit-key');
    expect(request.body.contents.map((content: any) => [content.role, content.parts[0].text])).toEqual([
      ['user', 'Budget 27500'], ['model', 'What software?'], ['user', 'IDEs'],
    ]);
    expect(request.body.systemInstruction.parts[0].text).toContain('System rules');
    expect(request.body.tools[0].functionDeclarations[0].name).toBe('findLaptopRecommendations');
    expect(request.body.tools[0].googleSearch).toBeUndefined();
    expect(request.body.abortSignal).toBeUndefined();
  });

  it('sends one HTTP request per fallback and only one on the successful backup next turn', async () => {
    respond = request => request.url.pathname.includes(catalogue[2].id)
      ? json(reply('Backup answer')) : json({ error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }, 429);
    const chat = createChat('audit-key', 'system');
    await chat.sendMessage({ message: 'first question' });
    expect(requests).toHaveLength(3);
    expect(requests.map(request => request.url.pathname)).toEqual(getModelChain().map(model => `/v1beta/models/${model}:generateContent`));
    expect(requests.every(request => request.body.contents.filter((content: any) => content.role === 'user' && content.parts[0].text === 'first question').length === 1)).toBe(true);
    await chat.sendMessage({ message: 'follow-up' });
    expect(requests).toHaveLength(4);
    expect(requests[3].url.pathname).toContain(catalogue[2].id);
    expect(requests[3].body.contents).toHaveLength(3);
  });

  it('uses the new key immediately and never carries old-key quota failures into it', async () => {
    respond = request => request.key === 'old-audit-key'
      ? json({ error: { code: 429, message: 'limit: 0', status: 'RESOURCE_EXHAUSTED' } }, 429) : json(reply('New key reply'));
    await expect(createChat('old-audit-key', 'system').sendMessage({ message: 'old' })).rejects.toMatchObject({ status: 429 });
    expect(requests).toHaveLength(3);
    expect((await createChat('new-audit-key', 'system').sendMessage({ message: 'new' })).text).toBe('New key reply');
    expect(requests).toHaveLength(4);
    expect(requests[3].key).toBe('new-audit-key');
    expect(requests[3].url.pathname).toContain(catalogue[0].id);
  });

  it('validates and loads the model picker with one catalogue GET and zero generation calls', async () => {
    respond = () => json({ models: catalogue.map(model => ({ name: `models/${model.id}`, displayName: model.displayName, supportedGenerationMethods: ['generateContent'] })) });
    expect((await validateApiKey('audit-key')).valid).toBe(true);
    await listCompatibleModels('audit-key');
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('GET');
    expect(requests[0].url.pathname).toBe('/v1beta/models');
  });

  it('sends grounded search and structured output in one POST and reuses matching results', async () => {
    const laptop = { modelName: 'Verified laptop', price: 25000, currency: 'EGP', retailer: 'Store', retailerUrl: 'https://store.test/laptop', justification: 'Fits the supplied requirements', specs: { cpu: 'CPU', gpu: 'GPU', ram: '16GB', storage: '512GB', display: '15.6 inch', operatingSystem: 'Windows', webcam: 'HD', keyboard: 'Numpad', ports: 'HDMI' } };
    respond = () => json(reply(JSON.stringify([laptop])));
    const args = { country: 'Egypt', budget: 27500, currency: 'EGP', primaryUse: 'Office and IDEs', specificNeeds: 'Numpad and HDMI' };
    await Promise.all([getLaptopRecommendations(args, 'audit-key', true), getLaptopRecommendations(args, 'audit-key', true)]);
    expect(requests).toHaveLength(1);
    expect(requests[0].body.tools).toEqual([{ googleSearch: {} }]);
    expect(requests[0].body.generationConfig.responseMimeType).toBe('application/json');
    expect(requests[0].body.generationConfig.responseSchema.type).toBe('ARRAY');
    await getLaptopRecommendations(args, 'audit-key', true);
    expect(requests).toHaveLength(1);
  });
});
