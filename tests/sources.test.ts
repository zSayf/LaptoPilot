import { expect, it } from 'vitest';
import type { GenerateContentResponse } from '@google/genai';
import { collectSources, sourceUrl } from '../services/sources';

it('deduplicates references, preserves product parameters, and rescues missing titles', () => {
  const response = { candidates: [{ groundingMetadata: { groundingChunks: [
    { web: { uri: 'https://shop.test/product?id=2&utm_source=ai#specs' } },
    { web: { uri: 'https://shop.test/product?id=2', title: 'Actual product' } },
    { web: { uri: 'javascript:alert(1)', title: 'Bad source' } },
    { web: { uri: 'https://other.test/item' } },
    { retrievedContext: { uri: 'gs://private-file' } },
  ] } }] } as unknown as GenerateContentResponse;
  expect(collectSources(response)).toEqual([
    { uri: 'https://shop.test/product?id=2', title: 'Actual product' },
    { uri: 'https://other.test/item', title: 'other.test' },
  ]);
});

it('preserves opaque grounding redirect URLs without trying to fetch them', () => {
  const url = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/token?utm_source=opaque#part';
  expect(sourceUrl(url)).toBe(url);
});

it('handles absent metadata and refuses credential-bearing sources', () => {
  expect(collectSources({} as GenerateContentResponse)).toEqual([]);
  expect(sourceUrl('https://shop.test@evil.test/product')).toBeNull();
});
