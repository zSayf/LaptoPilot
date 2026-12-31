import type { Laptop } from '../types';

export function formatLaptopPrice(laptop: Laptop, isEgypt = false): string {
  if (!Number.isFinite(laptop.price) || laptop.price <= 0) {
    return isEgypt ? 'السعر غير متاح' : 'Price unavailable';
  }
  try {
    return new Intl.NumberFormat(isEgypt ? 'ar-EG' : 'en-US', {
      style: 'currency', currency: /^[A-Za-z]{3}$/.test(laptop.currency) ? laptop.currency : 'USD',
      maximumFractionDigits: 0,
    }).format(laptop.price);
  } catch { return String(laptop.price); }
}

export function laptopIdentity(laptop: Laptop): string {
  return JSON.stringify([laptop.modelName, laptop.retailer, laptop.retailerUrl, laptop.specs]);
}
