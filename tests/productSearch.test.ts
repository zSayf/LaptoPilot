import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearProductCatalog, productSearchResponse, rankCatalog, verifyCatalogLaptop } from '../server/productSearch';
import { getCatalogRecommendations } from '../services/catalogRecommendations';
import { clearRequestCaches, getLaptopRecommendations } from '../services/geminiService';
import { RETAILERS } from '../server/retailers';

const args = { country: 'Egypt', currency: 'EGP', budget: 27500, primaryUse: 'Office, IDEs and emulators', specificNeeds: '16GB RAM, 15.6 inch, Numpad and HDMI' };
const product = (change: Record<string, unknown> = {}) => ({
  title: 'Lenovo Example Laptop Intel Core i5-1235U 8GB DDR4 RAM 512GB SSD 15.6" FHD DOS',
  product_type: 'Laptops', handle: 'lenovo-example', body_html: '<p>HDMI 1.4, USB-C. 720p webcam.</p>',
  variants: [{ id: 123, price: '25000.00', available: true }], images: [{ src: 'https://store.test/laptop.jpg' }], ...change,
});
const apiRequest = (body: unknown = args, origin = 'https://app.test') => new Request('https://app.test/api/product-search', {
  method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const liveProduct = (change: Record<string, unknown> = {}) => ({
  ...product(), type: 'Laptops', description: product().body_html, url: '/products/lenovo-example', available: true,
  images: [], variants: [{ id: 123, title: 'Default Title', available: true, price: 2550000 }], ...change,
});
const verifiedResult = () => {
  const result = rankCatalog([product()], args);
  result.laptops = result.laptops.map(laptop => ({ ...laptop, availability: 'in_stock', availabilityCheckedAt: new Date().toISOString() }));
  return result;
};

beforeEach(() => { clearProductCatalog(); clearRequestCaches(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('retailer catalogue recommendations', () => {
  it('preserves the source price and exposes insufficient RAM and unverified features', () => {
    const result = rankCatalog([product()], args);
    expect(result.laptops).toHaveLength(1);
    expect(result.laptops[0]).toMatchObject({ price: 25000, currency: 'EGP', specs: { ram: '8GB DDR4 RAM', cpu: 'Intel Core i5-1235U', ports: 'HDMI 1.4, USB-C', keyboard: '' } });
    expect(result.laptops[0].justification).toContain('أقل من 16GB');
    expect(result.laptops[0].justification).toContain('لوحة الأرقام غير مؤكد');
    expect(result.sources[0].uri).toBe(result.laptops[0].retailerUrl);
  });

  it('excludes accessories, out-of-stock variants, over-budget items and inadequate 4GB machines', () => {
    const bad = [product({ product_type: 'Laptop RAM' }), product({ variants: [{ available: false, price: '23000' }] }),
      product({ variants: [{ available: true, price: '28000' }] }), product({ title: 'HP Laptop Core i3-1315U 4GB RAM 256GB SSD' })];
    expect(rankCatalog(bad, args).laptops).toEqual([]);
  });

  it('does not silently recommend used machines or ignore a new-only preference', () => {
    const used = product({ title: 'USED Dell Laptop Intel Core i5-10310U 16GB RAM 512GB SSD', product_type: 'USED LAPTOP' });
    expect(rankCatalog([used], args).laptops).toHaveLength(0);
    expect(rankCatalog([used], { ...args, specificNeeds: 'used allowed' }).laptops).toHaveLength(1);
    expect(rankCatalog([used], { ...args, specificNeeds: 'new only, no used' }).laptops).toHaveLength(0);
    expect(rankCatalog([product({ product_type: 'USED LAPTOP' })], args).laptops).toHaveLength(0);
  });

  it('uses the selected variant specs instead of claiming the higher-spec product title', () => {
    const item = product({ title: 'HP Laptop Intel Core i5-1235U 16GB RAM 512GB SSD',
      variants: [{ id: 99, title: '8GB RAM / 256GB SSD', available: true, price: '25000' }] });
    const laptop = rankCatalog([item], args).laptops[0];
    expect(laptop.specs.ram).toBe('8GB RAM');
    expect(laptop.specs.storage).toBe('256GB SSD');
    expect(laptop.justification).toContain('أقل من 16GB');
  });

  it('ranks sufficient RAM above cheaper under-specified machines and removes duplicate products', () => {
    const better = product({ title: 'HP Example Laptop Intel Core i5-1235U 16GB RAM 512GB SSD 15.6" FHD', handle: 'hp-example' });
    const result = rankCatalog([product(), better, better], args);
    expect(result.laptops).toHaveLength(2);
    expect(result.laptops[0].modelName).toBe('HP Example');
  });

  it('coalesces retailer catalogue fetches, bounds their URLs, and sends no user key upstream', async () => {
    const fetcher = vi.fn(async (input: string | URL, init?: RequestInit) => init?.method === 'HEAD'
      ? new Response(null, { headers: { 'Content-Type': 'text/html' } })
      : Response.json(String(input).includes('/collections/') ? { products: [product()] } : liveProduct()));
    vi.stubGlobal('fetch', fetcher);
    const responses = await Promise.all([productSearchResponse(apiRequest({ ...args, apiKey: 'must-never-be-forwarded' })), productSearchResponse(apiRequest())]);
    expect(responses.every(response => response.status === 200)).toBe(true);
    expect(fetcher.mock.calls.filter(call => String(call[0]).includes('compumarts.com/collections/'))).toHaveLength(4);
    expect(fetcher.mock.calls.filter(call => String(call[0]).includes('kimostore.net/collections/'))).toHaveLength(1);
    expect(fetcher.mock.calls.every(call => RETAILERS.some(store => store.origin === new URL(call[0]).origin))).toBe(true);
    expect(fetcher.mock.calls.filter(call => String(call[0]).includes('compumarts.com/products/'))).toHaveLength(2);
    expect((await responses[0].json()).laptops[0]).toMatchObject({ availability: 'in_stock', price: 25500 });
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain('must-never-be-forwarded');
    await productSearchResponse(apiRequest());
    expect(fetcher.mock.calls.filter(call => String(call[0]).includes('compumarts.com/collections/'))).toHaveLength(4);
    expect(fetcher.mock.calls.filter(call => String(call[0]).includes('compumarts.com/products/'))).toHaveLength(4);
  });

  it('rejects malformed, cross-origin and unsupported-country requests before contacting a store', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    expect((await productSearchResponse(apiRequest({ ...args, budget: -1 }))).status).toBe(400);
    expect((await productSearchResponse(apiRequest(args, 'https://other.test'))).status).toBe(403);
    expect((await productSearchResponse(apiRequest({ ...args, country: 'Germany' }))).status).toBe(501);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('returns a source-backed result without making a Gemini request when its search allowance is zero', async () => {
    vi.stubGlobal('location', new URL('https://app.test'));
    const result = verifiedResult();
    const fetcher = vi.fn(async (_input: string | URL, _init?: RequestInit) => Response.json(result)); vi.stubGlobal('fetch', fetcher);
    const found = await getLaptopRecommendations(args, 'key-with-no-grounding-allowance', true);
    expect(found.laptops).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe('/api/product-search');
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain('key-with-no-grounding-allowance');
    await getLaptopRecommendations(args, 'key-with-no-grounding-allowance', true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('discards fabricated, over-budget or malformed rows in a client response', async () => {
    vi.stubGlobal('location', new URL('https://app.test'));
    const result = verifiedResult();
    const good = result.laptops[0];
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...result, laptops: [good, { ...good, price: 99999 }, { ...good, retailerUrl: 'https://invented.test/' }, { ...good, specs: [] }] })));
    expect((await getCatalogRecommendations(args))?.laptops).toHaveLength(1);
  });

  it('cancels pending catalogue requests and never converts cancellation into another search', async () => {
    vi.stubGlobal('location', new URL('https://app.test'));
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const controller = new AbortController();
    const failed = expect(getCatalogRecommendations(args, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort(); await failed;
  });

  it.each([
    { available: false },
    { variants: [{ id: 123, available: false, price: 2500000 }, { id: 456, available: true, price: 2500000 }] },
    { variants: [{ id: 456, available: true, price: 2500000 }] },
    { variants: [{ id: 123, available: true, price: 2800000 }] },
    { variants: [{ id: 123, available: true, price: 2500000, inventory_quantity: 0 }] },
    { handle: 'wrong-product' }, { url: '/collections/laptops' }, { title: 'Laptop pre-order' }, { tags: ['backorder'] },
  ])('removes unavailable, mismatched, backordered or newly over-budget variants: %j', async change => {
    const fetcher = vi.fn(async () => Response.json(liveProduct(change))); vi.stubGlobal('fetch', fetcher);
    expect(await verifyCatalogLaptop(rankCatalog([product()], args).laptops[0], args)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([404, 302, 500])('does not return broken or redirected retailer pages (%i)', async status => {
    vi.stubGlobal('fetch', vi.fn(async (_input, init) => init?.method === 'HEAD'
      ? new Response(null, { status, headers: { Location: 'https://wrong.test/', 'Content-Type': 'text/html' } }) : Response.json(liveProduct())));
    expect(await verifyCatalogLaptop(rankCatalog([product()], args).laptops[0], args)).toBeNull();
  });

  it('rechecks stock after a success even while the large catalogue stays cached', async () => {
    let available = true;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => init?.method === 'HEAD'
      ? new Response(null, { headers: { 'Content-Type': 'text/html' } })
      : Response.json(String(input).includes('/collections/') ? { products: [product()] } : liveProduct({ available }))));
    expect((await (await productSearchResponse(apiRequest())).json()).laptops).toHaveLength(RETAILERS.filter(store => store.kind === 'shopify').length);
    available = false;
    const refreshed = await (await productSearchResponse(apiRequest())).json();
    expect(refreshed.laptops).toEqual([]);
    expect(refreshed.sources).toEqual([]);
  });

  it('backfills sold-out choices and stops verifying once five working offers are found', async () => {
    const products = Array.from({ length: 10 }, (_, i) => product({ handle: `example-${i}` }));
    const fetcher = vi.fn(async (input, init) => {
      if (String(input).includes('kimostore.net/collections/')) return Response.json({ products: [] });
      if (String(input).includes('/collections/')) return Response.json({ products });
      if (init?.method === 'HEAD') return new Response(null, { headers: { 'Content-Type': 'text/html' } });
      const handle = new URL(input).pathname.split('/').at(-1)!.replace(/\.js$/, '');
      return Response.json(liveProduct({ handle, url: `/products/${handle}`, available: handle !== 'example-0' }));
    });
    vi.stubGlobal('fetch', fetcher);
    const result = await (await productSearchResponse(apiRequest())).json();
    expect(result.laptops).toHaveLength(5);
    expect(result.laptops.every((laptop: any) => !laptop.retailerUrl.includes('example-0?'))).toBe(true);
    expect(fetcher.mock.calls.filter(call => String(call[0]).endsWith('.js'))).toHaveLength(6);
  });

  it('fails closed when live verification is unavailable instead of falling back to unverified Gemini offers', async () => {
    vi.stubGlobal('location', new URL('https://app.test'));
    const fetcher = vi.fn(async () => new Response(null, { status: 503 })); vi.stubGlobal('fetch', fetcher);
    await expect(getLaptopRecommendations(args, 'private-key', true)).rejects.toMatchObject({ status: 503 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
