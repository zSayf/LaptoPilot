import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearProductCatalog, rankCatalog, searchProductCatalog, verifyCatalogLaptop } from '../server/productSearch';
import { parseBadrCatalog, parseBadrProduct, productUrl, RETAILERS } from '../server/retailerCatalog';

const args = { country: 'Egypt', currency: 'EGP', budget: 35000, primaryUse: 'Office and IDEs', specificNeeds: '16GB RAM' };
const url = 'https://elbadrgroupeg.store/hp-250-g10';
const title = 'HP 250 G10 Laptop Intel Core i3-1315U 16GB RAM 512GB SSD 15.6-inch FHD';
const offer = { '@type': 'Offer', url, price: 29000, priceCurrency: 'EGP', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition' };
const page = (change = {}, extra = '', stock = 'In Stock') => `<link rel="canonical" href="${url}"><h1 class="page-title">${title}</h1>
  <ul><li class="product-stock in-stock"><b>Stock:</b><span>${stock}</span></li></ul><div id="product"><input name="product_id" value="123">${extra}</div>
  <script type="application/ld+json">${JSON.stringify({ '@type': 'Product', url, name: title, image: `${url}/image.jpg`, offers: { ...offer, ...change } })}</script>`;
const catalogue = `<div id="content"><div class="main-products"><div class="product-layout" data-product-id="123"><div class="name"><a href="${url}?limit=100">${title}</a></div><div class="price"><span class="price-normal">29,000 EGP</span></div></div></div></div>`;

beforeEach(clearProductCatalog);
afterEach(() => vi.unstubAllGlobals());

describe('additional Egyptian retailers', () => {
  it('uses product-page stock, EGP price and canonical identity rather than a category add-to-cart hint', () => {
    const products = parseBadrCatalog(catalogue);
    expect(products).toHaveLength(1);
    expect(rankCatalog(products, args).laptops[0]).toMatchObject({ retailer: 'El Badr Group', retailerUrl: url, price: 29000 });
    expect(parseBadrProduct(page(), url)).toMatchObject({ title, variants: [{ id: '123', price: 29000, available: true }] });
  });

  it.each([{ availability: 'https://schema.org/OutOfStock' }, { priceCurrency: 'USD' }, { url: 'https://wrong.test/laptop' }, { itemCondition: 'https://schema.org/UsedCondition' }])('refuses unverified offer evidence %j', change => {
    expect(parseBadrProduct(page(change), url)).toBeNull();
  });

  it('rejects contradictory stock, required variant selections and a different canonical page', () => {
    expect(parseBadrProduct(page({}, '', 'Out Of Stock'), url)).toBeNull();
    expect(parseBadrProduct(page({}, '<select name="option[ram]"><option>8GB</option></select>'), url)).toBeNull();
    expect(parseBadrProduct(page().replace(`canonical" href="${url}`, 'canonical" href="https://wrong.test/'), url)).toBeNull();
    expect(productUrl('https://wrong.test/redirect', RETAILERS[2])).toBeNull();
    expect(productUrl(`${url}?redirect=https://wrong.test/`, RETAILERS[2])).toBeNull();
  });

  it('verifies a Badr offer with one fresh HTML request and excludes a subsequent sold-out response', async () => {
    let available = true;
    const fetcher = vi.fn(async () => new Response(page({}, '', available ? 'In Stock' : 'Out Of Stock'), { headers: { 'Content-Type': 'text/html' } }));
    vi.stubGlobal('fetch', fetcher);
    const laptop = rankCatalog(parseBadrCatalog(catalogue), args).laptops[0];
    expect(await verifyCatalogLaptop(laptop, args)).toMatchObject({ availability: 'in_stock', price: 29000, retailer: 'El Badr Group' });
    available = false;
    expect(await verifyCatalogLaptop(laptop, args)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('continues with verified Badr results when both Shopify retailers fail and reports the partial coverage', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (!String(input).startsWith(RETAILERS[2].origin)) return new Response(null, { status: 503 });
      return new Response(String(input).includes('index.php') ? catalogue : page());
    }));
    const result = await searchProductCatalog(args);
    expect(result.laptops).toHaveLength(1);
    expect(result.stores?.filter(store => store.status === 'unavailable')).toHaveLength(RETAILERS.length - 1);
    expect(result.summary).toContain('تعذر فحص Compumarts، Kimo Store');
    expect(result.laptops[0].retailer).toBe('El Badr Group');
  });
});
