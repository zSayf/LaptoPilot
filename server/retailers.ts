export interface Retailer {
  id: string;
  name: string;
  origin: string;
  kind: 'shopify' | 'html' | 'sigma' | 'cscart' | 'woocommerce' | 'elnour' | 'prestashop';
  collection?: string;
  pages?: number;
  catalogPaths?: readonly string[];
}

export const RETAILERS: readonly Retailer[] = [
  { id: 'compumarts', name: 'Compumarts', origin: 'https://www.compumarts.com', kind: 'shopify', collection: 'laptop', pages: 4 },
  { id: 'kimo', name: 'Kimo Store', origin: 'https://kimostore.net', kind: 'shopify', collection: 'laptops', pages: 1 },
  { id: 'elbadr', name: 'El Badr Group', origin: 'https://elbadrgroupeg.store', kind: 'html', catalogPaths: ['/index.php?route=product/category&path=61&limit=100'] },
  { id: 'sigma', name: 'Sigma Computer', origin: 'https://sigma-computer.com', kind: 'sigma', catalogPaths: ['/en/search?filters=%7B%22category_id%22%3A%5B%229f5039de-5c80-46f3-9fe4-6e8f94189b8c%22%5D%7D'] },
  { id: 'egyptlaptop', name: 'Egypt Laptop', origin: 'https://egyptlaptop.com', kind: 'cscart', catalogPaths: ['/laptops/laptops-and-notebooks', '/laptops/laptops-and-notebooks/?sort_by=price&sort_order=asc'] },
  { id: 'highend', name: 'High End Stores', origin: 'https://highendstore.net', kind: 'html', catalogPaths: ['/LAPTOP?limit=100'] },
  { id: 'alfrensia', name: 'Alfrensia', origin: 'https://alfrensia.com', kind: 'woocommerce', catalogPaths: ['/en/product-category/laptops/', '/en/product-category/laptops/page/2/'] },
  { id: 'geeks', name: 'Geeks Store', origin: 'https://geeksstoreeg.com', kind: 'woocommerce', catalogPaths: ['/product-category/laptops/', '/product-category/laptops/page/2/'] },
  { id: 'elnour', name: 'El Nour Tech', origin: 'https://elnour-tech.com', kind: 'elnour', catalogPaths: ['/en/product-category/laptops/', '/en/product-category/laptops/page/2/'] },
  { id: 'dream2000', name: 'Dream 2000', origin: 'https://dream2000.com', kind: 'shopify', collection: 'laptop', pages: 1 },
  { id: 'hankerz', name: 'Hankerz', origin: 'https://hankerz.com.eg', kind: 'woocommerce', catalogPaths: ['/product-category/laptops', '/product-category/laptops/page/2'] },
  { id: 'compuscience', name: 'CompuScience', origin: 'https://compuscience.com.eg', kind: 'prestashop', catalogPaths: ['/en/11-laptop', '/en/11-laptop?page=2'] },
];

/** Only the known retailer's product routes can become purchase links. */
export function productUrl(raw: unknown, retailer: Retailer): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw, retailer.origin);
    if (retailer.id === 'sigma' && url.hostname === 'www.sigma-computer.com') url.hostname = 'sigma-computer.com';
    if (url.origin !== retailer.origin || url.username || url.password) return null;
    if (retailer.kind === 'prestashop') {
      // Only the observed cash-payment anchor can be collapsed to its canonical product.
      if (!/^\/en\/laptop\/\d+-(?:\d+-)?[a-z][\w-]*\.html$/.test(url.pathname) || url.search
        || (url.hash && url.hash !== '#/72-payment_plan-cash')) return null;
      url.pathname = url.pathname.replace(/(\/laptop\/\d+)-\d+-/, '$1-');
      url.hash = '';
    } else if (url.hash) return null;
    else if (retailer.kind === 'woocommerce' || retailer.kind === 'elnour') {
      const path = retailer.id === 'hankerz' ? /^\/product\/[\w-]+$/ : retailer.id === 'geeks' ? /^\/product\/[\w-]+\/$/ : /^\/en\/product\/[\w-]+\/$/;
      if (!path.test(url.pathname) || url.search) return null;
    } else if (retailer.kind === 'sigma') {
      if (url.pathname !== '/en/item' || !/^[\w-]{8,600}$/.test(url.searchParams.get('id') ?? '')
        || [...url.searchParams.keys()].some(key => key !== 'id') || url.searchParams.getAll('id').length !== 1) return null;
    } else if (retailer.kind === 'cscart') {
      if (!/^\/laptops\/[\w-]+$/.test(url.pathname) || url.search) return null;
    } else if (retailer.kind === 'html') {
      // OpenCart category paths/controls do not identify a different version.
      if (retailer.id === 'highend') url.pathname = url.pathname.replace(/^\/LAPTOP\//, '/');
      if (!/^\/[\w-]+$/.test(url.pathname) || [...url.searchParams.keys()].some(key => !['limit', 'sort', 'order', 'page'].includes(key))) return null;
      url.search = '';
    } else {
      if (!/^\/products\/[\w-]+$/.test(url.pathname) || [...url.searchParams.keys()].some(key => key !== 'variant')
        || (url.searchParams.has('variant') && (!/^\d+$/.test(url.searchParams.get('variant')!) || url.searchParams.getAll('variant').length !== 1))) return null;
    }
    return url.href;
  } catch { return null; }
}
