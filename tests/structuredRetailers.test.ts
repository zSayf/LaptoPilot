import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RETAILERS, productUrl } from '../server/retailers';
import { parseAdditionalCatalog, parseAdditionalProduct } from '../server/structuredRetailers';
import { parseBadrCatalog, parseBadrProduct, readRetailerCatalog } from '../server/retailerCatalog';
import { clearProductCatalog, rankCatalog, verifyCatalogLaptop } from '../server/productSearch';
import { safeProductImageUrl } from '../services/productImages';

const sigma = RETAILERS.find(store => store.id === 'sigma')!;
const egypt = RETAILERS.find(store => store.id === 'egyptlaptop')!;
const highend = RETAILERS.find(store => store.id === 'highend')!;
const title = 'HP 250 G10 Laptop Intel Core i3-1315U 16GB RAM 512GB SSD 15.6-inch FHD';
const sigmaUrl = `${sigma.origin}/en/item?id=hp-250-g10-laptop`;
const egyptUrl = `${egypt.origin}/laptops/hp-250-g10`;
const args = { country: 'Egypt', currency: 'EGP', budget: 35000, primaryUse: 'Office and IDEs', specificNeeds: '16GB RAM' };
const productPage = (url: string, changes: Record<string, unknown> = {}, visibleStock = 'In stock', price = '29,000') => {
  const node = { '@type': 'https://schema.org/Product', '@id': url, name: title, image: [`${new URL(url).origin}/images/laptop.jpg`],
    description: 'HP business laptop', additionalProperty: [{ name: 'Ports', value: 'HDMI 1.4' }],
    offers: [{ url, availability: 'InStock', priceCurrency: 'EGP', price: 29000, ...changes }] };
  return `<link rel="canonical" href="${url}"><h1>${title}</h1><script type="application/ld+json">${JSON.stringify({ '@graph': [node] })}</script>
    <div class="ty-product-block"><form name="product_form_123"><span id="in_stock_info_123">${visibleStock}</span>
    <span id="line_discounted_price_123"><span id="discounted_price_123">${price}</span> EGP</span></form></div>`;
};
const sigmaCatalog = `<div class="card"><div><a href="/en/item?id=hp-250-g10-laptop" data-part="trigger">${title}</a>
  <p class="font-bold">29000 EGP</p></div><a href="/en/item?id=hp-250-g10-laptop"><img src="/photo.jpg"></a></div>`;
const egyptCatalog = `<div class="card"><div><a class="product-title" href="${egyptUrl}">${title}</a></div>
  <span id="line_discounted_price_123"><span id="discounted_price_123">29,000</span> EGP</span></div>`;

beforeEach(clearProductCatalog);
afterEach(() => vi.unstubAllGlobals());

