import { describe, expect, it } from 'vitest';
import type { Content } from '@google/genai';
import { CHAT_TOOLS, historyAfterFailedSearch, withoutUnansweredCall } from '../services/chatSession';

const user = (text: string): Content => ({ role: 'user', parts: [{ text }] });
const model = (text: string): Content => ({ role: 'model', parts: [{ text }] });
const call: Content = {
    role: 'model',
    parts: [{ text: 'Searching!' }, { functionCall: { name: 'findLaptopRecommendations', args: {} } }],
};

describe('withoutUnansweredCall', () => {
    it('closes a failed search without losing the confirmed user turn or leaking a function call', () => {
        const history = [user('budget 27500'), model('Search now?'), user('yes'), call];
        const repaired = historyAfterFailedSearch(history, 'Search is unavailable. We can keep chatting.');
        expect(repaired).toEqual([...history.slice(0, -1), model('Search is unavailable. We can keep chatting.')]);
        expect(historyAfterFailedSearch(repaired, 'Search is unavailable. We can keep chatting.')).toEqual(repaired);
    });
    it('leaves a history that ends in an ordinary reply untouched', () => {
        const history = [user('hi'), model('hello')];
        expect(withoutUnansweredCall(history)).toBe(history);
    });

    it('drops a trailing function call together with the user turn that triggered it', () => {
        const history = [user('hi'), model('hello'), user('yes, search'), call];
        expect(withoutUnansweredCall(history)).toEqual([user('hi'), model('hello')]);
    });

    it('drops every consecutive user turn before the call', () => {
        const history = [user('hi'), model('hello'), user('a'), user('b'), call];
        expect(withoutUnansweredCall(history)).toEqual([user('hi'), model('hello')]);
    });

    it('copes with an empty history', () => {
        expect(withoutUnansweredCall([])).toEqual([]);
    });
});

describe('CHAT_TOOLS', () => {
    it('declares the search function the prompts ask the model to call', () => {
        expect(CHAT_TOOLS[0].functionDeclarations[0].name).toBe('findLaptopRecommendations');
    });
});
