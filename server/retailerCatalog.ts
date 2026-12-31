import { parse } from 'node-html-parser';
import { RequestCache } from '../services/requestCache';
import { RETAILERS, productUrl, type Retailer } from './retailers';
import { parseAdditionalCatalog } from './structuredRetailers';
export { RETAILERS, productUrl, type Retailer } from './retailers';

const catalogs = new RequestCache<any[]>(10 * 60_000, RETAILERS.length);
export const clearRetailerCatalogs = () => catalogs.clear();

/** Dream's public laptop collection leaves Shopify's type empty. Require its
 * explicit collection tag on both discovery and the fresh product response. */
export function shopifyProductType(product: any, retailer: Retailer): string {
  const tags = Array.isArray(product.tags) ? product.tags : String(product.tags ?? '').split(',').map((tag: string) => tag.trim());
  return retailer.id === 'dream2000' && !product.product_type && !product.type && tags.includes('collection:laptop')
    ? 'Laptops' : product.product_type ?? product.type ?? '';
}

export async function fetchRetailerText(url: string, timeout = 10_000, maxSize = 3_000_000): Promise<string> {
  // Some storefronts return an empty 200 when JSON is preferred on an HTML route.
  const accept = new URL(url).pathname.endsWith('.json') ? 'application/json' : 'text/html';
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(1, timeout)), cache: 'no-store', headers: { Accept: accept } });
  if (!response.ok || (response.url && response.url !== url)) throw new Error('Retailer response unavailable or redirected');
  const body = await response.text();
  if (body.length > maxSize) throw new Error('Retailer response too large');
  return body;
}

export function parseBadrCatalog(html: string, retailer: Retailer = RETAILERS[2]): any[] {
  const root = parse(html);
  return root.querySelectorAll('#content .main-products .product-layout').flatMap(card => {
    const link = card.querySelector('.name a');
    const url = productUrl(link?.getAttribute('href'), retailer);
    const title = link?.text.trim() ?? '';
    const priceText = card.querySelector('.price-new, .price-normal')?.text ?? '';
    const price = Number(priceText.replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0]);
    const id = card.getAttribute('data-product-id') ?? card.querySelector('input[name="product_id"]')?.getAttribute('value')
      ?? (retailer.id === 'highend' ? '1' : undefined);
    const laptopTitle = /\blaptop\b/i.test(title) || (retailer.id === 'highend' && /\b(?:GIGABYTE|ASUS|HP|Dell|Lenovo|MSI|Acer)\b/i.test(title) && /Core\s*i[3579]|Ryzen\s*[3579]/i.test(title));
    if (!url || !laptopTitle || !/EGP/i.test(priceText) || !price || !/^\d+$/.test(id ?? '')) return [];
    return [{ _storeId: retailer.id, _productUrl: url, title, handle: new URL(url).pathname.slice(1), product_type: 'Laptops',
      body_html: card.querySelector('.description')?.text ?? '',
      // This is a discovery hint only. Product-page stock is mandatory below.
      variants: [{ id, price, available: true }], images: [] }];
  });
}

export function parseBadrProduct(html: string, expectedUrl: string, retailer: Retailer = RETAILERS[2]): any | null {
  if (productUrl(expectedUrl, retailer) !== expectedUrl) return null;
  const root = parse(html);
  if (productUrl(root.querySelector('link[rel="canonical"]')?.getAttribute('href'), retailer) !== expectedUrl
    || root.querySelector('.product-stock.in-stock span')?.text.trim().toLowerCase() !== 'in stock'
    || root.querySelector('#product select[name^="option"], #product input[name^="option"]')) return null;
  const products: any[] = [];
  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if ([node['@type']].flat().includes('Product')) products.push(node);
    if (node['@graph']) visit(node['@graph']);
  };
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try { visit(JSON.parse(script.rawText)); } catch { /* A malformed block is not evidence. */ }
  }
  const matched = products.filter(product => productUrl(product.url ?? product.offers?.url, retailer) === expectedUrl);
  const offers = matched.flatMap(product => [product.offers].flat()).filter(Boolean);
  if (!offers.length && retailer.id === 'highend') {
    const priceText = root.querySelector('.product-price-group .product-price-new, .product-price-group .product-price')?.text ?? '';
    const price = Number(priceText.replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0]);
    if (!/EGP/.test(priceText) || !Number.isFinite(price) || price < 1000) return null;
    offers.push({ url: expectedUrl, price, priceCurrency: 'EGP', availability: 'https://schema.org/InStock' });
  }
  if (!offers.length || offers.some(offer => productUrl(offer.url, retailer) !== expectedUrl
    || !/^https?:\/\/schema\.org\/InStock$/.test(offer.availability ?? '') || offer.priceCurrency !== 'EGP'
    || !Number.isFinite(Number(offer.price)) || Number(offer.price) < 1000
    || (offer.itemCondition && !/\/NewCondition$/.test(offer.itemCondition)))) return null;
  if (new Set(offers.map(offer => Number(offer.price))).size !== 1) return null;
  const title = root.querySelector('h1.page-title, #content h1')?.text.trim() ?? '';
  const id = root.querySelector('#product input[name="product_id"]')?.getAttribute('value');
  if ((!/\blaptop\b/i.test(title) && !(retailer.id === 'highend' && /Core\s*i[3579]|Ryzen\s*[3579]/i.test(title))) || !/^\d+$/.test(id ?? '')) return null;
  const images = matched.flatMap(product => [product.image].flat()).filter(Boolean).map(image => typeof image === 'string' ? { src: image } : image);
  root.querySelectorAll('.product-image img').forEach(image => images.push({ src: image.getAttribute('data-largeimg') ?? image.getAttribute('src'), alt: image.getAttribute('alt') }));
  return { _storeId: retailer.id, _productUrl: expectedUrl, title, handle: new URL(expectedUrl).pathname.slice(1), product_type: 'Laptops',
    body_html: root.querySelector('#tab-description')?.innerHTML ?? matched.map(product => product.description ?? '').join(' '),
    variants: [{ id, price: Number(offers[0].price), available: true }], images };
}

export async function readRetailerCatalog(retailer: Retailer): Promise<any[]> {
  return catalogs.get(retailer.id, async () => {
    if (retailer.kind !== 'shopify') {
      const pages = await Promise.allSettled((retailer.catalogPaths ?? []).map(async path => {
        const html = await fetchRetailerText(`${retailer.origin}${path}`);
        return retailer.kind === 'html' ? parseBadrCatalog(html, retailer) : parseAdditionalCatalog(html, retailer);
      }));
      const products = pages.flatMap(page => page.status === 'fulfilled' ? page.value : []);
      if (!products.length) throw new Error('Unreadable retailer category');
      return products;
    }
    const pages = await Promise.allSettled(Array.from({ length: retailer.pages }, async (_, index) => {
      const body = JSON.parse(await fetchRetailerText(`${retailer.origin}/collections/${retailer.collection}/products.json?limit=250&page=${index + 1}`));
      if (!Array.isArray(body.products)) throw new Error('Unreadable retailer catalogue');
      return body.products.map((product: any) => ({ ...product, product_type: shopifyProductType(product, retailer), _storeId: retailer.id }));
    }));
    const products = pages.flatMap(page => page.status === 'fulfilled' ? page.value : []);
    if (!products.length && pages.every(page => page.status === 'rejected')) throw new Error('Retailer unavailable');
    return products;
  });
}
