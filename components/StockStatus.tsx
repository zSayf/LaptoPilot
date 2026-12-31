import React, { useEffect, useState } from 'react';
import type { Laptop } from '../types';

export default function StockStatus({ laptop, isEgypt }: { laptop: Laptop; isEgypt?: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const checked = Date.parse(laptop.availabilityCheckedAt ?? '');
  const verified = laptop.availability === 'in_stock' && Number.isFinite(checked);
  const recent = verified && now - checked < 5 * 60_000 && checked <= now + 60_000;
  return <p className={`stock-status ${recent ? 'stock-status-verified' : ''}`}>
    <span>{recent ? (isEgypt ? 'متاح وقت الفحص' : 'In stock when checked')
      : (isEgypt ? 'التوفر محتاج تحديث' : 'Availability needs a refresh')}</span>
    {verified && <time dateTime={laptop.availabilityCheckedAt} title={new Date(checked).toLocaleString(isEgypt ? 'ar-EG' : 'en')}>
      {isEgypt ? 'آخر فحص: ' : 'Checked: '}{new Date(checked).toLocaleTimeString(isEgypt ? 'ar-EG' : 'en', { hour: '2-digit', minute: '2-digit' })}
    </time>}
  </p>;
}
