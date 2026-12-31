import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GEMINI_MODELS, MODEL_CHAIN, getModelChain, getSelectedModel, hydrateModelSelection, setSelectedModel } from '../services/modelStore';
import type { CompatibleModel, ModelTier } from '../types';
import { installLocalStorage, uninstallLocalStorage } from './helpers/localStorage';

const model = (id: string, tier: ModelTier, version: number): CompatibleModel => ({ id, displayName: id, tier, version });
const catalogue = [
  model('gemini-3.8-pro', 'pro', 3.8), model('gemini-3.7-pro', 'pro', 3.7),
  model('gemini-3.8-flash', 'flash', 3.8), model('gemini-3.7-flash', 'flash', 3.7),
  model('gemini-3.1-flash-lite', 'flash-lite', 3.1), model('gemini-2.5-flash-lite', 'flash-lite', 2.5),
];

beforeEach(() => { installLocalStorage(); setSelectedModel(GEMINI_MODELS.primary); });
afterEach(() => uninstallLocalStorage());

describe('backup catalogue', () => {
  it('puts Flash then Flash Lite immediately after a selected Pro', () => {
    setSelectedModel('gemini-3.8-pro', catalogue);
    expect(getModelChain().slice(0, 3)).toEqual(['gemini-3.8-pro', 'gemini-3.8-flash', 'gemini-3.1-flash-lite']);
  });

  it('keeps all other models as backups when Flash Lite is selected', () => {
    setSelectedModel('gemini-3.1-flash-lite', catalogue);
    expect(getModelChain().slice(0, 3)).toEqual(['gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.8-pro']);
    expect(new Set(getModelChain())).toEqual(new Set(catalogue.map(m => m.id)));
  });

  it('keeps Lite and Pro backups for a Flash selection', () => {
    setSelectedModel('gemini-3.8-flash', catalogue);
    expect(getModelChain().slice(0, 3)).toEqual(['gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-3.8-pro']);
  });

  it.each(catalogue)('preserves $id as primary and includes every other catalogue model once', selected => {
    setSelectedModel(selected.id, catalogue);
    expect(getSelectedModel()).toBe(selected.id);
    expect(getModelChain()[0]).toBe(selected.id);
    expect(getModelChain()).toHaveLength(catalogue.length);
    expect(new Set(getModelChain())).toEqual(new Set(catalogue.map(m => m.id)));
  });

  it('does not pad a known thin catalogue with unavailable models', () => {
    setSelectedModel(catalogue[0].id, [catalogue[0]]);
    expect(getModelChain()).toEqual([catalogue[0].id]);
  });

  it('deduplicates repeated catalogue entries', () => {
    setSelectedModel(catalogue[0].id, [...catalogue, ...catalogue]);
    expect(getModelChain()).toHaveLength(catalogue.length);
  });

  it('does not discard backup tiers even when many Pro models are listed', () => {
    const many = Array.from({ length: 25 }, (_, i) => model(`gemini-3.${i}-pro`, 'pro', 3 + i / 100));
    setSelectedModel(many[0].id, [...many, ...catalogue.filter(m => m.tier !== 'pro')]);
    expect(getModelChain().slice(1, 3)).toEqual(['gemini-3.8-flash', 'gemini-3.1-flash-lite']);
    expect(getModelChain()).toHaveLength(29);
  });

  it('hands callers a copy of the chain', () => {
    setSelectedModel(catalogue[0].id, catalogue);
    getModelChain().splice(0, 2, 'injected');
    expect(getModelChain()[0]).toBe(catalogue[0].id);
    expect(getModelChain()).not.toContain('injected');
  });

  it('keeps an unknown explicit pick ahead of the known catalogue', () => {
    setSelectedModel('gemini-custom', catalogue);
    expect(getModelChain()[0]).toBe('gemini-custom');
    expect(getModelChain()).toHaveLength(catalogue.length + 1);
  });

  it('uses defaults only when the catalogue is unavailable', () => {
    setSelectedModel('custom-pro');
    expect(new Set(getModelChain())).toEqual(new Set(['custom-pro', ...MODEL_CHAIN]));
  });
});

describe('persistence', () => {
  it('restores the explicit selection and builds its initial fallback chain', async () => {
    setSelectedModel('gemini-3.8-pro', catalogue);
    expect(localStorage.getItem('laptopilot.selectedModel')).toBe('gemini-3.8-pro');
    vi.resetModules();
    const reloaded = await import('../services/modelStore');
    reloaded.hydrateModelSelection();
    expect(reloaded.getSelectedModel()).toBe('gemini-3.8-pro');
    expect(reloaded.getModelChain().slice(0, 3)).toEqual(['gemini-3.8-pro', 'gemini-3.8-flash', 'gemini-3.1-flash-lite']);
  });

  it('works when storage is unavailable', () => {
    uninstallLocalStorage();
    expect(() => setSelectedModel(catalogue[0].id, catalogue)).not.toThrow();
    expect(() => hydrateModelSelection()).not.toThrow();
    expect(getSelectedModel()).toBe(catalogue[0].id);
  });
});
