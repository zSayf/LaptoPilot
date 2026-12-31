import type { GroundingSource, Laptop, RecommendationArgs } from '../types';
import { RequestCache } from '../services/requestCache';
import { selectProductImages } from '../services/productImages';
import { RETAILERS, productUrl, clearRetailerCatalogs, readRetailerCatalog, parseBadrProduct, fetchRetailerText, shopifyProductType } from './retailerCatalog';
import { parseAdditionalProduct } from './structuredRetailers';

export interface ProductSearchResult {
  laptops: Laptop[];
  sources: GroundingSource[];
  summary: string;
  retrievedAt: string;
  stores?: { name: string; status: 'ok' | 'unavailable'; products: number }[];
}

// Share concurrent checks only. A later search always rechecks live stock.
const stockChecks = new RequestCache<Laptop | null>(0, 30);
export const clearProductCatalog = () => { clearRetailerCatalogs(); stockChecks.clear(); };

const plain = (value: unknown): string => typeof value === 'string'
  ? value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&').replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ').trim() : '';

function laptopSpecs(title: string, description: string): Laptop['specs'] {
  const source = `${title} ${description}`.replace(/[®™]/g, '').replace(/[–−]/g, '-');
  const cpu = source.match(/(?:Intel\s+)?Core\s+(?:Ultra\s+[3579]\s+[\w-]+|i[3579][ -]\d{4,5}[\w-]*|[3579]\s+\d{3}[A-Z]*)|(?:AMD\s+)?Ryzen\s+[3579]\s+[\w-]+|Apple\s+M[1-6](?:\s+(?:Pro|Max))?/i)?.[0] ?? '';
  const ram = source.match(/\b(4|8|12|16|24|32|48|64|96|128)\s*GB\s*(?:(?:LP)?DDR\dX?(?:[- ]\d{4})?(?:\s+RAM)?|RAM)/i)?.[0]
    ?? title.match(/\b(4|8|12|16|24|32|48|64|96|128)\s*GB\b(?!\s*(?:SSD|HDD|NVMe|eMMC))/i)?.[0] ?? '';
  const storage = source.match(/\b(?:128|256|512|1000|1024|2000)\s*GB\s*(?:(?:PCIe|NVMe|Gen\s*\d|M\.2)\s*)*(?:SSD|HDD|eMMC)|\b[1248]\s*TB\s*(?:(?:PCIe|NVMe|M\.2)\s*)*(?:SSD|HDD)/i)?.[0]
    ?? title.match(/\b(?:128|256|512|1000|1024)\s*GB\b|\b[1248]\s*TB\b/i)?.[0] ?? '';
  const gpu = source.match(/(?:NVIDIA\s+)?(?:GeForce\s+)?(?:RTX|GTX|MX)\s*\d{3,4}(?:\s*Ti)?(?:\s*\d+\s*GB)?|Intel\s+(?:UHD(?:\s+Graphics)?|Iris\s+(?:Xe|Graphics)|Arc(?:\s+Graphics)?|Graphics)|AMD\s+Radeon(?:\s+\w+)?/i)?.[0] ?? '';
  const display = source.match(/\b(?:1[1-8])(?:\.\d)?\s*(?:-?\s*inch|["″”])(?:\s+(?:FHD\+?|WUXGA|HD|IPS|OLED|Full\s+HD|Display|Touch|\d{2,3}\s*Hz)){0,5}/i)?.[0] ?? '';
  return {
    cpu: cpu && /^Core\s/i.test(cpu) ? `Intel ${cpu}` : cpu,
    ram, storage, gpu, display,
    operatingSystem: source.match(/Windows\s*11(?:\s+(?:Home|Pro))?|Windows\s*10(?:\s+(?:Home|Pro))?|Free\s*DOS|DOS|Ubuntu|Linux|macOS/i)?.[0] ?? '',
    webcam: source.match(/(?:720p|1080p|FHD|HD)\s+(?:webcam|camera)/i)?.[0] ?? '',
    keyboard: source.match(/(?:backlit\s+)?(?:numeric\s+keypad|numpad|number\s+pad)/i)?.[0] ?? '',
    ports: [...new Set(source.match(/HDMI(?:\s*\d(?:\.\d)?)?|USB[- ]C|Thunderbolt\s*\d/gi) ?? [])].join(', '),
  };
}

/** Deterministic source-backed choices, available even when Gemini search has
 * no allowance. Missing specs stay empty; prices/availability come from variants.
 */
export function rankCatalog(products: any[], args: RecommendationArgs, limit = 5): ProductSearchResult {
  const needs = `${args.primaryUse} ${args.secondaryUse ?? ''} ${args.specificNeeds}`;
  const explicitRam = needs.match(/\b(8|12|16|24|32|48|64)\s*GB\s*(?:RAM|DDR)|RAM\s*[:=-]?\s*(8|12|16|24|32|48|64)\s*GB/i);
  const heavyWork = /IDE|emulator|محاك|برمج|AI\s*agent|تصفح\s*(?:ثقيل|مكثف)/i.test(needs);
  const desiredRam = Number(explicitRam?.[1] ?? explicitRam?.[2] ?? (heavyWork ? 16 : 8));
  const allowUsed = !/no\s+used|not\s+used|new\s+only|جديد\s*فقط|مش\s+مستعمل|بدون\s+مستعمل/i.test(needs)
    && /\bused\b|refurb|مستعمل|استيراد/i.test(needs);
  const gaming = /gaming|games|جيم|ألعاب|العاب/i.test(args.primaryUse);
  const rows: { laptop: Laptop; score: number }[] = [];
  const seen = new Set<string>();
  for (const product of products) {
    const retailer = RETAILERS.find(store => store.id === (product?._storeId ?? 'compumarts'));
    if (!retailer) continue;
    const title = plain(product?.title);
    if (!title || !/^(?:used\s+)?laptops?$/i.test(product?.product_type ?? '')
      || /\bAIO\b|all[ -]?in[ -]?one|\bdesktop\b|screen\s+extender|laptop\s+(?:bag|stand|cooler|adapter|charger)/i.test(title)
      || (!allowUsed && /\bused\b|\bas new\b|refurbished|renewed|pre[- ]?owned|open[- ]?box|مستعمل|مجدد/i.test(`${title} ${product.product_type}`))
      || typeof product.handle !== 'string' || !/^[\w-]+$/.test(product.handle)) continue;
    const description = plain(product.body_html).slice(0, 16_000);
    const specs = laptopSpecs(title, description);
    const variants = (Array.isArray(product.variants) ? product.variants : [])
      .filter((variant: any) => variant.available === true && Number.isFinite(Number(variant.price))
        && Number(variant.price) >= 1000 && Number(variant.price) <= args.budget)
      .sort((a: any, b: any) => Number(a.price) - Number(b.price));
    const variant = variants[0];
    if (!variant || !/^\d+$/.test(String(variant.id)) || seen.has(`${retailer.id}/${product.handle}`)) continue;
    const variantTitle = plain(variant.title);
    const variantSpecs = laptopSpecs(variantTitle, '');
    // A GPU variant such as "RTX 4060 8GB" does not specify system RAM.
    if (!/RAM|DDR/i.test(variantTitle) && !/^\s*\d+\s*GB\s*(?:\/|$)/i.test(variantTitle)) variantSpecs.ram = '';
    for (const field of Object.keys(specs) as Array<keyof Laptop['specs']>) {
      if (variantSpecs[field]) specs[field] = variantSpecs[field];
    }
    const selectedRam = Number(specs.ram.match(/\d+/)?.[0] ?? 0);
    // Avoid presenting a 4GB machine as suitable for IDE/emulator workloads.
    if (heavyWork && selectedRam < 8) continue;
    seen.add(`${retailer.id}/${product.handle}`);
    const price = Number(variant.price);
    const url = retailer.kind === 'shopify' ? `${retailer.origin}/products/${product.handle}?variant=${variant.id}` : `${retailer.origin}/${product.handle}`;
    const directUrl = product._productUrl ? productUrl(product._productUrl, retailer) : url;
    if (!directUrl) continue;
    const gaps: string[] = [];
    if (selectedRam && selectedRam < desiredRam) gaps.push(`الرام ${selectedRam}GB أقل من ${desiredRam}GB المناسبة لاستخدامك؛ قابلية الترقية غير مؤكدة من المصدر`);
    if (/numpad|لوحة\s*أرقام|numeric/i.test(needs) && !specs.keyboard) gaps.push('وجود لوحة الأرقام غير مؤكد في بيانات المتجر');
    if (/HDMI/i.test(needs) && !specs.ports.includes('HDMI')) gaps.push('مخرج HDMI غير مؤكد في بيانات المتجر');
    const screen = Number(specs.display.match(/\d+(?:\.\d+)?/)?.[0] ?? 0);
    if (/15\.6|large\s*screen|شاشة\s*(?:كبيرة|مريحة)/i.test(needs) && screen && screen < 15) gaps.push(`الشاشة ${screen} بوصة أصغر من الحجم المفضل`);
    if (gaming && !/RTX|GTX/i.test(specs.gpu)) gaps.push('بطاقة الرسوم المذكورة ليست من فئة RTX/GTX المطلوبة عادة للألعاب الثقيلة');
    const imageUrls = selectProductImages(product, variant, retailer.origin);
    const score = Math.min(selectedRam, desiredRam) * 10 + (specs.storage.includes('SSD') ? 20 : 0)
      + (screen >= 15 ? 10 : 0) + (specs.keyboard ? 5 : 0) + (gaming && /RTX|GTX/.test(specs.gpu) ? 100 : 0)
      - gaps.length * 5 - price / Math.max(args.budget, 1);
    rows.push({ score, laptop: {
      modelName: title.split(/\bLaptop\b/i)[0].trim() || title,
      price, currency: 'EGP', retailer: retailer.name, retailerUrl: directUrl, specs,
      justification: `بسعر داخل ميزانيتك من ${retailer.name}.${gaps.length ? ` تنبيهات الملاءمة: ${gaps.join('؛ ')}.` : ' راجع تفاصيل النسخة في صفحة المتجر.'}`,
      sourceUrls: [directUrl], ...(imageUrls.length ? { imageUrl: imageUrls[0], imageUrls } : {}),
    } });
  }
  const laptops = rows.sort((a, b) => b.score - a.score).slice(0, limit).map(row => row.laptop);
  return {
    laptops, sources: laptops.map(laptop => ({ uri: laptop.retailerUrl, title: `${laptop.modelName} — ${laptop.retailer}` })),
    retrievedAt: new Date().toISOString(),
    summary: laptops.length
      ? 'دي أقرب الخيارات للميزانية من كتالوجات المتاجر. اختلاف المواصفات عن متطلباتك موضح في كل بطاقة.'
      : 'لم أجد في الجزء المسترجع من كتالوجات المتاجر أجهزة داخل الميزانية ومناسبة للحد الأدنى من استخدامك.',
  };
}

/** Verify the exact variant, current price and destination, not product-level stock.
 * Redirects and unverifiable responses are rejected rather than guessed.
 */
export async function verifyCatalogLaptop(laptop: Laptop, args: RecommendationArgs, deadline = Date.now() + 10_000): Promise<Laptop | null> {
  const target = new URL(laptop.retailerUrl);
  const retailer = RETAILERS.find(store => store.origin === target.origin);
  if (!retailer) return null;
  if (retailer.kind !== 'shopify') {
    if (productUrl(target.href, retailer) !== target.href) return null;
    return stockChecks.get(JSON.stringify([target.href, args]), async () => {
      try {
        const html = await fetchRetailerText(target.href, Math.min(5000, deadline - Date.now()));
        const product = retailer.kind === 'html' ? parseBadrProduct(html, target.href, retailer) : parseAdditionalProduct(html, target.href, retailer);
        if (!product) return null;
        const fresh = rankCatalog([product], args).laptops[0];
        return fresh && fresh.retailerUrl === target.href ? { ...fresh, availability: 'in_stock', availabilityCheckedAt: new Date().toISOString() } : null;
      } catch { return null; }
    });
  }
  if (!/^\/products\/[\w-]+$/.test(target.pathname)) return null;
  const variantId = target.searchParams.get('variant');
  if (!variantId || !/^\d+$/.test(variantId)) return null;
  const key = JSON.stringify([target.href, args]);
  return stockChecks.get(key, async () => {
    try {
      const options = (): RequestInit => ({ redirect: 'manual', cache: 'no-store',
        signal: AbortSignal.timeout(Math.max(1, Math.min(5000, deadline - Date.now()))) });
      const response = await fetch(`${retailer.origin}${target.pathname}.js`, { ...options(), headers: { Accept: 'application/json' } });
      if (!response.ok) return null;
      const text = await response.text();
      if (text.length > 1_000_000) return null;
      const product = JSON.parse(text);
      if (product.handle !== target.pathname.split('/').at(-1) || product.url !== target.pathname) return null;
      const variant = product.variants?.find((item: any) => String(item.id) === variantId);
      if (variant?.available !== true || product.available !== true || product.requires_selling_plan === true
        || /pre[- ]?order|back[- ]?order|طلب\s*مسبق/i.test(`${product.title} ${variant.title} ${product.tags}`)
        || (variant.inventory_quantity !== undefined && variant.inventory_quantity !== null && variant.inventory_quantity <= 0)) return null;
      // Ajax product prices are minor units; collection prices are major units.
      if (!Number.isFinite(variant.price) || variant.price < 100_000 || variant.price / 100 > args.budget) return null;
      const fresh = rankCatalog([{ ...product, _storeId: retailer.id, product_type: shopifyProductType(product, retailer), body_html: product.description,
        _imageVariants: product.variants,
        variants: [{ ...variant, price: variant.price / 100 }],
        images: (product.images ?? []).map((src: string) => ({ src: src.startsWith('//') ? `https:${src}` : src })),
      }], args).laptops[0];
      if (!fresh || fresh.retailerUrl !== target.href || Date.now() >= deadline) return null;
      const page = await fetch(target.href, { ...options(), method: 'HEAD' });
      if (!page.ok || (page.url && page.url !== target.href)
        || !page.headers.get('content-type')?.includes('text/html')) return null;
      return { ...fresh, availability: 'in_stock', availabilityCheckedAt: new Date().toISOString() };
    } catch { return null; }
  });
}

export async function searchProductCatalog(args: RecommendationArgs): Promise<ProductSearchResult> {
  const deadline = Date.now() + 24_000;
  const catalogs = await Promise.allSettled(RETAILERS.map(readRetailerCatalog));
  if (catalogs.every(result => result.status === 'rejected')) throw new Error('All retailer catalogues are unavailable');
  const stores = catalogs.map((result, index) => ({ name: RETAILERS[index].name,
    status: result.status === 'fulfilled' ? 'ok' as const : 'unavailable' as const,
    products: result.status === 'fulfilled' ? result.value.length : 0 }));
  const ranked = rankCatalog(catalogs.flatMap(result => result.status === 'fulfilled' ? result.value : []), args, 12);
  const verified: Laptop[] = [];
  // Bound outbound traffic, and backfill unavailable choices from the shortlist.
  for (let start = 0; start < ranked.laptops.length && verified.length < 5 && Date.now() < deadline;) {
    const batch = ranked.laptops.slice(start, start + 5 - verified.length);
    start += batch.length;
    let cursor = 0;
    const checked: Array<Laptop | null> = new Array(batch.length).fill(null);
    await Promise.all(Array.from({ length: Math.min(3, batch.length) }, async () => {
      while (cursor < batch.length && Date.now() < deadline) {
        const index = cursor++;
        checked[index] = await verifyCatalogLaptop(batch[index], args, deadline);
      }
    }));
    verified.push(...checked.filter((item): item is Laptop => item !== null));
  }
  const laptops = verified;
  const checkedNames = stores.filter(store => store.status === 'ok').map(store => store.name).join('، ');
  const unavailable = stores.filter(store => store.status === 'unavailable').map(store => store.name).join('، ');
  return { ...ranked, laptops, stores, retrievedAt: new Date().toISOString(),
    sources: laptops.map(laptop => ({ uri: laptop.retailerUrl, title: `${laptop.modelName} — ${laptop.retailer}` })),
    summary: (laptops.length
      ? `دي أقرب خيارات لميزانيتك بعد البحث في ${checkedNames}. اتفحص توفر نفس النسخة وسعرها ورابطها وقت البحث. أي اختلاف عن احتياجاتك موضح في البطاقة.`
      : `مفيش أجهزة قدرت أتأكد من توفرها وسعرها ورابطها داخل ميزانيتك بعد البحث في ${checkedNames}. نقدر نغيّر الشروط أو نعيد البحث بعد شوية.`)
      + (unavailable ? ` تعذر فحص ${unavailable} مؤقتًا؛ نتائجه مش ضمن الترشيحات.` : ''),
  };
}

export async function productSearchResponse(request: Request): Promise<Response> {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ error: 'Cross-origin requests are not supported' }, 403);
  const text = await request.text();
  if (text.length > 8000) return reply({ error: 'Request too large' }, 413);
  let input: any;
  try { input = JSON.parse(text); } catch { return reply({ error: 'Invalid JSON' }, 400); }
  if (input?.country !== 'Egypt' || input?.currency !== 'EGP') return reply({ error: 'Direct catalogue is currently available for Egypt only' }, 501);
  if (!Number.isFinite(input.budget) || input.budget <= 0 || input.budget > 2_000_000
    || typeof input.primaryUse !== 'string' || typeof input.specificNeeds !== 'string'
    || input.primaryUse.length > 1000 || input.specificNeeds.length > 4000
    || (input.secondaryUse !== undefined && (typeof input.secondaryUse !== 'string' || input.secondaryUse.length > 1000))) return reply({ error: 'Invalid search criteria' }, 400);
  const args: RecommendationArgs = { country: input.country, currency: input.currency, budget: input.budget,
    primaryUse: input.primaryUse, secondaryUse: input.secondaryUse, specificNeeds: input.specificNeeds };
  try { return reply(await searchProductCatalog(args)); }
  catch { return reply({ error: 'The retailer catalogue is temporarily unavailable' }, 503); }
}