describe('expanded retailer coverage', () => {
  it('parses scoped prices and removes duplicate links to the same Sigma product', () => {
    const rows = parseAdditionalCatalog(sigmaCatalog, sigma);
    expect(rows).toHaveLength(1);
    expect(rankCatalog(rows, args).laptops[0]).toMatchObject({ retailer: 'Sigma Computer', retailerUrl: sigmaUrl, price: 29000 });
    expect(parseAdditionalCatalog(sigmaCatalog.replace('29000 EGP', '29000 USD'), sigma)).toEqual([]);
    expect(parseAdditionalCatalog(`<div>${sigmaCatalog.replace('<p class="font-bold">29000 EGP</p>', '')}<div><p class="font-bold">1000 EGP</p></div></div>`, sigma)).toEqual([]);
  });

  it('reads Egypt Laptop offers and binds visible stock and price to the primary product form', () => {
    expect(parseAdditionalCatalog(egyptCatalog, egypt)).toHaveLength(1);
    expect(parseAdditionalProduct(productPage(egyptUrl), egyptUrl, egypt)).toMatchObject({ _productUrl: egyptUrl, variants: [{ price: 29000, available: true }] });
    const soldOut = productPage(egyptUrl, {}, 'Out of stock') + '<span id="in_stock_info_999">In stock</span>';
    expect(parseAdditionalProduct(soldOut, egyptUrl, egypt)).toBeNull();
    expect(parseAdditionalProduct(productPage(egyptUrl, {}, 'In stock', '30,000'), egyptUrl, egypt)).toBeNull();
    const options = productPage(egyptUrl).replace('</form>', '<select name="product_data[123][product_options][ram]"><option>8GB</option></select></form>');
    expect(parseAdditionalProduct(options, egyptUrl, egypt)).toBeNull();
  });

  it.each([
    { availability: 'OutOfStock' }, { availability: 'PreOrder' }, { availability: undefined },
    { priceCurrency: 'USD' }, { itemCondition: 'https://schema.org/UsedCondition' },
    { url: 'https://unrelated.test/product' }, { price: 0 },
  ])('rejects insufficient or conflicting stock/price/source evidence: %j', changes => {
    expect(parseAdditionalProduct(productPage(sigmaUrl, changes), sigmaUrl, sigma)).toBeNull();
  });

  it('rejects a mismatched canonical identity or structured product name', () => {
    expect(parseAdditionalProduct(productPage(sigmaUrl).replace('canonical" href="' + sigmaUrl, 'canonical" href="https://unrelated.test/'), sigmaUrl, sigma)).toBeNull();
    expect(parseAdditionalProduct(productPage(sigmaUrl).replace(`"name":"${title}"`, '"name":"Another laptop"'), sigmaUrl, sigma)).toBeNull();
  });

  it('normalizes only the known Sigma hostname alias and preserves its product id', () => {
    expect(productUrl(sigmaUrl.replace('sigma-computer.com', 'www.sigma-computer.com'), sigma)).toBe(sigmaUrl);
    for (const bad of [sigmaUrl + '&redirect=https://evil.test/', sigma.origin + '/api/products', sigmaUrl + '&id=another-product', 'https://evil.test/en/item?id=hp-250-g10-laptop']) expect(productUrl(bad, sigma)).toBeNull();
    expect(productUrl(egyptUrl + '?redirect=1', egypt)).toBeNull();
    expect(safeProductImageUrl('https://api.sigma-computer.com/media/aabb-1234', sigma.origin)).toBeTruthy();
    expect(safeProductImageUrl('https://api.sigma-computer.com/admin/secret.jpg', sigma.origin)).toBeNull();
  });

  it('verifies additional retailers with a fresh product HTML request, rejecting newly over-budget listings', async () => {
    let price = 29000;
    const fetcher = vi.fn(async () => new Response(productPage(sigmaUrl, { price })));
    vi.stubGlobal('fetch', fetcher);
    const laptop = rankCatalog(parseAdditionalCatalog(sigmaCatalog, sigma), args).laptops[0];
    expect(await verifyCatalogLaptop(laptop, args)).toMatchObject({ availability: 'in_stock', retailer: 'Sigma Computer', price: 29000 });
    price = 40000;
    expect(await verifyCatalogLaptop(laptop, args)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps Egypt Laptop discovery pages cached and returns partial discovery after one page fails', async () => {
    const fetcher = vi.fn(async (url: string) => url.includes('sort_by=') ? new Response(null, { status: 503 }) : new Response(egyptCatalog));
    vi.stubGlobal('fetch', fetcher);
    expect(await readRetailerCatalog(egypt)).toHaveLength(1);
    expect(await readRetailerCatalog(egypt)).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('reads High End product stock and displayed EGP price without relying on unrelated schema blocks', () => {
    const url = highend.origin + '/gigabyte-gaming-laptop';
    const catalog = `<div id="content"><div class="main-products"><div class="product-layout"><div class="name"><a href="${highend.origin}/LAPTOP/gigabyte-gaming-laptop">${title}</a></div><span class="price-new">29,000 EGP</span></div></div></div>`;
    expect(parseBadrCatalog(catalog, highend)).toHaveLength(1);
    const page = `<link rel="canonical" href="${url}"><h1 class="page-title">${title}</h1><li class="product-stock in-stock"><span>In Stock</span></li>
      <div id="product"><input name="product_id" value="123"></div><div class="product-price-group"><span class="product-price-new">29,000 EGP</span></div>`;
    expect(parseBadrProduct(page, url, highend)).toMatchObject({ _productUrl: url, variants: [{ price: 29000 }] });
    expect(parseBadrProduct(page.replace('In Stock', 'Out Of Stock'), url, highend)).toBeNull();
    expect(parseBadrProduct(page.replace('29,000 EGP', '29,000 USD'), url, highend)).toBeNull();
  });
});
