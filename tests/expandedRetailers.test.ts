import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RETAILERS, productUrl } from '../server/retailers';
import { fetchRetailerText, readRetailerCatalog, shopifyProductType } from '../server/retailerCatalog';
import { parseAdditionalCatalog, parseAdditionalProduct } from '../server/structuredRetailers';
import { clearProductCatalog, rankCatalog, verifyCatalogLaptop } from '../server/productSearch';

const dream = RETAILERS.find(store => store.id === 'dream2000')!;
const hankerz = RETAILERS.find(store => store.id === 'hankerz')!;
const compu = RETAILERS.find(store => store.id === 'compuscience')!;
const title = 'HP Laptop Intel Core i5-1235U 16GB RAM 512GB SSD 15.6" FHD';
const compuUrl = compu.origin + '/en/laptop/5079-hp-laptop.html';
const cashUrl = compu.origin + '/en/laptop/5079-4538-hp-laptop.html#/72-payment_plan-cash';
const hankerzUrl = hankerz.origin + '/product/hp-laptop';
const args = { country: 'Egypt', currency: 'EGP', budget: 40000, primaryUse: 'IDEs', specificNeeds: '16GB RAM' };
const offer = (url: string) => ({ url, price: 29000, priceCurrency: 'EGP', availability: 'https://schema.org/InStock' });
const schema = (url: string, offers = offer(url)) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: title.replace('"', '&quot;'), image: compu.origin + '/hp.jpg', offers })}</script>`;
const attribute = { id_attribute: '72', group: 'Payment Plan', name: 'Cash' };
const compuPage = (change = {}, extra = '') => {
  const detail = { id_product: 5079, name: title, condition: 'new', availability: 'available', quantity: 2, allow_oosp: 0,
    available_for_order: '1', price_amount: 29000, attributes: { 6: attribute }, ...change };
  return `<link rel="canonical" href="${compuUrl}"><h1>${title}</h1>${schema(cashUrl)}
    <div id="product-details" data-product='${JSON.stringify(detail).replace(/"/g, '&quot;')}'></div>
    <form id="add-to-cart-or-refresh"><input name="id_product" value="5079"><span class="current-price-display">29,000 EGP</span>
    <div class="product-variants"><div class="product-variants-item"><div class="control-label">Payment Plan</div><input checked value="72"></div>${extra}</div>
    <button data-button-action="add-to-cart">Add to cart</button></form>`;
};
const hankerzPage = (prices: any[] = [{ '@type': 'UnitPriceSpecification', price: '29000', priceCurrency: 'EGP' }]) => {
  const offers: any = { ...offer(hankerzUrl), priceSpecification: prices }; delete offers.price; delete offers.priceCurrency;
  return `<link rel="canonical" href="${hankerzUrl}"><h1>${title.replace('"', '”')}</h1>${schema(hankerzUrl, offers)}
    <div class="product instock product-type-simple" id="product-123"><div class="summary"><span class="stock">In stock</span>
    <p class="price"><span class="amount">29,000 EGP</span></p><button class="single_add_to_cart_button">Add to cart</button></div></div>`;
};

beforeEach(clearProductCatalog);
afterEach(() => vi.unstubAllGlobals());

describe('Dream 2000, Hankerz and CompuScience', () => {
  it('requires the explicit Dream laptop collection tag when its type is missing', async () => {
    expect(shopifyProductType({ tags: ['collection:laptop'] }, dream)).toBe('Laptops');
    expect(shopifyProductType({ tags: ['collection:laptop-bags'] }, dream)).toBe('');
    expect(shopifyProductType({ tags: ['collection:laptop'], type: 'Accessories' }, dream)).toBe('Accessories');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ products: [{ title, handle: 'hp-laptop', tags: ['collection:laptop'], variants: [{ id: 123, price: '29000', available: true }] }] })));
    expect(rankCatalog(await readRetailerCatalog(dream), args).laptops[0]).toMatchObject({ retailer: 'Dream 2000', price: 29000 });
  });

  it('checks Dream stock and collection identity again on the fresh variant response', async () => {
    let tags = ['collection:laptop'];
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'HEAD'
      ? new Response(null, { headers: { 'Content-Type': 'text/html' } })
      : Response.json({ title, handle: 'hp-laptop', url: '/products/hp-laptop', tags, type: '', available: true,
        variants: [{ id: 123, price: 2900000, available: true }] }));
    vi.stubGlobal('fetch', fetcher);
    const laptop = rankCatalog([{ _storeId: dream.id, title, handle: 'hp-laptop', product_type: 'Laptops', variants: [{ id: 123, price: 29000, available: true }] }], args).laptops[0];
    expect(await verifyCatalogLaptop(laptop, args)).toMatchObject({ price: 29000, availability: 'in_stock' });
    tags = ['collection:laptop-bags'];
    expect(await verifyCatalogLaptop(laptop, args)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('uses the matching response format on public catalogue and product routes', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => new Response('ok')); vi.stubGlobal('fetch', fetcher);
    await fetchRetailerText(compuUrl);
    await fetchRetailerText(dream.origin + '/collections/laptop/products.json?limit=250&page=1');
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({ Accept: 'text/html' });
    expect(fetcher.mock.calls[1][1]?.headers).toEqual({ Accept: 'application/json' });
  });

  it('reads Hankerz product links and nested EGP prices, including title quote formatting', () => {
    const catalog = `<div class="products"><li class="product type-product instock product-type-simple"><a class="product-loop-title" href="${hankerzUrl}"><h3 class="woocommerce-loop-product__title">${title}</h3></a><span class="price"><span class="amount">29,000 EGP</span></span></li></div>`;
    expect(rankCatalog(parseAdditionalCatalog(catalog, hankerz), args).laptops[0].retailerUrl).toBe(hankerzUrl);
    expect(parseAdditionalProduct(hankerzPage(), hankerzUrl, hankerz)?.variants[0].price).toBe(29000);
    expect(parseAdditionalProduct(hankerzPage().replace('>In stock<', '>Out of stock<'), hankerzUrl, hankerz)).toBeNull();
    expect(parseAdditionalProduct(hankerzPage().replace('product instock', 'product outofstock'), hankerzUrl, hankerz)).toBeNull();
  });

  it.each([
    [], [{ '@type': 'UnitPriceSpecification', price: 29000, priceCurrency: 'USD' }],
    [{ '@type': 'UnitPriceSpecification', price: 29000, priceCurrency: 'EGP' }, { '@type': 'UnitPriceSpecification', price: 30000, priceCurrency: 'EGP' }],
  ].map(prices => ({ prices })))('rejects missing or inconsistent Hankerz price evidence (%j)', ({ prices }) => {
    expect(parseAdditionalProduct(hankerzPage(prices), hankerzUrl, hankerz)).toBeNull();
  });

  it('reads only CompuScience category cards and confirms cash price, stock and canonical identity', () => {
    const card = `<article class="product-miniature"><p class="product-title"><a href="${cashUrl}">${title}</a></p><div class="product-price-and-shipping"><span class="price">29,000 EGP</span></div></article>`;
    const products = parseAdditionalCatalog(`${card}<div id="js-product-list">${card}${card}</div>`, compu);
    expect(products).toHaveLength(1);
    expect(rankCatalog(products, args).laptops[0]).toMatchObject({ retailerUrl: compuUrl, price: 29000 });
    expect(parseAdditionalProduct(compuPage(), compuUrl, compu)?.variants[0].price).toBe(29000);
    for (const bad of [cashUrl.replace('cash', 'installment'), cashUrl.replace('/laptop/', '/processors/'), compuUrl + '?order=price', compuUrl.replace(compu.origin, 'https://evil.test')]) expect(productUrl(bad, compu)).toBeNull();
  });

  it.each([{ quantity: 0 }, { quantity: -1 }, { quantity: null }, { allow_oosp: 1 }, { condition: 'used' },
    { availability: 'unavailable' }, { available_for_order: 0 }, { price_amount: 31000 }, { id_product: 111 },
    { attributes: { 6: { ...attribute, name: 'Installment', id_attribute: '70' } } },
    { attributes: { 6: attribute, 7: { group: 'RAM', name: '8GB' } } },
  ])('excludes unresolved, unavailable or inconsistent CompuScience configurations (%j)', change => {
    expect(parseAdditionalProduct(compuPage(change), compuUrl, compu)).toBeNull();
  });

  it('refuses extra hardware selectors, disabled controls and conflicting visible prices', () => {
    expect(parseAdditionalProduct(compuPage({}, '<div class="product-variants-item"><select><option>8GB</option></select></div>'), compuUrl, compu)).toBeNull();
    expect(parseAdditionalProduct(compuPage().replace('data-button-action="add-to-cart"', 'disabled data-button-action="add-to-cart"'), compuUrl, compu)).toBeNull();
    expect(parseAdditionalProduct(compuPage().replace('29,000 EGP', '30,000 EGP'), compuUrl, compu)).toBeNull();
  });
});
