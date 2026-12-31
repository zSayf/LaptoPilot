import { describe, expect, it } from 'vitest';
import type { Laptop } from '../types';
import { selectValidLaptops } from '../services/geminiService';

/** A fully-specified laptop that passes the strict tier. */
function laptop(name: string, overrides: Partial<Laptop> = {}, specs: Partial<Laptop['specs']> = {}): Laptop {
    return {
        modelName: name,
        price: 1200,
        currency: 'USD',
        retailer: 'Contoso',
        retailerUrl: `https://contoso.test/${name}`,
        justification: 'fits',
        specs: {
            cpu: 'Intel Core i7-13700H',
            gpu: 'NVIDIA RTX 4060',
            ram: '16GB DDR5',
            storage: '1TB SSD',
            display: '15.6 inch FHD',
            operatingSystem: 'Windows 11',
            webcam: '1080p',
            keyboard: 'backlit',
            ports: 'USB-C, HDMI',
            ...specs,
        },
        ...overrides,
    };
}

const names = (ls: Laptop[]) => ls.map((l) => l.modelName);

describe('selectValidLaptops', () => {
    it('drops identical listings while preserving different configurations of the same model', () => {
        const first = laptop('same');
        const upgraded = laptop('same', {}, { ram: '32GB' });
        expect(selectValidLaptops([first, structuredClone(first), upgraded])).toEqual([first, upgraded]);
    });
    it('keeps only strict-tier laptops when at least two pass it', () => {
        const result = selectValidLaptops([
            laptop('a'),
            laptop('b'),
            laptop('vague-cpu', {}, { cpu: 'Intel Core i5/i7' }),
        ]);
        expect(names(result)).toEqual(['a', 'b']);
    });

    it('drops to the relaxed tier when fewer than two pass strict', () => {
        const result = selectValidLaptops([
            laptop('a'),
            laptop('no-webcam', {}, { webcam: '' }),
            laptop('no-price', { price: 0 }),
        ]);
        expect(names(result)).toEqual(['a', 'no-webcam']);
    });

    it('drops to the minimal tier when the listings lack retailer links', () => {
        const result = selectValidLaptops([
            laptop('x', { retailerUrl: '' }),
            laptop('y', { retailerUrl: '' }, { cpu: '', gpu: '' }),
        ]);
        expect(names(result)).toEqual(['x', 'y']);
    });

    it('salvages up to three renderable rows when no tier accepts anything', () => {
        const bare = (n: string) => laptop(n, { retailerUrl: '' }, { cpu: '', gpu: '', ram: '' });
        const result = selectValidLaptops([bare('1'), bare('2'), bare('3'), bare('4')]);
        expect(names(result)).toEqual(['1', '2', '3']);
    });

    it('never salvages a nameless or spec-less row', () => {
        const empty = { modelName: '', specs: {} } as unknown as Laptop;
        const noSpecs = { modelName: 'ghost', specs: null } as unknown as Laptop;
        expect(selectValidLaptops([empty, noSpecs])).toEqual([]);
    });

    it('caps the result at five', () => {
        const many = 'abcdefg'.split('').map((n) => laptop(n));
        expect(selectValidLaptops(many)).toHaveLength(5);
    });
});
