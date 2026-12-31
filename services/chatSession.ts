import type { Content, Part, SendMessageParameters } from '@google/genai';
import type { Chat } from '../types';
import { canFallbackModel, findLaptopRecommendationsTool, getAiInstance } from './geminiService';
import { getModelChain, getSelectedModel } from './modelStore';
import { CHAT_STYLE } from '../prompts';
import { ModelFallbackError, reportModelActivity } from './modelActivity';
import { CHAT_ATTEMPT_MS, REQUEST_BUDGET_MS, runModelRequest } from './modelRequest';
import { recentModelFailure, rememberModelFailure } from './modelAvailability';

/** Tools every conversation is given: the single search function. */
export const CHAT_TOOLS = [{ functionDeclarations: [findLaptopRecommendationsTool] }];

/** Move the conversation's meaning across models without reusing opaque thoughts.
 * Completed tool exchanges become context text, rather than a new tool request.
 */
export function portableChatHistory(history: Content[]): Content[] {
    const portable: Content[] = [];
    for (const content of history) {
        const parts: Part[] = [];
        for (const part of content.parts ?? []) {
            if (part.thought) continue;
            const { thoughtSignature: _, ...rest } = part;
            if (rest.functionCall) parts.push({ text: `Tool call: ${JSON.stringify(rest.functionCall)}` });
            else if (rest.functionResponse) parts.push({ text: `Tool result: ${JSON.stringify(rest.functionResponse)}` });
            else if (Object.keys(rest).length) parts.push(rest);
        }
        if (!parts.length) continue;
        const last = portable[portable.length - 1];
        if (last?.role === content.role) last.parts!.push(...parts);
        else portable.push({ role: content.role, parts });
    }
    return structuredClone(portable);
}

/** Stateful conversation with transactional turns and automatic model failover. */
export function createChat(
    apiKey: string,
    systemInstruction: string,
    history: Content[] = [],
    preferredModel = getSelectedModel(),
): Chat {
    const ai = getAiInstance(apiKey);
    let committed = structuredClone(history);
    let activeModel = preferredModel;
    let pending: Promise<unknown> = Promise.resolve();

    const send = async (params: SendMessageParameters) => {
        const baseInstruction = typeof params.config?.systemInstruction === 'string'
            ? params.config.systemInstruction : systemInstruction;
        const instruction = baseInstruction.includes(CHAT_STYLE) ? baseInstruction : `${baseInstruction}\n${CHAT_STYLE}`;
        const signal = params.config?.abortSignal;
        signal?.throwIfAborted();
        const chain = getModelChain();
        const candidates = [...new Set([...(chain.includes(activeModel) ? [activeModel] : []), ...chain])];
        const failures: { model: string; error: unknown }[] = [];
        const deadline = Date.now() + REQUEST_BUDGET_MS;
        for (const [index, model] of candidates.entries()) {
            signal?.throwIfAborted();
            if (Date.now() >= deadline) throw new ModelFallbackError(failures, true);
            const recentFailure = recentModelFailure(apiKey, 'chat', model);
            if (recentFailure) {
                failures.push({ model, error: recentFailure });
                continue;
            }
            const activity = { model, index: index + 1, total: candidates.length, operation: 'chat' as const };
            reportModelActivity({ ...activity, status: 'trying' });
            const seed = model === activeModel ? structuredClone(committed) : portableChatHistory(committed);
            // Always use a fresh SDK session. Failed attempts must never append
            // the current user message or poison the next model's history.
            const candidate = ai.chats.create({
                model,
                config: { systemInstruction: instruction, tools: CHAT_TOOLS },
                ...(seed.length ? { history: seed } : {}),
            });
            try {
                const response = await runModelRequest(attemptSignal => candidate.sendMessage({
                    ...params,
                    config: { tools: CHAT_TOOLS, ...params.config, systemInstruction: instruction, abortSignal: attemptSignal },
                }), signal, Math.min(CHAT_ATTEMPT_MS, deadline - Date.now()));
                signal?.throwIfAborted();
                const content = response.candidates?.[0]?.content;
                if (!content?.parts?.some(part => !part.thought && (part.text?.trim() || part.functionCall))) {
                    throw Object.assign(new Error('The model returned no usable reply.'), { status: 502 });
                }
                committed = structuredClone(candidate.getHistory(true));
                activeModel = model;
                reportModelActivity({ ...activity, status: 'ready' });
                return response;
            } catch (error) {
                signal?.throwIfAborted();
                if (!canFallbackModel(error)) throw error;
                failures.push({ model, error });
                // Avoid hammering an unavailable primary again on every turn.
                rememberModelFailure(apiKey, 'chat', model, error);
            }
        }
        throw new ModelFallbackError(failures, Date.now() >= deadline);
    };

    return {
        getActiveModel: () => activeModel,
        getHistory: () => structuredClone(committed),
        sendMessage(params) {
            const result = pending.then(() => send(params));
            pending = result.catch(() => undefined);
            return result;
        },
    };
}

const hasFunctionCall = (content: Content | undefined): boolean =>
    content?.role === 'model' && !!content.parts?.some((part) => part.functionCall);

/**
 * History with a trailing unanswered function call removed, together with the
 * user turn that triggered it.
 *
 * The app never sends a functionResponse back (that would cost a request per
 * search on a 250/day quota): on success it replaces the session with a
 * results-context one. When the search fails, though, the session stays, and
 * the API rejects any further message that follows a function call turn with
 * no response. Dropping the whole exchange lets the user retry the same
 * message cleanly.
 */
export function withoutUnansweredCall(history: Content[]): Content[] {
    if (!hasFunctionCall(history[history.length - 1])) return history;
    let end = history.length - 1;
    while (end > 0 && history[end - 1].role === 'user') end -= 1;
    return history.slice(0, end);
}

/** Close a failed tool exchange locally, retaining the user's confirmed turn. */
export function historyAfterFailedSearch(history: Content[], explanation: string): Content[] {
    const complete = hasFunctionCall(history.at(-1)) ? history.slice(0, -1) : history;
    if (complete.at(-1)?.role === 'model' && complete.at(-1)?.parts?.some(part => part.text === explanation)) return complete;
    return portableChatHistory([...complete, { role: 'model', parts: [{ text: explanation }] }]);
}
