import { parse, type HTMLElement } from 'node-html-parser';
import { productUrl, type Retailer } from './retailers';

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const numericPrice = (text: string) => Number(text.replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0]);
const schemaType = (value: unknown) => typeof value === 'string' ? value.replace(/^https?:\/\/schema.org\//, '').replace(/\/$/, '') : '';
const comparableTitle = (value: string) => clean(parse(value).text).replace(/[–—−]/g, '-').replace(/''|[“”″]/g, '"').toLowerCase();

/** Supports the comma decimals used by El Nour, as well as normal EGP prices. */
export function retailerPrice(text: string): number {
  const value = text.replace(/[\u2066-\u2069\s]/g, '').match(/\d[\d.,]*/)?.[0] ?? '';
  if (/^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(value)) return Number(value.replace(/\./g, '').replace(',', '.'));
  if (/^\d+,\d{2}$/.test(value)) return Number(value.replace(',', '.'));
  return Number(value.replace(/,/g, ''));
}

function normalizedProduct(retailer: Retailer, url: string, title: string, price: number, description = '', images: any[] = []) {
  return { _storeId: retailer.id, _productUrl: url, handle: new URL(url).searchParams.get('id') ?? new URL(url).pathname.split('/').filter(Boolean).at(-1)?.replace(/\.html$/, ''),
    title: clean(title), product_type: 'Laptops', body_html: description,
    // Single listing identity, not a selectable hardware variant.
    variants: [{ id: 1, price, available: true }], images };
}

export function parseAdditionalCatalog(html: string, retailer: Retailer): any[] {
  const root = parse(html);
  const seen = new Set<string>();
  if (retailer.kind === 'prestashop') return root.querySelectorAll('#js-product-list article.product-miniature').flatMap(card => {
    const link = card.querySelector('.product-title a');
    const url = productUrl(link?.getAttribute('href'), retailer);
    const priceText = card.querySelector('.product-price-and-shipping .price')?.text ?? '';
    const title = clean(link?.text ?? '');
    const price = retailerPrice(priceText);
    if (!url || seen.has(url) || title.length < 12 || !/EGP/.test(priceText) || !Number.isFinite(price) || price < 1000) return [];
    seen.add(url);
    return [normalizedProduct(retailer, url, title, price)];
  });
  if (retailer.kind === 'woocommerce' || retailer.kind === 'elnour') {
    const cards = root.querySelectorAll(retailer.kind === 'elnour' ? 'article' : '.products .product.type-product');
    return cards.flatMap(card => {
      if (retailer.kind === 'woocommerce' && (!card.classList.contains('instock') || card.classList.contains('outofstock') || card.classList.contains('product-type-variable'))) return [];
      const anchor = card.querySelector(retailer.kind === 'elnour' ? 'h3 a' : '.woocommerce-loop-product__title a, a.woocommerce-LoopProduct-link, a.product-loop-title');
      const url = productUrl(anchor?.getAttribute('href'), retailer);
      const title = clean((retailer.kind === 'elnour' ? anchor?.text : card.querySelector('.woocommerce-loop-product__title')?.text) ?? '');
      const priceText = retailer.kind === 'elnour' ? card.querySelector('span.text-brand-600')?.text ?? ''
        : card.querySelector('.price ins .amount, .price > .amount')?.text ?? '';
      const price = retailerPrice(priceText);
      if (!url || seen.has(url) || title.length < 12 || !/EGP/.test(priceText) || !Number.isFinite(price) || price < 1000) return [];
      seen.add(url);
      return [normalizedProduct(retailer, url, title, price)];
    });
  }
  const anchors = retailer.kind === 'sigma' ? root.querySelectorAll('a[href^="/en/item?id="]') : root.querySelectorAll('a.product-title');
  return anchors.flatMap(anchor => {
    const url = productUrl(anchor.getAttribute('href'), retailer);
    const title = clean(anchor.text);
    if (!url || seen.has(url) || title.length < 12) return [];
    let container = anchor.parentNode;
    // Stay inside this product card. Never use another card's price.
    let levels = 0;
    while (container && !container.querySelector(retailer.kind === 'sigma' ? 'p.font-bold' : '[id^="discounted_price_"]')) {
      if (retailer.kind === 'sigma' || ++levels > 2) return [];
      if (container.tagName === 'FORM' || container.tagName === 'BODY' || container.tagName === 'HTML') return [];
      container = container.parentNode;
    }
    if (!container || container.querySelectorAll(retailer.kind === 'sigma' ? 'a[data-part="trigger"]' : 'a.product-title').length > 1) return [];
    const priceText = retailer.kind === 'sigma' ? container.querySelector('p.font-bold')?.text ?? '' : container.querySelector('[id^="line_discounted_price_"]')?.text ?? '';
    const price = numericPrice(priceText);
    if (!/EGP/.test(priceText) || !Number.isFinite(price) || price < 1000) return [];
    seen.add(url);
    return [normalizedProduct(retailer, url, title, price)];
  });
}

function structuredProducts(root: HTMLElement): any[] {
  const products: any[] = [];
  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if ([node['@type']].flat().some(type => schemaType(type) === 'Product')) products.push(node);
    if (node['@graph']) visit(node['@graph']);
  };
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try { visit(JSON.parse(script.rawText)); } catch { /* Ignore broken structured blocks. */ }
  }
  return products;
}

