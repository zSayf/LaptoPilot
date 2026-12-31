import { clearRequestCaches } from '../services/geminiService';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecommendationArgs } from '../types';
import { getLaptopRecommendations } from '../services/geminiService';
import { getModelChain, setSelectedModel, GEMINI_MODELS } from '../services/modelStore';
import { REQUEST_BUDGET_MS, SEARCH_ATTEMPT_MS } from '../services/modelRequest';

/**
 * getLaptopRecommendations tries one combined request (Google Search grounding
 * + JSON schema) and only falls back to the two-step search -> extraction route
 * when it must. These tests pin which route runs and what it costs, since every
 * request counts against the free tier's 250/day.
 */

const NOT_A_REAL_KEY = 'test-key-never-sent-anywhere';

type Req = { config?: { tools?: unknown; responseMimeType?: string } };

const sdk = vi.hoisted(() => ({
    generateContent: (_req: unknown): Promise<unknown> =>
        Promise.reject(new Error('UNCONFIGURED')),
}));

vi.mock('@google/genai', () => {
    class GoogleGenAI {
        models = { generateContent: (req: unknown) => sdk.generateContent(req) };
    }
    return {
        GoogleGenAI,
        FunctionDeclaration: class FunctionDeclaration {},
        Type: { STRING: 'STRING', NUMBER: 'NUMBER', INTEGER: 'INTEGER', BOOLEAN: 'BOOLEAN', OBJECT: 'OBJECT', ARRAY: 'ARRAY' },
    };
});

const args: RecommendationArgs = {
    country: 'United States',
    budget: 1500,
    currency: 'USD',
    primaryUse: 'gaming',
    specificNeeds: '16GB RAM',
};

const laptop = (modelName: string) => ({
    modelName,
    price: 1400,
    currency: 'USD',
    retailer: 'Contoso',
    retailerUrl: `https://contoso.test/${modelName}`,
    justification: 'fits',
    bestFeature: 'Fast GPU.',
    specs: {
        cpu: 'Intel Core i7-13700H', gpu: 'RTX 4060', ram: '16GB', storage: '1TB SSD',
        display: '16 inch QHD', operatingSystem: 'Windows 11', webcam: '1080p',
        keyboard: 'backlit', ports: 'USB-C',
    },
});

const LAPTOPS_JSON = JSON.stringify([laptop('a'), laptop('b')]);
const GROUNDING = {
    groundingMetadata: { groundingChunks: [{ web: { uri: 'https://contoso.test', title: 'Contoso' } }] },
};

function httpError(status: number, message: string): Error {
    return Object.assign(new Error(message), { status });
}

/** Classify each request and record it, answering via `respond`. */
function stub(respond: (kind: 'combined' | 'search' | 'extract') => unknown): string[] {
    const calls: string[] = [];
    sdk.generateContent = async (req: unknown) => {
        const { tools, responseMimeType } = (req as Req).config ?? {};
        const kind = tools && responseMimeType ? 'combined' : tools ? 'search' : 'extract';
        calls.push(kind);
        const answer = respond(kind);
        if (answer instanceof Error) throw answer;
        return answer;
    };
    return calls;
}

beforeEach(() => {
    clearRequestCaches();
    sdk.generateContent = () => Promise.reject(new Error('UNCONFIGURED'));
});
afterEach(() => { vi.useRealTimers(); setSelectedModel(GEMINI_MODELS.primary); });

