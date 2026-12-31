import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RETAILERS, productUrl } from '../server/retailers';
import { parseAdditionalCatalog, parseAdditionalProduct, retailerPrice } from '../server/structuredRetailers';
import { clearProductCatalog, rankCatalog, verifyCatalogLaptop } from '../server/productSearch';
import { safeProductImageUrl } from '../services/productImages';

const alfrensia = RETAILERS.find(store => store.id === 'alfrensia')!;
const geeks = RETAILERS.find(store => store.id === 'geeks')!;
const nour = RETAILERS.find(store => store.id === 'elnour')!;
const title = 'HP Laptop Core i5-1235U – 16GB RAM – 512GB SSD';
const url = alfrensia.origin + '/en/product/hp-laptop/';
const nourUrl = nour.origin + '/en/product/hp-laptop/';
const args = { country: 'Egypt', currency: 'EGP', budget: 30000, primaryUse: 'IDEs', specificNeeds: '16GB RAM' };
const schema = (target: string, change = {}) => `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'Product', '@id': target + '#product', url: target,
  name: title.replace(/–/g, '-'), image: `${new URL(target).origin}/photo.jpg`, offers: [{ url: target, price: 24999, priceCurrency: 'EGP', availability: 'https://schema.org/InStock', ...change }] }] })}</script>`;
const wooPage = (change = {}, stock = 'In stock', price = '24,999 EGP', options = '') => `<link rel="canonical" href="${url}"><div id="product-123" class="product product-type-simple instock"><div class="summary"><h1>${title}</h1><p class="stock in-stock">${stock}</p><p class="price"><span class="amount">${price}</span></p><form class="cart">${options}<button class="single_add_to_cart_button">Add to cart</button></form></div></div>${schema(url, change)}`;
const wooCatalog = (classes = 'instock product-type-simple', price = '24,999 EGP') => `<div class="products"><div class="product type-product ${classes}"><h2 class="woocommerce-loop-product__title"><a href="${url}">${title}</a></h2><span class="price"><span class="amount">${price}</span></span></div></div>`;
const nourPage = (changes = {}, disabled = '', price = '24.999,00 EGP') => `<link rel="canonical" href="${nourUrl}"><section><h1>${title}</h1><div><span class="text-brand-600">${price}</span></div><button data-testid="pdp-add-to-cart" ${disabled}>Add to cart</button></section>${schema(nourUrl, changes)}`;

beforeEach(clearProductCatalog);
afterEach(() => vi.unstubAllGlobals());

describe('third additional retailer group', () => {
  it('reads only in-stock simple WooCommerce laptops, excluding ranges and sold-out cards', () => {
    const products = parseAdditionalCatalog(wooCatalog(), alfrensia);
    expect(products).toHaveLength(1);
    expect(rankCatalog(products, args).laptops[0]).toMatchObject({ retailer: 'Alfrensia', retailerUrl: url, price: 24999 });
    expect(rankCatalog([{ ...products[0], title: 'ASUS AIO V440VAT-WLC17W 16GB RAM 512GB SSD' }], args).laptops).toEqual([]);
    for (const condition of ['Renewed', 'Pre-Owned', 'Open Box', 'Refurbished']) {
      expect(rankCatalog([{ ...products[0], title: `${title} (${condition})` }], args).laptops).toEqual([]);
    }
    expect(parseAdditionalCatalog(wooCatalog('outofstock product-type-simple'), alfrensia)).toEqual([]);
    expect(parseAdditionalCatalog(wooCatalog('instock product-type-variable'), alfrensia)).toEqual([]);
    expect(parseAdditionalCatalog(wooCatalog('instock product-type-simple', '0 EGP'), alfrensia)).toEqual([]);
  });

  it('matches exact canonical offers, allows only the product schema fragment and normalizes title punctuation', () => {
    expect(parseAdditionalProduct(wooPage(), url, alfrensia)).toMatchObject({ _productUrl: url, variants: [{ price: 24999 }] });
    expect(parseAdditionalProduct(wooPage().replace(url + '#product', url + '#another-product'), url, alfrensia)).toBeNull();
    expect(parseAdditionalProduct(wooPage().replace('product-type-simple', 'product-type-variable'), url, alfrensia)).toBeNull();
  });

  it.each([
    [{ availability: 'https://schema.org/OutOfStock' }, 'In stock', '24,999 EGP'],
    [{}, 'Out of stock', '24,999 EGP'],
    [{}, 'In stock', '25,999 EGP'],
    [{ priceCurrency: 'USD' }, 'In stock', '24,999 EGP'],
    [{ price: 0 }, 'In stock', '24,999 EGP'],
  ])('rejects unconfirmed stock, price and currency (%j)', (offer, stock, price) => {
    expect(parseAdditionalProduct(wooPage(offer, stock, price), url, alfrensia)).toBeNull();
  });

  it('refuses unresolved variant selectors or a disabled purchase control', () => {
    expect(parseAdditionalProduct(wooPage({}, 'In stock', '24,999 EGP', '<select name="attribute_ram"><option>8GB</option></select>'), url, alfrensia)).toBeNull();
    expect(parseAdditionalProduct(wooPage().replace('class="single_add_to_cart_button"', 'class="single_add_to_cart_button" disabled'), url, alfrensia)).toBeNull();
  });

  it.each([['24.999,00 EGP', 24999], ['24,999.50 EGP', 24999.5], ['24999,50 EGP', 24999.5], ['24999 EGP', 24999]])('reads local price formatting %s', (input, expected) => {
    expect(retailerPrice(input)).toBe(expected);
  });

  it('reads El Nour prices and confirms product offers against the actual purchase control', () => {
    const catalogue = `<article><h3><a href="${nourUrl}">${title}</a></h3><div><span class="text-brand-600">24.999,00 EGP</span></div></article>`;
    expect(parseAdditionalCatalog(catalogue, nour)).toHaveLength(1);
    expect(parseAdditionalProduct(nourPage(), nourUrl, nour)).toMatchObject({ variants: [{ price: 24999 }] });
    expect(parseAdditionalProduct(nourPage({}, 'disabled'), nourUrl, nour)).toBeNull();
    expect(parseAdditionalProduct(nourPage({}, '', '24.499,00 EGP'), nourUrl, nour)).toBeNull();
  });

  it('preserves only known product paths and the observed Geeks image CDN', () => {
    expect(productUrl(geeks.origin + '/product/hp-laptop/', geeks)).toBeTruthy();
    for (const bad of [url + '?add-to-cart=123', url + '#anything', alfrensia.origin + '/en/product-category/laptops/', 'https://evil.test/en/product/hp/']) expect(productUrl(bad, alfrensia)).toBeNull();
    expect(safeProductImageUrl('https://bunny-wp-pullzone-ekicvdt3ci.b-cdn.net/wp-content/uploads/hp.jpg', geeks.origin)).toBeTruthy();
    expect(safeProductImageUrl('https://unrelated.b-cdn.net/wp-content/uploads/hp.jpg', geeks.origin)).toBeNull();
  });

  it('verifies fresh stock and price without an additional model call', async () => {
    let stock = 'In stock';
    const fetcher = vi.fn(async () => new Response(wooPage({}, stock)));
    vi.stubGlobal('fetch', fetcher);
    const laptop = rankCatalog(parseAdditionalCatalog(wooCatalog(), alfrensia), args).laptops[0];
    expect(await verifyCatalogLaptop(laptop, args)).toMatchObject({ availability: 'in_stock', retailer: 'Alfrensia' });
    stock = 'Out of stock';
    expect(await verifyCatalogLaptop(laptop, args)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
