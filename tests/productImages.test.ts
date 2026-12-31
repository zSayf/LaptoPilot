import { describe, expect, it } from 'vitest';
import { imageMatchesProduct, safeProductImageUrl, selectProductImages } from '../services/productImages';

const origin = 'https://kimostore.net';
const image = (name: string, extra = {}) => ({ src: `https://cdn.shopify.com/s/files/1/123/files/${name}.jpg?v=42`, width: 1000, height: 1000, ...extra });

describe('product-owned image selection', () => {
  it('prefers the selected variant, refuses other variant photos, and keeps bounded product-gallery fallbacks', () => {
    const red = image('Dell-red'), blue = image('Dell-blue'), front = image('Dell-front'), rear = image('Dell-rear');
    const variants = [{ id: 1, featured_image: red }, { id: 2, featured_image: blue }];
    const selected = selectProductImages({ title: 'Dell Laptop', variants, images: [blue, rear, front, red] }, variants[0], origin);
    expect(selected[0]).toContain('Dell-red');
    expect(selected.join(' ')).not.toContain('Dell-blue');
    expect(selected[1]).toContain('Dell-front');
    expect(selected).toHaveLength(3);
    expect(selected[0]).toContain('v=42');
    expect(selected[0]).toContain('width=960');
  });

  it('drops placeholders, tiny images, outside origins and explicit model conflicts', () => {
    const selected = selectProductImages({ title: 'HP 250 G10 Laptop', images: [image('HP-255-G10'), image('Lenovo-Laptop'),
      image('placeholder'), image('HP-250-G10', { width: 50 }), { src: 'https://unrelated.test/HP-250-G10.jpg' }, image('HP-250-G10-front')] }, { id: 1 }, origin);
    expect(selected).toHaveLength(1);
    expect(selected[0]).toContain('HP-250-G10-front');
    expect(imageMatchesProduct('https://shop.test/ASUS-X1504MA.jpg', 'ASUS Vivobook X1607QA')).toBe(false);
    expect(imageMatchesProduct('https://shop.test/product-front.jpg', 'HP 250 G10')).toBe(true);
  });

  it('accepts relative or protocol-relative retailer images, keeps HTTPS, and de-duplicates transformed candidates', () => {
    expect(safeProductImageUrl('//cdn.shopify.com/laptop.jpg', origin)).toBe('https://cdn.shopify.com/laptop.jpg?width=960');
    expect(safeProductImageUrl('/image/laptop.jpg', origin)).toBe('https://kimostore.net/image/laptop.jpg');
    for (const url of ['javascript:alert(1)', 'http://shop.test/image.jpg', 'https://user:pass@shop.test/image.jpg', 'https://127.0.0.1/image.jpg']) expect(safeProductImageUrl(url)).toBeNull();
    expect(selectProductImages({ title: 'Dell Laptop', images: [image('Dell-front'), image('Dell-front')] }, {}, origin)).toHaveLength(1);
  });
});
