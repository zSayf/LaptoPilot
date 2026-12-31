import { describe, expect, it } from 'vitest';
import { extractRecommendationCall, parseFunctionCall, parseRecommendationCall } from '../services/functionCall';
import { describeChatError } from '../services/errorMessages';

const defaults = { country: 'Egypt', budget: 40000, currency: 'EGP' };

describe('parseRecommendationCall', () => {
    it('returns null for an ordinary chat reply', () => {
        expect(parseRecommendationCall('What will you mostly use it for?', defaults)).toBeNull();
    });

    it('reads budget, currency and location from the call', () => {
        const call = parseRecommendationCall(
            '<call:findLaptopRecommendations budget="1500 USD" location="United States" primary_use="gaming" />',
            defaults,
        );
        expect(call?.args).toMatchObject({
            country: 'United States',
            budget: 1500,
            currency: 'USD',
            primaryUse: 'gaming',
        });
    });

    it('strips thousands separators instead of reading "3,000" as 0', () => {
        const call = parseRecommendationCall('<call:findLaptopRecommendations budget="3,000 USD" />', defaults);
        expect(call?.args.budget).toBe(3000);
    });

    it('falls back to the welcome-screen choices when the call omits them', () => {
        const call = parseRecommendationCall('<call:findLaptopRecommendations primary_use="study" />', defaults);
        expect(call?.args).toMatchObject({ country: 'Egypt', budget: 40000, currency: 'EGP', primaryUse: 'study' });
    });

    it('falls back to the chosen budget when the value has no digits', () => {
        const call = parseRecommendationCall('<call:findLaptopRecommendations budget="flexible" />', defaults);
        expect(call?.args.budget).toBe(40000);
    });

    it('accepts single-quoted values', () => {
        const call = parseRecommendationCall("<call:findLaptopRecommendations country='Canada' />", defaults);
        expect(call?.args.country).toBe('Canada');
    });

    it('folds the detail fields into specificNeeds', () => {
        const call = parseRecommendationCall(
            '<call:findLaptopRecommendations usage_location="travel" battery_life_importance="5" screen_size="14" />',
            defaults,
        );
        expect(call?.args.specificNeeds).toContain('Usage: travel');
        expect(call?.args.specificNeeds).toContain('Battery: 5');
        expect(call?.args.specificNeeds).toContain('Screen: 14');
    });

    it('returns the reply text with the call markup removed', () => {
        const call = parseRecommendationCall(
            'Perfect, searching now! <call:findLaptopRecommendations budget="900 USD" />',
            defaults,
        );
        expect(call?.remainingText).toBe('Perfect, searching now!');
    });
});

describe('describeChatError', () => {
    it('explains a quota limit without inventing a daily limit or promising fallback', () => {
        const msg = describeChatError(new Error('429 quota exceeded'), false, 'fallback');
        expect(msg).toMatch(/usage limit/);
        expect(msg).not.toMatch(/daily/);
        expect(msg).not.toMatch(/automatically/);
    });

    it('flags a key problem', () => {
        expect(describeChatError(new Error('API_KEY_INVALID'), false, 'fallback')).toMatch(/API key/);
    });

    it('answers in Arabic for Egypt', () => {
        expect(describeChatError(new Error('quota'), true, 'fallback')).toMatch(/حد استخدام/);
    });

    it('uses the caller fallback for anything else, including non-Errors', () => {
        expect(describeChatError(new Error('socket hang up'), false, 'fallback')).toBe('fallback');
        expect(describeChatError('weird', false, 'fallback')).toBe('fallback');
    });
});

const fnCall = (args: Record<string, unknown>, text?: string) => ({
    text,
    functionCalls: [{ name: 'findLaptopRecommendations', args }],
});

describe('parseFunctionCall', () => {
    it('returns null when the reply has no function call', () => {
        expect(parseFunctionCall({ text: 'hi' }, defaults)).toBeNull();
    });

    it('ignores calls to other functions', () => {
        expect(parseFunctionCall({ functionCalls: [{ name: 'somethingElse', args: {} }] }, defaults)).toBeNull();
    });

    it('maps the declared arguments straight through', () => {
        const call = parseFunctionCall(fnCall({
            country: 'Canada', budget: 2000, currency: 'cad',
            primaryUse: 'video editing', secondaryUse: 'gaming', specificNeeds: '4K, 32GB RAM',
        }), defaults);
        expect(call?.args).toEqual({
            country: 'Canada', budget: 2000, currency: 'CAD',
            primaryUse: 'video editing', secondaryUse: 'gaming', specificNeeds: '4K, 32GB RAM',
        });
    });

    it('falls back to the welcome-screen choices for missing or broken arguments', () => {
        const call = parseFunctionCall(fnCall({ budget: -5, currency: 'Egyptian pounds', country: '  ' }), defaults);
        expect(call?.args).toMatchObject({
            country: 'Egypt', budget: 40000, currency: 'EGP',
            primaryUse: 'general', specificNeeds: 'not specified', secondaryUse: undefined,
        });
    });

    it('reads a budget sent as a formatted string', () => {
        expect(parseFunctionCall(fnCall({ budget: '3,000' }), defaults)?.args.budget).toBe(3000);
    });

    it('survives a call with no args at all', () => {
        const call = parseFunctionCall({ functionCalls: [{ name: 'findLaptopRecommendations' }] }, defaults);
        expect(call?.args.country).toBe('Egypt');
    });

    it('keeps any text the model sent alongside the call', () => {
        expect(parseFunctionCall(fnCall({}, ' Searching now! '), defaults)?.remainingText).toBe('Searching now!');
    });
});

describe('extractRecommendationCall', () => {
    it('prefers the real function call over text markup', () => {
        const call = extractRecommendationCall(
            fnCall({ country: 'Japan' }, '<call:findLaptopRecommendations location="France" />'),
            defaults,
        );
        expect(call?.args.country).toBe('Japan');
    });

    it('still understands the legacy text protocol', () => {
        const call = extractRecommendationCall(
            { text: '<call:findLaptopRecommendations location="France" />' },
            defaults,
        );
        expect(call?.args.country).toBe('France');
    });

    it('returns null for ordinary conversation, including an empty reply', () => {
        expect(extractRecommendationCall({ text: 'Do you game?' }, defaults)).toBeNull();
        expect(extractRecommendationCall({}, defaults)).toBeNull();
    });
});