describe('request reduction and recovery', () => {
    it('aborts a stalled search and continues automatically on another model', async () => {
        vi.useFakeTimers();
        const signals: AbortSignal[] = [];
        sdk.generateContent = async (request: any) => {
            signals.push(request.config.abortSignal);
            if (signals.length === 1) return new Promise(() => {});
            return { text: LAPTOPS_JSON, candidates: [GROUNDING] };
        };
        const result = getLaptopRecommendations(args, NOT_A_REAL_KEY);
        await vi.advanceTimersByTimeAsync(SEARCH_ATTEMPT_MS + 1700);
        expect((await result).laptops).toHaveLength(2);
        expect(signals).toHaveLength(2);
        expect(signals[0].aborted).toBe(true);
    });

    it('bounds the complete search pipeline instead of resetting the deadline per fallback', async () => {
        vi.useFakeTimers();
        let calls = 0;
        sdk.generateContent = async () => { calls++; return new Promise(() => {}); };
        const failed = expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toMatchObject({ timedOut: true });
        await vi.advanceTimersByTimeAsync(REQUEST_BUDGET_MS + 1);
        await failed;
        expect(calls).toBe(3);
    });

    it('does not replay recent quota failures on retry and does not carry them to a new key', async () => {
        vi.useFakeTimers();
        const calls = stub(() => httpError(429, 'Quota exceeded'));
        const failed = expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toHaveProperty('status', 429);
        await vi.runAllTimersAsync();
        await failed;
        const initialCalls = calls.length;
        await expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toHaveProperty('status', 429);
        expect(calls).toHaveLength(initialCalls);
        const nextCalls = stub(() => ({ text: LAPTOPS_JSON, candidates: [GROUNDING] }));
        await getLaptopRecommendations(args, 'new-key');
        expect(nextCalls).toHaveLength(1);
    });

    it('starts search with the chat backup that just succeeded', async () => {
        const used: string[] = [];
        sdk.generateContent = async (req: any) => {
            used.push(req.model);
            return { text: LAPTOPS_JSON, candidates: [GROUNDING] };
        };
        const backup = getModelChain()[1];
        await getLaptopRecommendations(args, NOT_A_REAL_KEY, false, undefined, backup);
        expect(used).toEqual([backup]);
    });

    it('keeps the model rejecting combined output for prose and extraction without replaying failed models', async () => {
        vi.useFakeTimers();
        const chain = getModelChain();
        const used: [string, string][] = [];
        sdk.generateContent = async (req: any) => {
            const kind = req.config.tools ? req.config.responseMimeType ? 'combined' : 'search' : 'extract';
            used.push([req.model, kind]);
            if (req.model === chain[0]) throw httpError(429, 'Quota exceeded');
            if (kind === 'combined') throw httpError(400, 'Tool use with a response mime type is unsupported');
            return { text: kind === 'search' ? 'grounded notes' : LAPTOPS_JSON, candidates: [GROUNDING] };
        };
        const pending = getLaptopRecommendations(args, NOT_A_REAL_KEY);
        await vi.runAllTimersAsync();
        await pending;
        expect(used).toEqual([
            [chain[0], 'combined'], [chain[1], 'combined'], [chain[1], 'search'], [chain[1], 'extract'],
        ]);
    });

    it('coalesces duplicate searches and returns independent copies', async () => {
        const calls = stub(() => ({ text: LAPTOPS_JSON, candidates: [GROUNDING] }));
        const [first, second] = await Promise.all([
            getLaptopRecommendations(args, NOT_A_REAL_KEY),
            getLaptopRecommendations(args, NOT_A_REAL_KEY),
        ]);
        first.laptops[0].specs.cpu = 'changed';
        expect(second.laptops[0].specs.cpu).toBe('Intel Core i7-13700H');
        expect(calls).toEqual(['combined']);
        await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        expect(calls).toHaveLength(1);
    });

    it('expires price results after three minutes and separates keys, languages and criteria', async () => {
        vi.useFakeTimers();
        const calls = stub(() => ({ text: LAPTOPS_JSON }));
        await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        await getLaptopRecommendations(args, 'another-key');
        await getLaptopRecommendations(args, NOT_A_REAL_KEY, true);
        await getLaptopRecommendations({ ...args, budget: 2000 }, NOT_A_REAL_KEY);
        expect(calls).toHaveLength(4);
        await vi.advanceTimersByTimeAsync(180_001);
        await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        expect(calls).toHaveLength(5);
    });

    it('remembers incompatible combined output and avoids the rejected call on the next search', async () => {
        const calls = stub(kind => kind === 'combined'
            ? httpError(400, 'Tool use with a response mime type is unsupported')
            : kind === 'search' ? { text: 'grounded notes', candidates: [GROUNDING] }
            : { text: LAPTOPS_JSON });
        await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        await getLaptopRecommendations({ ...args, budget: 2000 }, NOT_A_REAL_KEY);
        expect(calls).toEqual(['combined', 'search', 'extract', 'search', 'extract']);
    });

    it('does not retry authentication on other models or cache the failed search', async () => {
        const calls = stub(() => httpError(401, 'API key not valid'));
        await expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toThrow('API key');
        await expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toThrow('API key');
        expect(calls).toEqual(['combined', 'combined']);
    });

    it('does not turn an unrelated bad request into another web search', async () => {
        const calls = stub(() => httpError(400, 'Invalid schema: unknown field'));
        await expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toThrow('Invalid schema');
        expect(calls.every(kind => kind === 'combined')).toBe(true);
    });

    it('tries each model once when the whole chain has capacity failures', async () => {
        vi.useFakeTimers();
        const calls = stub(() => httpError(503, 'Busy'));
        const pending = expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toThrow('Busy');
        await vi.runAllTimersAsync();
        await pending;
        expect(calls).toHaveLength(getModelChain().length);
    });

    it('continues to a working search model beyond the fifth backup automatically', async () => {
        vi.useFakeTimers();
        const catalogue = Array.from({ length: 8 }, (_, i) => ({
            id: `gemini-test-${i}-flash`, displayName: `Flash ${i}`, tier: 'flash' as const, version: i,
        }));
        setSelectedModel(catalogue[0].id, catalogue);
        const ordered = getModelChain();
        const attempts: string[] = [];
        sdk.generateContent = async (request: unknown) => {
            const model = (request as { model: string }).model;
            attempts.push(model);
            if (model !== ordered[6]) throw httpError(429, 'Quota exceeded');
            return { text: LAPTOPS_JSON, candidates: [GROUNDING] };
        };
        const pending = getLaptopRecommendations(args, NOT_A_REAL_KEY);
        await vi.runAllTimersAsync();
        expect((await pending).laptops).toHaveLength(2);
        expect(attempts).toEqual(ordered.slice(0, 7));
    });

    it('does not retry or extract after cancellation', async () => {
        const controller = new AbortController();
        const calls = stub(() => {
            controller.abort();
            return new DOMException('Aborted', 'AbortError');
        });
        await expect(getLaptopRecommendations(args, NOT_A_REAL_KEY, false, controller.signal))
            .rejects.toMatchObject({ name: 'AbortError' });
        expect(calls).toEqual(['combined']);
    });

    it('normalizes malformed rows and only associates references returned by search', async () => {
        stub(() => ({ text: JSON.stringify([
            null, { modelName: 'broken', specs: [] },
            { ...laptop('a'), price: '', imageUrl: 'javascript:alert(1)', specs: { cpu: 'Intel Core i7', ram: {} }, sourceUrls: ['https://invented.test'] },
        ]), candidates: [GROUNDING] }));
        const { laptops } = await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        expect(laptops).toHaveLength(1);
        expect(laptops[0]).toMatchObject({ price: 0, specs: { ram: '' }, sourceUrls: [] });
        expect(laptops[0].imageUrl).toBeUndefined();
    });
});

