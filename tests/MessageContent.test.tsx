import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import MessageContent from '../components/MessageContent';
import { cleanAssistantOpening } from '../services/chatCopy';

describe('readable safe chat messages', () => {
  it('renders confirmation bullets and bold labels', () => {
    const html = renderToStaticMarkup(<MessageContent text={'- **الميزانية:** 27500 جنيه\n- **الشاشة:** 15.6 بوصة\n\nهل الملخص صحيح؟'} />);
    expect(html).toContain('<ul>');
    expect(html).toContain('<strong>الميزانية:</strong>');
    expect(html).not.toContain('**');
  });
  it('does not execute embedded HTML, unsafe links or remote images', () => {
    const html = renderToStaticMarkup(<MessageContent text={'<script>alert(1)</script>\n\n[click](javascript:alert%281%29)\n\n![tracker](https://tracker.test/image)\n\n[safe](https://shop.test/product)'} />);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<img');
    expect(html).toContain('href="https://shop.test/product"');
    expect(html).toContain('noopener noreferrer nofollow');
  });
  it('contains wide tables in their own scrolling region', () => {
    const html = renderToStaticMarkup(<MessageContent text={'| Model | RAM |\n| --- | --- |\n| Laptop | 32GB |'} />);
    expect(html).toContain('chat-table-scroll');
    expect(html).toContain('<table>');
  });
  it('removes empty praise without changing the substance or an entire reply', () => {
    expect(cleanAssistantOpening('تمام، ممتاز جداً.\n\n- **الميزانية:** 27500')).toBe('- **الميزانية:** 27500');
    expect(cleanAssistantOpening('حلو قوي. هل تحتاج شاشة أكبر؟')).toBe('هل تحتاج شاشة أكبر؟');
    expect(cleanAssistantOpening('60 هرتز مناسب لهذا الاستخدام.')).toBe('60 هرتز مناسب لهذا الاستخدام.');
    expect(cleanAssistantOpening('تمام!')).toBe('تمام!');
    expect(cleanAssistantOpening('تمام، ممتاز جداً.\n\nدلوقتي، خليني أجمعلك كل اللي اتفقنا عليه في ملخص سريع:\n- **الميزانية:** 27500')).toBe('- **الميزانية:** 27500');
  });
});
