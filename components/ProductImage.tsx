import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Laptop } from '../types';
import { safeProductImageUrl, imageMatchesProduct } from '../services/productImages';
import { PhotoIcon } from './icons';

export default function ProductImage({ laptop, isEgypt }: { laptop: Laptop; isEgypt?: boolean }) {
  const images = useMemo(() => [...new Set([laptop.imageUrl, ...(laptop.imageUrls ?? [])]
    .map(url => safeProductImageUrl(url)).filter((url): url is string => !!url && imageMatchesProduct(url, laptop.modelName)))].slice(0, 3), [laptop.imageUrl, laptop.imageUrls, laptop.modelName]);
  return <ProductPhoto key={images.join('|')} images={images} modelName={laptop.modelName} isEgypt={isEgypt} />;
}

function ProductPhoto({ images, modelName, isEgypt }: { images: string[]; modelName: string; isEgypt?: boolean }) {
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const imageRef = useRef<HTMLImageElement>(null);
  const source = images[index];
  const next = () => { setIndex(current => current === index ? current + 1 : current); setLoading(true); };
  useEffect(() => {
    if (!source || !loading) return;
    // Start the timeout only when the lazy image is near the viewport.
    const image = imageRef.current;
    if (!image) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => { timer ??= setTimeout(next, 8000); };
    if (typeof IntersectionObserver === 'undefined') start();
    const observer = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { start(); observer?.disconnect(); }
    }, { rootMargin: '200px' }) : undefined;
    observer?.observe(image);
    return () => { if (timer) clearTimeout(timer); observer?.disconnect(); };
  }, [source, loading]);
  return <div className="product-photo">
    {source ? <>
      {loading && <span className="product-photo-loading" role="status">{isEgypt ? 'تحميل صورة الجهاز…' : 'Loading product photo…'}</span>}
      <img ref={imageRef} src={source} loading="lazy" decoding="async" referrerPolicy="no-referrer" alt={modelName}
        width={960} height={640} className={loading ? 'product-photo-pending' : ''}
        onLoad={event => { if (event.currentTarget.naturalWidth < 120 || event.currentTarget.naturalHeight < 100) next(); else setLoading(false); }}
        onError={next} />
    </> : <div className="product-photo-empty"><PhotoIcon className="w-12 h-12" />
      <p>{isEgypt ? 'صورة الجهاز غير متاحة' : 'Product photo unavailable'}</p>
      <span>{isEgypt ? 'تقدر تشوفه في صفحة المتجر' : 'View it on the retailer page'}</span>
    </div>}
  </div>;
}
