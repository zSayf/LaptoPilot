/** Only product-owned images are supplied by the retailer adapters. */
export function safeProductImageUrl(raw: unknown, origin?: string): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw, origin);
    if (url.protocol !== 'https:' || url.username || url.password
      || /^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|\[)/i.test(url.hostname)
      || /(?:placeholder|no[-_ ]?image|spacer|\/logo[\W_]|banner|tracking)/i.test(decodeURIComponent(url.pathname))) return null;
    const sigmaMedia = origin && new URL(origin).hostname === 'sigma-computer.com'
      && url.hostname === 'api.sigma-computer.com' && /^\/media\/[\da-f-]+$/i.test(url.pathname);
    const geeksMedia = origin && new URL(origin).hostname === 'geeksstoreeg.com'
      && url.hostname === 'bunny-wp-pullzone-ekicvdt3ci.b-cdn.net' && url.pathname.startsWith('/wp-content/uploads/');
    if (origin && url.hostname !== new URL(origin).hostname && url.hostname !== 'cdn.shopify.com' && !sigmaMedia && !geeksMedia) return null;
    if (url.hostname === 'cdn.shopify.com') url.searchParams.set('width', '960');
    return url.href;
  } catch { return null; }
}

export function selectProductImages(product: any, variant: any, origin: string): string[] {
  const candidates: Array<{ url: string; score: number }> = [];
  const otherVariantImages = new Set((product._imageVariants ?? product.variants ?? [])
    .filter((item: any) => String(item.id) !== String(variant?.id)).map((item: any) => safeProductImageUrl(item.featured_image?.src, origin)).filter(Boolean));
  const selectedImage = safeProductImageUrl(variant?.featured_image?.src, origin);
  const add = (image: any, priority = 0, index = 0) => {
    if (!image) return;
    const value = typeof image === 'string' ? { src: image } : image;
    const url = safeProductImageUrl(value.src ?? value.url, origin);
    if (!url || !imageMatchesProduct(url, product.title ?? '') || (otherVariantImages.has(url) && url !== selectedImage)
      || (value.width && value.width < 240) || (value.height && value.height < 180)
      || (value.width && value.height && (value.width / value.height > 3 || value.width / value.height < .5))) return;
    if (Array.isArray(value.variant_ids) && value.variant_ids.length && !value.variant_ids.some((id: unknown) => String(id) === String(variant?.id))) return;
    const description = `${value.alt ?? ''} ${url}`;
    const score = priority + Math.min(Number(value.width) || 500, 1200) / 100
      + (/front|perspective|angle|hero/i.test(description) ? 20 : 0)
      - (/rear|bottom|ports|back[-_ ]?view/i.test(description) ? 20 : 0) - index;
    candidates.push({ url, score });
  };
  add(variant?.featured_image, 1000);
  const images = Array.isArray(product.images) ? product.images : [];
  images.forEach((image: any, index: number) => add(image, 0, index));
  const media = Array.isArray(product.media) ? product.media : [];
  media.filter((item: any) => item.media_type === 'image').forEach((item: any, index: number) => add(item, 0, index));
  // Featured image must also belong to this product's gallery.
  const featured = safeProductImageUrl(typeof product.featured_image === 'object' ? product.featured_image?.src : product.featured_image, origin);
  if (featured && candidates.some(item => item.url === featured)) candidates.forEach(item => { if (item.url === featured) item.score += 10; });
  return [...new Set(candidates.sort((a, b) => b.score - a.score).map(item => item.url))].slice(0, 3);
}

/** Reject explicit identity conflicts; filenames without identifiers stay unknown.
 * A retailer's wrong HP 255 image must not be presented as an HP 250 photo.
 */
export function imageMatchesProduct(url: string, title: string): boolean {
  let filename: string;
  try { filename = decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? ''); } catch { return false; }
  const compact = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const expected = compact(title);
  const actual = compact(filename);
  const brand = title.match(/\b(HP|Dell|Lenovo|Acer|Asus|MSI|Apple|Gigabyte)\b/i)?.[1]?.toLowerCase();
  const imageBrand = filename.match(/(?:^|[-_ ])(HP|Dell|Lenovo|Acer|Asus|MSI|Apple|Gigabyte)(?=[-_ \dA-Z]|$)/i)?.[1]?.toLowerCase();
  if (brand && imageBrand && brand !== imageBrand) return false;
  const signature = (text: string) => compact(text).match(/hp(\d{3})r?g(\d{1,2})/)?.slice(1).join('g');
  const model = signature(title), imageModel = signature(filename);
  if (model && imageModel && model !== imageModel) return false;
  const asusModel = expected.match(/x\d{4}[a-z]{1,2}/)?.[0];
  const imageAsusModel = actual.match(/x\d{4}[a-z]{1,2}/)?.[0];
  if (brand === 'asus' && asusModel && imageAsusModel && asusModel !== imageAsusModel) return false;
  return true;
}