export function parseAdditionalProduct(html: string, expectedUrl: string, retailer: Retailer): any | null {
  if (productUrl(expectedUrl, retailer) !== expectedUrl) return null;
  const root = parse(html);
  if (productUrl(root.querySelector('link[rel="canonical"]')?.getAttribute('href'), retailer) !== expectedUrl) return null;
  const title = clean(root.querySelector('h1')?.text ?? '');
  if (!title) return null;
  const matched = structuredProducts(root).filter(product => {
    const offers = [product.offers].flat().filter(Boolean);
    return offers.length && offers.every(offer => productUrl(offer.url, retailer) === expectedUrl)
      && (!product.url || productUrl(product.url, retailer) === expectedUrl)
      && (!product['@id'] || productUrl(String(product['@id']).replace(/#product$/, ''), retailer) === expectedUrl)
      && comparableTitle(product.name ?? '') === comparableTitle(title);
  });
  const offers = matched.flatMap(product => [product.offers].flat()).map(offer => {
    if (retailer.id !== 'hankerz' || offer.price !== undefined || offer.priceCurrency !== undefined) return offer;
    const prices = [offer.priceSpecification].flat().filter(Boolean);
    // Hankerz exposes the amount inside UnitPriceSpecification, not Offer.
    if (!prices.length || prices.some(item => schemaType(item['@type']) !== 'UnitPriceSpecification'
      || item.priceCurrency !== 'EGP' || Number(item.price) !== Number(prices[0].price))) return offer;
    return { ...offer, price: prices[0].price, priceCurrency: prices[0].priceCurrency };
  });
  if (!offers.length || offers.some(offer => schemaType(offer.availability) !== 'InStock' || offer.priceCurrency !== 'EGP'
    || !Number.isFinite(Number(offer.price)) || Number(offer.price) < 1000
    || (offer.itemCondition && schemaType(offer.itemCondition) !== 'NewCondition'))
    || new Set(offers.map(offer => Number(offer.price))).size !== 1) return null;
  const price = Number(offers[0].price);
  if (retailer.kind === 'woocommerce') {
    const product = root.querySelector('div.product[id^="product-"]');
    const summary = product?.querySelector('.summary');
    if (!product || !summary || !product.classList.contains('product-type-simple') || product.classList.contains('outofstock')
      || !product.classList.contains('instock')
      || clean(summary.querySelector(retailer.id === 'hankerz' ? '.stock' : '.stock.in-stock')?.text ?? '').toLowerCase() !== 'in stock'
      || summary.querySelector('form.variations_form, select[name^="attribute_"], input[name^="attribute_"]')) return null;
    const priceText = summary.querySelector('p.price ins .amount, p.price > .amount')?.text ?? '';
    if (!/EGP/.test(priceText) || retailerPrice(priceText) !== price) return null;
    const cart = summary.querySelector('button.single_add_to_cart_button');
    if (!cart || cart.hasAttribute('disabled') || cart.classList.contains('disabled')) return null;
  }
  if (retailer.kind === 'elnour') {
    const detail = root.querySelector('h1')?.parentNode;
    const cart = detail?.querySelector('[data-testid="pdp-add-to-cart"]');
    const priceText = detail?.querySelector('span.text-brand-600')?.text ?? '';
    if (!cart || cart.hasAttribute('disabled') || cart.getAttribute('aria-disabled') === 'true'
      || clean(cart.text).toLowerCase() !== 'add to cart' || detail?.querySelector('select[name^="attribute"], [data-testid="variant-selector"]')
      || !/EGP/.test(priceText) || retailerPrice(priceText) !== price) return null;
  }
  if (retailer.kind === 'cscart') {
    // Scope to the primary product form, excluding recommended products below it.
    const block = root.querySelector('.ty-product-block');
    const form = block?.querySelector('form[name^="product_form_"]');
    const id = form?.getAttribute('name')?.match(/^product_form_(\d+)$/)?.[1];
    if (!block || !form || !id || clean(form.querySelector(`#in_stock_info_${id}`)?.text ?? '').toLowerCase() !== 'in stock'
      || form.querySelector('select[name^="product_data"][name*="product_options"], input[name^="product_data"][name*="product_options"]')) return null;
    const visiblePrice = form.querySelector(`#line_discounted_price_${id}`)?.text ?? '';
    if (!/EGP/.test(visiblePrice) || numericPrice(visiblePrice) !== price) return null;
  }
  if (retailer.kind === 'prestashop') {
    let detail: any;
    try { detail = JSON.parse(root.querySelector('#product-details')?.getAttribute('data-product') ?? ''); } catch { return null; }
    const id = new URL(expectedUrl).pathname.match(/\/laptop\/(\d+)-/)?.[1];
    const form = root.querySelector('#add-to-cart-or-refresh');
    const cart = form?.querySelector('button[data-button-action="add-to-cart"]');
    const visible = form?.querySelector('.current-price-display')?.text ?? '';
    const attributes: any[] = Object.values(detail.attributes ?? {});
    const groups = form?.querySelectorAll('.product-variants-item') ?? [];
    // Payment choice is allowed only when the selected configuration is cash.
    // Hardware selectors remain unresolved and must never share another price.
    if (!id || String(detail.id_product) !== id || form?.querySelector('input[name="id_product"]')?.getAttribute('value') !== id
      || comparableTitle(detail.name ?? '') !== comparableTitle(title) || detail.condition !== 'new'
      || detail.availability !== 'available' || Number(detail.quantity) <= 0 || !Number.isFinite(Number(detail.quantity))
      || Number(detail.allow_oosp) !== 0 || Number(detail.available_for_order) !== 1
      || Number(detail.price_amount) !== price || !/EGP/.test(visible) || retailerPrice(visible) !== price
      || attributes.length !== 1 || attributes[0].group !== 'Payment Plan' || attributes[0].name !== 'Cash'
      || String(attributes[0].id_attribute) !== '72' || groups.length !== 1
      || clean(groups[0].querySelector('.control-label')?.text ?? '') !== 'Payment Plan'
      || groups[0].querySelectorAll('input[checked]').length !== 1
      || groups[0].querySelector('input[checked]')?.getAttribute('value') !== '72'
      || !cart || cart.hasAttribute('disabled') || cart.classList.contains('disabled')) return null;
  }
  const description = matched.map(product => [product.description ?? '', ...(product.additionalProperty ?? []).map((property: any) => `${property.name}: ${property.value}`)].join(' ')).join(' ')
    + (retailer.kind === 'woocommerce' ? ` ${root.querySelector('#tab-description')?.text ?? ''} ${root.querySelector('.woocommerce-product-attributes')?.text ?? ''}` : '');
  if (/\b(?:pre[- ]?order|back[- ]?order|refurbished|renewed|pre[- ]?owned|open[- ]?box|used)\b|طلب\s*مسبق|مستعمل|مجدد/i.test(`${title} ${matched.map(product => product.category ?? '').join(' ')}`)) return null;
  const images = matched.flatMap(product => [product.image].flat()).filter(Boolean).map(image => typeof image === 'string' ? { src: image } : image);
  if (retailer.kind === 'woocommerce') root.querySelectorAll('.woocommerce-product-gallery__image img').forEach(image => images.push({ src: image.getAttribute('data-large_image') ?? image.getAttribute('src'), alt: image.getAttribute('alt') }));
  return normalizedProduct(retailer, expectedUrl, title, price, description, images);
}
