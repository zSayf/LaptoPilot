import type { CompatibleModel, ModelTier } from '../types';

/**
 * Single source of truth for which Gemini model the app talks to.
 *
 * Lives in its own module (rather than in geminiService) so geminiService can
 * read the active chain without a circular import back through itself.
 *
 * Selection + chain contract:
 *
 * - `selectedModel` is the user's explicit preference and always chain slot 0.
 *   A chat may keep using a successful backup without overwriting that choice.
 * - `chain` is the ordered list of ids a request should try, selected model
 *   first. Callers walk it in order and move on only when a call fails, so a
 *   short chain is cheap but a padded chain is *actively harmful*: an id the key
 *   cannot use is a guaranteed 404 that burns a round trip before failing.
 * - The chain is therefore built from the catalogue the key actually returned
 *   (see `setSelectedModel`). The hard-coded `MODEL_CHAIN` literals are a
 *   fallback for the one case where we have no catalogue at all - they are never
 *   used to pad a chain we do have data for.
 * - The chain contains every compatible catalogue model once; callers bound attempts.
 * - `getModelChain()` hands back a defensive copy; callers treat it as read-only
 *   and must not mutate the array they get back.
 */

const STORAGE_KEY = 'laptopilot.selectedModel';

/**
 * Default model + fallback chain. Primary is Gemini 3.8 Flash, our most
 * intelligent Flash model with a 1M context window. The fallbacks are used
 * when the primary hits a quota or rate limit so the user still gets a result.
 */
export const GEMINI_MODELS = {
    /** Best quality - used for chat, search, extraction and feature analysis. */
    primary: 'gemini-3.8-flash',
    /** Ordered fallback chain for quota / rate-limit failures. */
    fallbacks: ['gemini-3.7-flash', 'gemini-3.1-flash-lite'] as const,
} as const;

/** Ordered list of models to try, most capable first. */
export const MODEL_CHAIN: string[] = [GEMINI_MODELS.primary, ...GEMINI_MODELS.fallbacks];

let selectedModel: string = GEMINI_MODELS.primary;
let chain: string[] = [...MODEL_CHAIN];

/** Interleave tiers so a large Pro/Flash catalogue cannot crowd out Flash Lite.
 * Explicit selection stays first; every other catalogue model is a backup.
 */
function orderCandidates(candidates: CompatibleModel[], selected: string): string[] {
    const selectedTier = candidates.find(model => model.id === selected)?.tier ?? classify(selected);
    const tierOrder: Record<ModelTier, ModelTier[]> = {
        pro: ['flash', 'flash-lite', 'pro', 'standard'],
        flash: ['flash-lite', 'pro', 'flash', 'standard'],
        'flash-lite': ['flash', 'pro', 'flash-lite', 'standard'],
        standard: ['flash', 'flash-lite', 'pro', 'standard'],
    };
    const seen = new Set([selected]);
    const unique = candidates.filter(model => {
        if (seen.has(model.id)) return false;
        seen.add(model.id);
        return true;
    });
    const groups = tierOrder[selectedTier].map(tier => unique
        .filter(model => model.tier === tier)
        .sort((a, b) => b.version - a.version || a.id.localeCompare(b.id)));
    const ordered: string[] = [];
    while (groups.some(group => group.length)) {
        for (const group of groups) {
            const next = group.shift();
            if (next) ordered.push(next.id);
        }
    }
    return ordered;
}

function classify(id: string): ModelTier {
    if (/flash-lite/i.test(id)) return 'flash-lite';
    if (/flash/i.test(id)) return 'flash';
    if (/-pro/i.test(id)) return 'pro';
    return 'standard';
}

/**
 * Select a model and rebuild the fallback chain from the models this key can
 * actually use. Persisted so the choice survives a reload.
 *
 * `available` is the catalogue for the *current* key. When it is non-empty it is
 * treated as authoritative: the chain is exactly the selected model plus models
 * drawn from it, and nothing else. Backfilling with `MODEL_CHAIN` literals here
 * would inject ids this key has no access to, and each one costs a guaranteed
 * 404 round trip while halving the effective depth of the chain we do have.
 *
 * The literals are only used when `available` is empty - the genuine
 * "couldn't fetch the catalogue" case - so we still degrade to something
 * tryable rather than a chain of length one.
 */
export function setSelectedModel(
    id: string,
    available: CompatibleModel[] = []
): void {
    selectedModel = id;

    const candidates = available.length ? available : MODEL_CHAIN.map(modelId => ({
        id: modelId, displayName: modelId, tier: classify(modelId),
        version: Number(modelId.match(/\d+\.\d+/)?.[0] ?? 0),
    }));
    chain = [id, ...orderCandidates(candidates, id)];

    try {
        localStorage.setItem(STORAGE_KEY, id);
    } catch {
        // Private browsing / storage disabled - selection just won't persist.
    }
}

/** The explicit user preference, which may differ from a chat's active backup. */
export function getSelectedModel(): string {
    return selectedModel;
}

/**
 * Ordered chain to try on failure: selected model first, then fallbacks.
 *
 * Returns a copy. The internal array is module state that callers are not
 * allowed to reshape - a sorted or spliced chain would silently change retry
 * behaviour everywhere until the next selection.
 */
export function getModelChain(): string[] {
    return [...chain];
}

/**
 * Re-apply a persisted selection at startup, if one exists.
 *
 * The chain is rebuilt here too, not just `selectedModel`. Otherwise the two
 * disagree after a reload: getSelectedModel() returns the user's pick (used by
 * the chat) while getModelChain() still returns the default chain (used by every
 * grounded/JSON call), so a deliberately chosen model would be silently ignored
 * by the entire search pipeline.
 */
export function hydrateModelSelection(): void {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
            selectedModel = saved;
            // No catalogue is available yet at startup; seed the chain from the
            // known-good defaults so the pick is first and actually gets used.
            // loadModels() rebuilds it properly once models.list resolves.
            setSelectedModel(saved);
        }
    } catch {
        // Ignore storage failures and keep the default model.
    }
}
