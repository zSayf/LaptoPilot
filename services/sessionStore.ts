import type { AppState, ChatMessage, GroundingSource, Laptop, RecommendationArgs } from '../types';

const STORAGE_KEY = 'laptopilot.conversation.v1';

export function clearSession(): void {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* Storage disabled. */ }
}

export interface SavedSession {
  appState: AppState;
  country: string;
  budget: number;
  currency: string;
  chatHistory: ChatMessage[];
  recommendations: Laptop[];
  sources: GroundingSource[];
  searchCriteria?: RecommendationArgs;
}

export function readSession(): SavedSession | null {
  try { return parseSession(sessionStorage.getItem(STORAGE_KEY) ?? 'null'); }
  catch { return null; }
}

export function parseSession(text: string): SavedSession | null {
  try {
    const value = JSON.parse(text);
    if (!value || !['chatting', 'results'].includes(value.appState)
      || typeof value.country !== 'string' || typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency)
      || !Number.isFinite(value.budget) || value.budget <= 0
      || !Array.isArray(value.chatHistory)
      || !value.chatHistory.every((message: ChatMessage) => message
        && ['user', 'model'].includes(message.role) && typeof message.text === 'string')
      || !Array.isArray(value.recommendations) || !Array.isArray(value.sources)) return null;
    // Rendering restored results goes through the same checks as fresh results.
    if (!value.recommendations.every((laptop: Laptop) => laptop
      && typeof laptop.modelName === 'string' && typeof laptop.currency === 'string'
      && ['retailer', 'retailerUrl', 'justification'].every(key => typeof (laptop as any)[key] === 'string')
      && [laptop.imageUrl, laptop.bestFeature].every(value => value === undefined || typeof value === 'string')
      && (laptop.imageUrls === undefined || (Array.isArray(laptop.imageUrls) && laptop.imageUrls.length <= 3 && laptop.imageUrls.every(url => typeof url === 'string')))
      && (laptop.sourceUrls === undefined || (Array.isArray(laptop.sourceUrls) && laptop.sourceUrls.every(url => typeof url === 'string')))
      && Number.isFinite(laptop.price) && laptop.specs && typeof laptop.specs === 'object'
      && Object.values(laptop.specs).every(spec => typeof spec === 'string'))
      || !value.sources.every((source: GroundingSource) => source
        && typeof source.uri === 'string' && typeof source.title === 'string')) return null;
    if (value.searchCriteria !== undefined) {
      const criteria = value.searchCriteria;
      if (!criteria || criteria.country !== value.country || criteria.currency !== value.currency
        || !Number.isFinite(criteria.budget) || criteria.budget <= 0
        || typeof criteria.primaryUse !== 'string' || typeof criteria.specificNeeds !== 'string'
        || (criteria.secondaryUse !== undefined && typeof criteria.secondaryUse !== 'string')) return null;
    }
    if (!value.recommendations.every((laptop: Laptop) =>
      (laptop.availability === undefined || laptop.availability === 'in_stock')
      && (laptop.availabilityCheckedAt === undefined || (typeof laptop.availabilityCheckedAt === 'string' && Number.isFinite(Date.parse(laptop.availabilityCheckedAt)))))) return null;
    return value;
  } catch { return null; }
}

export function saveSession(session: SavedSession): void {
  try {
    if (['chatting', 'results'].includes(session.appState) && session.chatHistory.length) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } else if (session.appState !== 'modelSelect') {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch { /* Conversation still works when browser storage is unavailable. */ }
}
