import type { GenerateContentResponse } from '@google/genai';
import type { GroundingSource } from '../types';
import { safeHttpUrl, displayHost } from './urlSafety';

/** Preserve opaque Google grounding redirects; only clean ordinary page URLs. */
export function sourceUrl(raw: unknown): string | null {
  const safe = safeHttpUrl(raw);
  if (!safe) return null;
  const url = new URL(safe);
  if (url.hostname === 'vertexaisearch.cloud.google.com') return safe;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_|^(gclid|fbclid|msclkid)$/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

export function collectSources(response: GenerateContentResponse): GroundingSource[] {
  const sources = new Map<string, GroundingSource>();
  for (const chunk of response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
    const uri = sourceUrl(chunk.web?.uri);
    if (!uri) continue;
    const title = typeof chunk.web?.title === 'string' ? chunk.web.title.trim() : '';
    const previous = sources.get(uri);
    if (!previous || (previous.title === displayHost(uri) && title)) {
      sources.set(uri, { uri, title: title || displayHost(uri)! });
    }
  }
  return [...sources.values()];
}
