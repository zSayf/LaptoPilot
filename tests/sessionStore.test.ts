import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readSession, saveSession, type SavedSession } from '../services/sessionStore';
import { MemoryStorage } from './helpers/localStorage';

const session: SavedSession = { appState: 'chatting', country: 'Egypt', budget: 27500, currency: 'EGP', chatHistory: [
  { role: 'user', text: 'Office, IDEs and emulators' },
  { role: 'model', text: 'Do you run AI models locally?' },
], recommendations: [], sources: [] };
beforeEach(() => vi.stubGlobal('sessionStorage', new MemoryStorage()));
afterEach(() => vi.unstubAllGlobals());

it('restores the conversation without storing an API key', () => {
  saveSession(session);
  expect(readSession()).toEqual(session);
  expect(sessionStorage.getItem('laptopilot.conversation.v1')).not.toContain('apiKey');
});
it('keeps the conversation when the model picker is open', () => {
  saveSession(session);
  saveSession({ ...session, appState: 'modelSelect' });
  expect(readSession()).toEqual(session);
});
it('keeps confirmed search criteria across reloads and rejects malformed restored criteria', () => {
  const searchCriteria = { country: 'Egypt', currency: 'EGP', budget: 27500, primaryUse: 'IDEs and emulators', specificNeeds: '16GB RAM, Numpad and HDMI' };
  saveSession({ ...session, searchCriteria });
  expect(readSession()?.searchCriteria).toEqual(searchCriteria);
  for (const invalid of [{ ...searchCriteria, budget: -1 }, { ...searchCriteria, country: 'Germany' }, { ...searchCriteria, specificNeeds: [] }]) {
    sessionStorage.setItem('laptopilot.conversation.v1', JSON.stringify({ ...session, searchCriteria: invalid }));
    expect(readSession()).toBeNull();
  }
});
it('clears abandoned conversations on Start Over', () => {
  saveSession(session);
  saveSession({ ...session, appState: 'welcome', chatHistory: [] });
  expect(readSession()).toBeNull();
});
it('ignores malformed stored data', () => {
  for (const value of ['invalid-json', JSON.stringify({ ...session, currency: 'Egyptian pound' }), JSON.stringify({ ...session, chatHistory: [null] })]) {
    sessionStorage.setItem('laptopilot.conversation.v1', value);
    expect(readSession()).toBeNull();
  }
});
it('still works with browser storage disabled', () => {
  vi.stubGlobal('sessionStorage', { getItem() { throw new Error('disabled'); }, setItem() { throw new Error('disabled'); } });
  expect(() => saveSession(session)).not.toThrow();
  expect(readSession()).toBeNull();
});
