import type { GroundingSource, Laptop, RecommendationArgs } from '../types';
import { safeHttpUrl } from './urlSafety';
import { runModelRequest } from './modelRequest';
import { safeProductImageUrl } from './productImages';

export interface CatalogRecommendations {
  laptops: Laptop[];
  sources: GroundingSource[];
  summary: string;
}

/** No Gemini key or transcript is sent to this endpoint. */
export async function getCatalogRecommendations(args: RecommendationArgs, signal?: AbortSignal): Promise<CatalogRecommendations | null> {
  if (args.country !== 'Egypt' || args.currency !== 'EGP'
    || typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return null;
  try {
    const data = await runModelRequest(async attemptSignal => {
      const response = await fetch('/api/product-search', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: attemptSignal,
      body: JSON.stringify({ country: args.country, currency: args.currency, budget: args.budget,
        primaryUse: args.primaryUse, secondaryUse: args.secondaryUse, specificNeeds: args.specificNeeds }),
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return null;
      return response.json();
    }, signal, 26_000);
    if (!data) return null;
    if (!Array.isArray(data.laptops) || !Array.isArray(data.sources) || typeof data.summary !== 'string') return null;
    const sources = data.sources.filter((source: any) => typeof source?.title === 'string' && safeHttpUrl(source.uri));
    const known = new Set(sources.map((source: GroundingSource) => source.uri));
    const keys = ['cpu', 'gpu', 'ram', 'storage', 'display', 'operatingSystem', 'webcam', 'keyboard', 'ports'];
    const laptops = data.laptops.filter((laptop: any) => typeof laptop?.modelName === 'string' && laptop.modelName
      && laptop.currency === 'EGP' && Number.isFinite(laptop.price) && laptop.price > 0 && laptop.price <= args.budget
      && typeof laptop.retailer === 'string' && typeof laptop.justification === 'string' && known.has(laptop.retailerUrl)
      && laptop.availability === 'in_stock' && typeof laptop.availabilityCheckedAt === 'string'
      && Number.isFinite(Date.parse(laptop.availabilityCheckedAt))
      && laptop.specs && !Array.isArray(laptop.specs) && keys.every(key => typeof laptop.specs[key] === 'string'))
      .map((laptop: Laptop) => ({ ...laptop, imageUrl: safeProductImageUrl(laptop.imageUrl) ?? undefined,
        imageUrls: (Array.isArray(laptop.imageUrls) ? laptop.imageUrls : []).map(url => safeProductImageUrl(url)).filter((url): url is string => !!url).slice(0, 3),
        sourceUrls: (laptop.sourceUrls ?? []).filter(uri => known.has(uri)) }));
    return { laptops, sources, summary: data.summary };
  } catch (error) { signal?.throwIfAborted(); return null; }
}