describe('combined route', () => {
    it('finishes in a single request when the model returns the JSON array', async () => {
        const calls = stub(() => ({ text: LAPTOPS_JSON, candidates: [GROUNDING] }));
        const { laptops, sources } = await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        expect(calls).toEqual(['combined']);
        expect(laptops.map((l) => l.modelName)).toEqual(['a', 'b']);
        expect(laptops[0].bestFeature).toBe('Fast GPU.');
        expect(sources).toEqual([{ uri: 'https://contoso.test/', title: 'Contoso' }]);
    });

    it('re-runs only the extraction when the combined reply is prose, keeping its sources', async () => {
        const calls = stub((kind) =>
            kind === 'combined'
                ? { text: 'Here are some great laptops...', candidates: [GROUNDING] }
                : { text: LAPTOPS_JSON });
        const { laptops, sources } = await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        expect(calls).toEqual(['combined', 'extract']);
        expect(laptops).toHaveLength(2);
        expect(sources).toHaveLength(1);
    });
});

describe('two-step fallback', () => {
    it('is used after one rejection of tools + structured output', async () => {
        const calls = stub((kind) => {
            if (kind === 'combined') return httpError(400, 'Tool use with a response mime type is unsupported');
            if (kind === 'search') return { text: 'grounded notes', candidates: [GROUNDING] };
            return { text: LAPTOPS_JSON };
        });
        const { laptops, sources } = await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        expect(calls.filter((c) => c === 'combined')).toHaveLength(1);
        expect(calls.slice(-2)).toEqual(['search', 'extract']);
        expect(laptops).toHaveLength(2);
        expect(sources).toHaveLength(1);
    });

    it('uses prose on the selected model as soon as it rejects the combined format', async () => {
        let rejected = 0;
        const calls = stub((kind) => {
            if (kind === 'combined' && rejected++ === 0) return httpError(400, 'unsupported on this model');
            return { text: LAPTOPS_JSON, candidates: [GROUNDING] };
        });
        await getLaptopRecommendations(args, NOT_A_REAL_KEY);
        expect(calls).toEqual(['combined', 'search', 'extract']);
    });
});

describe('failures the two-step route cannot fix are not retried through it', () => {
    it('rethrows a bad key without searching again', async () => {
        const calls = stub(() => httpError(401, 'API key not valid'));
        await expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toThrow(/API key/);
        expect(calls.every((c) => c === 'combined')).toBe(true);
    });

    it('rethrows a spent quota without searching again', async () => {
        const calls = stub(() => httpError(429, 'You exceeded your current quota'));
        await expect(getLaptopRecommendations(args, NOT_A_REAL_KEY)).rejects.toThrow(/quota/);
        expect(calls.every((c) => c === 'combined')).toBe(true);
    }, 15_000); // 429 is paced between chain entries (~1.2-1.6s each) on real timers.
});
