import type { RecommendationArgs } from '../types';

/**
 * Legacy text protocol from before real function calling: the model wrote
 * `<call:findLaptopRecommendations key="value" ... />` into its reply.
 */
export const FUNCTION_CALL_REGEX = /<call:findLaptopRecommendations\s+([^>]*)\/>/;

/** What the user already chose on the welcome screen. */
export interface CallDefaults {
    country: string;
    budget: number;
    currency: string;
}

export interface ParsedCall {
    args: RecommendationArgs;
    /** The model's reply with the call markup removed. May be empty. */
    remainingText: string;
}

/** The slice of an SDK response this module reads. */
export interface ModelReply {
    text?: string;
    functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
}

export const RECOMMENDATION_FUNCTION = 'findLaptopRecommendations';

const nonBlank = (value: unknown): string =>
    typeof value === 'string' ? value.trim() : '';

/**
 * Read a structured `findLaptopRecommendations` function call. Arguments come
 * from the model, so each one is checked and falls back to the welcome-screen
 * choices rather than trusting the declared schema.
 */
export function parseFunctionCall(reply: ModelReply, defaults: CallDefaults): ParsedCall | null {
    const call = reply.functionCalls?.find((c) => c.name === RECOMMENDATION_FUNCTION);
    if (!call) return null;
    const a = call.args ?? {};

    // Declared as a NUMBER, but models occasionally send "3,000" anyway.
    const rawBudget = typeof a.budget === 'number'
        ? a.budget
        : parseFloat(nonBlank(a.budget).replace(/[,_\s]/g, ''));
    const budget = Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : defaults.budget;

    // Goes into Intl.NumberFormat later, which throws on anything but 3 letters.
    const currency = /^[A-Za-z]{3}$/.test(nonBlank(a.currency))
        ? nonBlank(a.currency).toUpperCase()
        : defaults.currency;

    return {
        args: {
            country: nonBlank(a.country) || defaults.country,
            budget,
            currency,
            primaryUse: nonBlank(a.primaryUse) || 'general',
            secondaryUse: nonBlank(a.secondaryUse) || undefined,
            specificNeeds: nonBlank(a.specificNeeds) || 'not specified',
        },
        // A model that both calls the function and writes the legacy markup
        // must not leave raw `<call:... />` text in the transcript.
        remainingText: nonBlank(reply.text).replace(FUNCTION_CALL_REGEX, '').trim(),
    };
}

/**
 * Find a search request in a model reply: a real function call first, then
 * the legacy `<call:... />` text protocol, which a model can still fall back
 * to (or a conversation started before the switch can still contain).
 * Returns null when the reply is ordinary conversation.
 */
export function extractRecommendationCall(reply: ModelReply, defaults: CallDefaults): ParsedCall | null {
    return parseFunctionCall(reply, defaults)
        ?? (reply.text ? parseRecommendationCall(reply.text, defaults) : null);
}

/**
 * Find and parse a legacy text-protocol call in a model reply. Returns null
 * when the reply contains none.
 */
export function parseRecommendationCall(text: string, defaults: CallDefaults): ParsedCall | null {
    const match = text.match(FUNCTION_CALL_REGEX);
    if (!match) return null;

    const params: Record<string, string> = {};
    const paramRegex = /(\w+)=["']([^"']*)["']/g;
    let paramMatch;
    while ((paramMatch = paramRegex.exec(match[1])) !== null) {
        params[paramMatch[1]] = paramMatch[2];
    }

    // This must fall back to the budget/currency the user already chose on the
    // welcome screen. The old regex had no fallback and mis-parsed ordinary
    // formatting: "3,000 USD" matched at the "000" (commas aren't \w) and
    // yielded budget 0, so the search ran against a zero budget and silently
    // returned the cheapest laptops or nothing.
    let budget = 0;
    let currency = '';
    if (params.budget) {
        // Strip thousands separators and whitespace before reading digits.
        const cleaned = params.budget.replace(/[,_\s]/g, '');
        const budgetMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*([A-Za-z]{3})?/);
        if (budgetMatch) {
            budget = parseFloat(budgetMatch[1]) || 0;
            currency = budgetMatch[2] ?? '';
        }
    }

    return {
        args: {
            country: params.country || params.location || defaults.country,
            budget: budget || defaults.budget,
            currency: currency || defaults.currency,
            primaryUse: params.primary_use || 'general',
            specificNeeds: `Usage: ${params.usage_location || 'general'}, Battery: ${params.battery_life_importance || 'not specified'}, Screen: ${params.screen_size || 'not specified'} ${params.screen_refresh_rate || ''}`,
        },
        remainingText: text.replace(FUNCTION_CALL_REGEX, '').trim(),
    };
}
